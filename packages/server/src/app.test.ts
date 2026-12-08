import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eventStream, type Input, type Name, type Output, operations, request, type StreamEvent } from "@prq/contract";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";
import { createApp, createSession } from "./app.ts";
import { type Db, openDb } from "./db.ts";
import { visible } from "./events.ts";
import { fakeGitHub } from "./fake-github.ts";
import echo from "./fake-plugin/index.ts";
import { notifier, quietUntil } from "./notify.ts";
import { consumers, definePlugin, loadPlugin, type Plugins, startPlugins } from "./plugins.ts";
import { poll } from "./poll.ts";
import { run } from "./scheduler.ts";
import { secretKey, vault } from "./vault.ts";

let fake: Awaited<ReturnType<typeof fakeGitHub>>;
beforeAll(async () => {
  fake = await fakeGitHub();
});
afterAll(() => fake.close());

const pr = (n: number, author = "cy") => fake.open(`https://github.com/acme/app/pull/${n}`, author);
const later = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

let db: Db;
let as: (
  login: "ana" | "bo",
) => <N extends Name>(name: N, input: Input<N>) => Promise<{ status: number; body: Output<N> }>;
let app: ReturnType<typeof createApp>;
let tokens: Record<"ana" | "bo", string>;

beforeEach(async () => {
  fake.pulls.clear();
  db = await openDb();
  app = createApp(db, fake.github);
  tokens = { ana: await createSession(db, "ana"), bo: await createSession(db, "bo") };
  as = (login) => async (name, input) => {
    const operation = operations[name];
    const { path, body } = request(operation, input as Record<string, unknown>);
    const response = await app.request(path, {
      method: operation.method,
      headers: { authorization: `Bearer ${tokens[login]}`, "content-type": "application/json" },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
});

describe("sign-in", () => {
  test("refuses a request with no token or an unknown one", async () => {
    expect((await app.request("/api/me")).status).toBe(401);
    expect((await app.request("/api/me", { headers: { authorization: "Bearer nope" } })).status).toBe(401);
  });

  test("serves health without a token", async () => {
    expect((await app.request("/healthz")).status).toBe(200);
  });

  test("the device flow signs the GitHub user in, by their lowercase login", async () => {
    fake.signInAs("Ana");
    const post = (path: string, body: unknown = {}) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const start = await (await post("/auth/device")).json();
    expect(start.user_code).toBe("WDJB-MJHT");
    expect((await post("/auth/device/token", { device_code: start.device_code })).status).toBe(202);
    const done = await (await post("/auth/device/token", { device_code: start.device_code })).json();
    expect(done.login).toBe("ana");
    const me = await app.request("/api/me", { headers: { authorization: `Bearer ${done.token}` } });
    expect(await me.json()).toMatchObject({ login: "ana" });
  });

  test("the web flow checks its state and sets a session cookie", async () => {
    const start = await app.request("/auth/github");
    const location = new URL(start.headers.get("location") ?? "");
    expect(`${location.origin}${location.pathname}`).toBe(`${fake.url}/login/oauth/authorize`);
    const state = location.searchParams.get("state") ?? "";
    const cookie = start.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect(cookie).toBe(`prq_state=${state}`);
    const code = fake.code("Ana");
    expect((await app.request(`/auth/github/callback?code=${code}&state=wrong`, { headers: { cookie } })).status).toBe(
      400,
    );
    const done = await app.request(`/auth/github/callback?code=${code}&state=${state}`, { headers: { cookie } });
    expect(done.headers.get("location")).toBe("/");
    const session = done.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect(await (await app.request("/api/me", { headers: { cookie: session } })).json()).toMatchObject({
      login: "ana",
    });
  });

  test("signing out ends the session", async () => {
    const cookie = `prq_session=${tokens.ana}`;
    const out = await app.request("/auth/sign-out", { method: "POST", headers: { cookie } });
    expect(out.status).toBe(204);
    expect(out.headers.get("set-cookie")).toMatch(/^prq_session=;/);
    expect((await app.request("/api/me", { headers: { cookie } })).status).toBe(401);
  });
});

describe("web UI", () => {
  test("serves its files, and its page for every other path outside the API", async () => {
    const web = await mkdtemp(join(tmpdir(), "prq-web-"));
    await mkdir(join(web, "assets"));
    await writeFile(join(web, "index.html"), "<p>prq</p>");
    await writeFile(join(web, "assets", "app.js"), "run()");
    const served = createApp(db, fake.github, web);
    const script = await served.request("/assets/app.js");
    expect([script.headers.get("content-type"), await script.text()]).toEqual(["text/javascript", "run()"]);
    for (const path of ["/", "/teams/web", "/teams/web/settings/members"]) {
      expect(await (await served.request(path)).text()).toBe("<p>prq</p>");
    }
    expect(await (await served.request("/assets/../../etc/passwd")).text()).toBe("<p>prq</p>");
    expect((await served.request("/assets/missing.js")).status).toBe(404);
    expect(
      await (await served.request("/api/nope", { headers: { authorization: `Bearer ${tokens.ana}` } })).json(),
    ).toEqual({
      error: "Not found",
    });
    expect((await served.request("/auth/nope")).status).toBe(404);
  });

  test("says how to build the UI when it isn't built", async () => {
    const served = createApp(db, fake.github, await mkdtemp(join(tmpdir(), "prq-web-")));
    const page = await served.request("/");
    expect([page.status, await page.text()]).toEqual([503, "The web UI isn't built yet. Run pnpm build."]);
  });
});

describe("personal inbox", () => {
  test("a deposit with no team lands in the depositor's inbox, which only they see", async () => {
    const made = await as("ana")("deposit", { url: pr(1), note: "ready", priority: 2 });
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ repo: "acme/app", number: 1, person: "ana", team: null, priority: 2 });
    expect((await as("ana")("inbox", {})).body).toHaveLength(1);
    expect((await as("bo")("inbox", {})).body).toHaveLength(0);
    expect((await as("bo")("update", { id: made.body.id, note: "mine" })).status).toBe(404);
  });

  test("refuses a URL that isn't a pull request, and the same PR twice", async () => {
    expect((await as("ana")("deposit", { url: "https://github.com/acme/app/issues/1" })).status).toBe(400);
    await as("ana")("deposit", { url: pr(1) });
    expect((await as("ana")("deposit", { url: pr(1) })).status).toBe(409);
  });
});

describe("teams", () => {
  beforeEach(async () => {
    await as("ana")("createTeam", { name: "web" });
  });

  test("only members see a team and deposit into it", async () => {
    expect((await as("ana")("createTeam", { name: "web" })).status).toBe(409);
    expect((await as("bo")("team", { team: "web" })).status).toBe(403);
    expect((await as("bo")("deposit", { url: pr(1), team: "web" })).status).toBe(403);
    await as("ana")("addMember", { team: "web", login: "bo" });
    expect((await as("bo")("deposit", { url: pr(1), team: "web" })).body).toMatchObject({
      person: null,
      team: "web",
    });
    expect((await as("bo")("me", {})).body).toEqual({ login: "bo", teams: ["web"] });
  });

  test("the team inbox sorts by priority, with unset last", async () => {
    await as("ana")("deposit", { url: pr(1), team: "web" });
    await as("ana")("deposit", { url: pr(2), team: "web", priority: 2 });
    await as("ana")("deposit", { url: pr(3), team: "web", priority: 0 });
    const inbox = await as("ana")("inbox", { team: "web" });
    expect(inbox.body.map((d) => d.number)).toEqual([3, 2, 1]);
  });

  test("a category must be one of the team's", async () => {
    expect((await as("ana")("deposit", { url: pr(1), team: "web", category: "be" })).status).toBe(400);
    expect((await as("ana")("deposit", { url: pr(1), category: "be" })).status).toBe(400);
    await as("ana")("addCategory", { team: "web", name: "be" });
    expect((await as("ana")("deposit", { url: pr(1), team: "web", category: "be" })).body.category).toBe("be");
  });

  test("a new team notifies on P0 to P2, and only P0 skips its quiet hours", async () => {
    const made = await as("bo")("createTeam", { name: "ios", timeZone: "America/Los_Angeles" });
    expect(made.body).toMatchObject({
      reviewers: [],
      timeZone: "America/Los_Angeles",
      quietStart: "19:00",
      quietEnd: "08:00",
      notify: [0, 1, 2],
      skipQuietHours: [0],
    });
    expect((await as("ana")("team", { team: "web" })).body.timeZone).toBe("UTC");
    expect((await as("ana")("createTeam", { name: "mac", timeZone: "Mars/Olympus" })).status).toBe(400);
  });

  test("a member changes when the team notifies", async () => {
    const changed = await as("ana")("updateTeam", {
      team: "web",
      timeZone: "Europe/Berlin",
      quietStart: "22:00",
      quietEnd: "07:30",
      notify: [3, 1, 1],
      skipQuietHours: [1],
    });
    expect(changed.body).toMatchObject({
      timeZone: "Europe/Berlin",
      quietStart: "22:00",
      quietEnd: "07:30",
      notify: [1, 3],
      skipQuietHours: [1],
    });
    expect(await as("ana")("updateTeam", { team: "web", notify: [3] })).toEqual({
      status: 400,
      body: { error: "P1 doesn't notify, so it can't skip quiet hours" },
    });
    expect((await as("ana")("updateTeam", { team: "web", quietStart: "7pm" })).status).toBe(400);
    expect((await as("bo")("updateTeam", { team: "web", notify: [0] })).status).toBe(403);
  });

  test("each category's reviewers, and the default ones, are members", async () => {
    await as("ana")("addMember", { team: "web", login: "bo" });
    await as("ana")("addCategory", { team: "web", name: "be" });
    const set = await as("bo")("updateCategory", { team: "web", category: "be", reviewers: ["bo", "ana", "bo"] });
    expect(set.body.categories).toEqual([{ name: "be", reviewers: ["ana", "bo"] }]);
    expect((await as("ana")("updateTeam", { team: "web", reviewers: ["bo"] })).body.reviewers).toEqual(["bo"]);
    expect(await as("ana")("updateCategory", { team: "web", category: "be", reviewers: ["cy"] })).toEqual({
      status: 400,
      body: { error: "cy isn't a member of web" },
    });
    expect((await as("ana")("updateCategory", { team: "web", category: "fe", reviewers: [] })).status).toBe(404);
  });

  test("a personal deposit headed for a team moves there with its priority and category", async () => {
    await as("ana")("addCategory", { team: "web", name: "be" });
    const made = await as("ana")("deposit", { url: pr(1), for: "web", category: "be", priority: 1 });
    expect(made.body).toMatchObject({ person: "ana", team: "web" });
    expect((await as("ana")("inbox", { team: "web" })).body).toHaveLength(0);
    const moved = await as("ana")("move", { id: made.body.id });
    expect(moved.body).toMatchObject({ person: null, team: "web", category: "be", priority: 1 });
    expect((await as("ana")("inbox", {})).body).toHaveLength(0);
    expect((await as("ana")("inbox", { team: "web" })).body).toHaveLength(1);
    expect((await as("ana")("move", { id: made.body.id })).status).toBe(400);
  });

  test("a member updates a team deposit's priority and note", async () => {
    await as("ana")("addMember", { team: "web", login: "bo" });
    const made = await as("ana")("deposit", { url: pr(1), team: "web" });
    const updated = await as("bo")("update", { id: made.body.id, priority: 0, note: "hotfix" });
    expect(updated.body).toMatchObject({ priority: 0, note: "hotfix" });
  });
});

describe("GitHub", () => {
  beforeEach(async () => {
    await as("ana")("createTeam", { name: "web" });
    await as("ana")("addMember", { team: "web", login: "bo" });
  });

  const merged = (url: string) =>
    fake.pulls.set(url, { state: "MERGED", title: "Merged", author: { login: "cy" }, reviews: { nodes: [] } });
  const wait = () => new Promise((resolve) => setTimeout(resolve, 5));

  test("a deposit records the PR's author, and whether they're on the team", async () => {
    const fromBo = await as("ana")("deposit", { url: pr(1, "Bo"), team: "web" });
    expect(fromBo.body).toMatchObject({ title: "Change 1", author: "bo", fromTeam: true });
    expect((await as("ana")("deposit", { url: pr(2), team: "web" })).body).toMatchObject({
      author: "cy",
      fromTeam: false,
    });
    expect((await as("ana")("deposit", { url: pr(3) })).body).toMatchObject({ author: "cy", fromTeam: null });
  });

  test("the poll keeps each PR's title up to date", async () => {
    const url = pr(1);
    await as("ana")("deposit", { url, team: "web" });
    fake.open(url, "cy", [], "A better title");
    await poll(db, fake.github);
    expect((await as("ana")("inbox", { team: "web" })).body).toMatchObject([{ title: "A better title" }]);
  });

  test("refuses a PR prq can't see, and one that's already merged", async () => {
    pr(1);
    expect((await as("ana")("deposit", { url: "https://github.com/other/app/pull/1" })).status).toBe(400);
    expect((await as("ana")("deposit", { url: "https://github.com/acme/app/pull/9" })).status).toBe(400);
    merged("https://github.com/acme/app/pull/2");
    const refused = await as("ana")("deposit", { url: "https://github.com/acme/app/pull/2" });
    expect(refused).toMatchObject({ status: 400, body: { error: "That PR is already merged" } });
  });

  test("a merge takes the PR out of every inbox", async () => {
    const url = pr(1);
    await as("ana")("deposit", { url, team: "web" });
    await as("bo")("deposit", { url });
    merged(url);
    await poll(db, fake.github);
    expect((await as("ana")("inbox", { team: "web" })).body).toHaveLength(0);
    expect((await as("bo")("inbox", {})).body).toHaveLength(0);
  });

  test("a member's review sends the PR back to its author, until they move it back", async () => {
    await as("ana")("addCategory", { team: "web", name: "be" });
    const url = pr(1, "bo");
    const made = await as("ana")("deposit", { url, team: "web", priority: 1, category: "be" });
    await wait();
    fake.open(url, "bo", [{ author: { login: "Ana" }, state: "APPROVED", submittedAt: new Date().toISOString() }]);
    await poll(db, fake.github);
    expect((await as("ana")("inbox", { team: "web" })).body).toHaveLength(0);
    expect((await as("bo")("inbox", {})).body).toMatchObject([
      { id: made.body.id, person: "bo", team: "web", priority: 1, category: "be" },
    ]);
    await wait();
    await as("bo")("move", { id: made.body.id });
    await poll(db, fake.github);
    expect((await as("ana")("inbox", { team: "web" })).body).toHaveLength(1);
  });

  test("ignores a review from before the deposit, from outside the team, or by the author", async () => {
    const url = pr(1, "bo");
    await as("ana")("deposit", { url, team: "web" });
    fake.open(url, "bo", [
      { author: { login: "ana" }, state: "APPROVED", submittedAt: later(-5) },
      { author: { login: "zed" }, state: "CHANGES_REQUESTED", submittedAt: later(1) },
      { author: { login: "bo" }, state: "COMMENTED", submittedAt: later(1) },
    ]);
    await poll(db, fake.github);
    expect((await as("ana")("inbox", { team: "web" })).body).toHaveLength(1);
  });

  test("sends the PR back to its depositor when its author doesn't use prq", async () => {
    const url = pr(1, "zed");
    await as("ana")("deposit", { url, team: "web" });
    fake.open(url, "zed", [{ author: { login: "bo" }, state: "COMMENTED", submittedAt: later(1) }]);
    await poll(db, fake.github);
    expect((await as("ana")("inbox", {})).body).toMatchObject([{ person: "ana", team: "web" }]);
  });

  test("records the state of the latest member review, which sent the PR back", async () => {
    const url = pr(1, "zed");
    await as("ana")("deposit", { url, team: "web" });
    fake.open(url, "zed", [
      { author: { login: "bo" }, state: "COMMENTED", submittedAt: later(1) },
      { author: { login: "ana" }, state: "CHANGES_REQUESTED", submittedAt: later(2) },
    ]);
    await poll(db, fake.github);
    const returned = await db.query<{ data: { review?: string } }>("select data from events where kind = 'returned'");
    expect(returned.rows.map((row) => row.data.review)).toEqual(["changes_requested"]);
  });
});

describe("event stream", () => {
  const listen = async (login: "ana" | "bo", lastEventId?: number) => {
    const headers: Record<string, string> = { authorization: `Bearer ${tokens[login]}` };
    if (lastEventId !== undefined) headers["last-event-id"] = String(lastEventId);
    const response = await app.request(eventStream, { headers });
    const reader = (response.body as ReadableStream).pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    const next = async (): Promise<StreamEvent> => {
      while (!buffer.includes("\n\n")) {
        const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("no event")), 1000));
        const { value } = await Promise.race([reader.read(), timeout]);
        buffer += value ?? "";
      }
      const [message = "", ...rest] = buffer.split("\n\n");
      buffer = rest.join("\n\n");
      return JSON.parse(message.match(/^data: (.*)$/m)?.[1] ?? "null");
    };
    return { status: response.status, next, close: () => reader.cancel() };
  };

  test("needs a sign-in", async () => {
    expect((await app.request(eventStream)).status).toBe(401);
  });

  test("streams each change to the people who can see it", async () => {
    await as("ana")("createTeam", { name: "web" });
    const ana = await listen("ana");
    const bo = await listen("bo");
    const made = await as("ana")("deposit", { url: pr(1), team: "web" });
    await as("ana")("deposit", { url: pr(2) });
    await as("ana")("addMember", { team: "web", login: "bo" });
    expect(await ana.next()).toMatchObject({ kind: "deposited", team: "web", person: null });
    expect(await ana.next()).toMatchObject({ kind: "deposited", team: null, person: "ana" });
    expect(await ana.next()).toMatchObject({ kind: "team", info: { members: ["ana", "bo"] } });
    expect(await bo.next()).toMatchObject({ kind: "team", team: "web" });
    await as("ana")("update", { id: made.body.id, priority: 0 });
    expect(await bo.next()).toMatchObject({ kind: "updated", deposit: { priority: 0 }, before: { priority: null } });
    await Promise.all([ana.close(), bo.close()]);
  });

  test("resumes after the Last-Event-ID", async () => {
    const first = await listen("ana");
    await as("ana")("deposit", { url: pr(1) });
    const { id } = await first.next();
    await first.close();
    await as("ana")("deposit", { url: pr(2) });
    const again = await listen("ana", id);
    expect(await again.next()).toMatchObject({ kind: "deposited", deposit: { number: 2 } });
    await again.close();
  });

  test("records a merge, and a review that sends a PR back", async () => {
    await as("ana")("createTeam", { name: "web" });
    await as("ana")("addMember", { team: "web", login: "bo" });
    const merging = await as("ana")("deposit", { url: pr(1), team: "web" });
    const reviewing = pr(2, "bo");
    await as("ana")("deposit", { url: reviewing, team: "web" });
    const ana = await listen("ana");
    fake.pulls.set(merging.body.url, {
      state: "MERGED",
      title: "Merged",
      author: { login: "cy" },
      reviews: { nodes: [] },
    });
    fake.open(reviewing, "bo", [{ author: { login: "ana" }, state: "APPROVED", submittedAt: later(1) }]);
    await poll(db, fake.github);
    expect(await ana.next()).toMatchObject({ kind: "left", reason: "merged", team: "web", deposit: { number: 1 } });
    expect(await ana.next()).toMatchObject({ kind: "returned", team: "web", person: "bo", deposit: { number: 2 } });
    await ana.close();
  });
});

describe("notifications", () => {
  const notifications = (database: Db, now: Date) => run(database, [notifier(database)], now);
  const at = (time: string, day = "2026-12-08") => new Date(`${day}T${time}:00Z`);
  const morning = at("08:00", "2026-12-09");
  const notified = async () =>
    (
      await db.query<{ person: string; data: { deposit: { number: number }; reason: string } }>(
        "select person, data from events where kind = 'notify'",
      )
    ).rows
      .map((row) => `${row.person} #${row.data.deposit.number} ${row.data.reason}`)
      .sort();
  const wait = () => new Promise((resolve) => setTimeout(resolve, 5));

  beforeEach(async () => {
    await as("ana")("createTeam", { name: "web" });
    for (const login of ["bo", "cy", "dee"]) await as("ana")("addMember", { team: "web", login });
  });

  test("a deposit at a priority that notifies tells its reviewers, but not its depositor or author", async () => {
    await as("ana")("deposit", { url: pr(1, "cy"), team: "web", priority: 1 });
    await as("ana")("deposit", { url: pr(2, "cy"), team: "web", priority: 3 });
    await as("ana")("deposit", { url: pr(3, "cy"), team: "web" });
    await notifications(db, at("12:00"));
    expect(await notified()).toEqual(["bo #1 landed", "dee #1 landed"]);
    const stream = await visible(db, "bo", 0, Number.MAX_SAFE_INTEGER);
    expect(stream.filter((event) => event.kind === "notify")).toMatchObject([{ person: "bo", team: null }]);
  });

  test("raising a PR to a priority that notifies tells its reviewers, but not who raised it", async () => {
    const made = await as("ana")("deposit", { url: pr(1, "cy"), team: "web", priority: 3 });
    await as("bo")("update", { id: made.body.id, priority: 2 });
    await notifications(db, at("12:00"));
    await as("bo")("update", { id: made.body.id, priority: 2, note: "still P2" });
    await notifications(db, at("12:01"));
    expect(await notified()).toEqual(["dee #1 raised"]);
  });

  test("a category's reviewers come first, then the team's default reviewers", async () => {
    await as("ana")("addCategory", { team: "web", name: "be" });
    await as("ana")("addCategory", { team: "web", name: "fe" });
    await as("ana")("updateCategory", { team: "web", category: "be", reviewers: ["bo"] });
    await as("ana")("updateTeam", { team: "web", reviewers: ["ana", "dee"] });
    await as("ana")("deposit", { url: pr(1, "cy"), team: "web", priority: 1, category: "be" });
    await as("ana")("deposit", { url: pr(2, "cy"), team: "web", priority: 1, category: "fe" });
    await as("bo")("deposit", { url: pr(3, "cy"), team: "web", priority: 1 });
    await notifications(db, at("12:00"));
    expect(await notified()).toEqual(["ana #3 landed", "bo #1 landed", "dee #2 landed", "dee #3 landed"]);
  });

  test("quiet hours hold a notification until they end, unless its priority skips them", async () => {
    await as("ana")("deposit", { url: pr(1, "cy"), team: "web", priority: 1 });
    await as("ana")("deposit", { url: pr(2, "cy"), team: "web", priority: 0 });
    await notifications(db, at("20:00"));
    expect(await notified()).toEqual(["bo #2 landed", "dee #2 landed"]);
    await notifications(db, at("07:59", "2026-12-09"));
    expect(await notified()).toHaveLength(2);
    await notifications(db, morning);
    expect(await notified()).toEqual(["bo #1 landed", "bo #2 landed", "dee #1 landed", "dee #2 landed"]);
  });

  test("a held notification drops when its PR leaves, or falls to a priority that doesn't notify", async () => {
    const lowered = await as("ana")("deposit", { url: pr(1, "cy"), team: "web", priority: 2 });
    const merging = pr(2, "cy");
    await as("ana")("deposit", { url: merging, team: "web", priority: 2 });
    await notifications(db, at("20:00"));
    await as("ana")("update", { id: lowered.body.id, priority: 3 });
    fake.pulls.set(merging, { state: "MERGED", title: "Merged", author: { login: "cy" }, reviews: { nodes: [] } });
    await poll(db, fake.github);
    await notifications(db, morning);
    expect(await notified()).toEqual([]);
  });

  test("raising a held PR to a priority that skips quiet hours notifies once, right away", async () => {
    const made = await as("ana")("deposit", { url: pr(1, "cy"), team: "web", priority: 2 });
    await notifications(db, at("20:00"));
    await as("bo")("update", { id: made.body.id, priority: 0 });
    await notifications(db, at("20:05"));
    expect(await notified()).toEqual(["dee #1 raised"]);
    await notifications(db, morning);
    expect(await notified()).toEqual(["dee #1 raised"]);
  });

  test("a PR that lands in your personal inbox notifies you at any hour, even when you deposit it", async () => {
    await as("bo")("deposit", { url: pr(5, "bo") });
    const url = pr(1, "bo");
    await as("ana")("deposit", { url, team: "web" });
    await wait();
    fake.open(url, "bo", [{ author: { login: "ana" }, state: "APPROVED", submittedAt: new Date().toISOString() }]);
    await poll(db, fake.github);
    await notifications(db, at("23:00"));
    expect(await notified()).toEqual(["bo #1 returned", "bo #5 landed"]);
  });

  test("quiet hours end on time across midnight and a daylight saving change", () => {
    const team = { timeZone: "America/Los_Angeles", quietStart: "19:00", quietEnd: "08:00" };
    const until = (zone: typeof team, iso: string) => quietUntil(zone, new Date(iso))?.toISOString() ?? null;
    expect(until(team, "2026-12-08T20:00:00Z")).toBeNull();
    expect(until(team, "2026-12-09T05:30:00Z")).toBe("2026-12-09T16:00:00.000Z");
    expect(until(team, "2026-11-01T06:00:00Z")).toBe("2026-11-01T16:00:00.000Z");
    expect(until({ ...team, quietStart: "12:00", quietEnd: "13:00" }, "2026-12-08T20:30:00Z")).toBe(
      "2026-12-08T21:00:00.000Z",
    );
    expect(until({ ...team, quietStart: "08:00", quietEnd: "08:00" }, "2026-12-08T20:00:00Z")).toBeNull();
  });
});

describe("plugins", () => {
  const everything = () => visible(db, "ana", 0, Number.MAX_SAFE_INTEGER);
  const key = randomBytes(32);
  let plugins: Plugins;
  const tick = () => run(db, consumers(db, plugins), new Date());
  const settings = (changes: Record<string, unknown>) =>
    as("ana")("updateTeamSettings", { team: "web", plugin: "echo", settings: changes });

  beforeEach(async () => {
    plugins = await startPlugins(db, [echo], key);
    app = createApp(db, fake.github, undefined, plugins);
    await as("ana")("createTeam", { name: "web" });
  });

  test("loads a plugin by its path, from the folder the server runs in", async () => {
    const path = "packages/server/src/fake-plugin/index.ts";
    expect((await loadPlugin(path)).name).toBe("echo");
    expect((await loadPlugin(`./${path}`)).name).toBe("echo");
    await expect(loadPlugin("no-such-plugin")).rejects.toThrow("Can't find the plugin no-such-plugin.");
  });

  test("lists each plugin with the JSON schema of its settings, with secrets marked", async () => {
    expect((await as("ana")("plugins", {})).body).toMatchObject([
      {
        name: "echo",
        title: "Echo",
        team: { properties: { token: { type: "string", secret: true }, priorities: { default: [0, 1, 2] } } },
        person: { properties: { handle: { description: "Your handle there" } } },
      },
    ]);
  });

  test("a member changes a team's settings, and prq never sends a secret back", async () => {
    const changed = await settings({ channel: "#web", token: "xoxb-secret" });
    expect(changed.body).toEqual({
      plugin: "echo",
      values: { channel: "#web", priorities: [0, 1, 2] },
      secrets: ["token"],
    });
    expect((await as("ana")("teamSettings", { team: "web", plugin: "echo" })).body).toEqual(changed.body);
    const unset = await settings({ token: null, priorities: [0] });
    expect(unset.body).toEqual({ plugin: "echo", values: { channel: "#web", priorities: [0] }, secrets: [] });
    expect((await everything()).filter((event) => event.kind === "settings")).toMatchObject([
      { team: "web", person: null, by: "ana", secrets: ["token"] },
      { team: "web", person: null, by: "ana", secrets: [] },
    ]);
    expect(JSON.stringify(await everything())).not.toContain("xoxb-secret");
  });

  test("refuses someone outside the team, a plugin or setting that doesn't exist, and a bad value", async () => {
    expect((await as("bo")("teamSettings", { team: "web", plugin: "echo" })).status).toBe(403);
    expect(await as("ana")("teamSettings", { team: "web", plugin: "nope" })).toEqual({
      status: 404,
      body: { error: "There's no plugin named nope" },
    });
    expect(await settings({ colour: "red" })).toEqual({
      status: 400,
      body: { error: "echo has no setting named colour" },
    });
    expect((await settings({ priorities: [7] })).status).toBe(400);
  });

  test("each person sets their own settings, once for all their teams", async () => {
    await as("bo")("updateMySettings", { plugin: "echo", settings: { handle: "@bo" } });
    expect((await as("bo")("mySettings", { plugin: "echo" })).body.values).toEqual({ handle: "@bo" });
    expect((await as("ana")("mySettings", { plugin: "echo" })).body.values).toEqual({});
    expect((await visible(db, "ana", 0, Number.MAX_SAFE_INTEGER)).some((e) => e.kind === "settings")).toBe(false);
  });

  test("a plugin reads each event once, keeps its own table, and runs its jobs with the team's settings", async () => {
    await settings({ channel: "#web", token: "xoxb-secret" });
    await as("ana")("deposit", { url: pr(1), team: "web" });
    await as("ana")("deposit", { url: pr(2) });
    await tick();
    await tick();
    const posts = await db.query("select deposit, team, channel, token_set from echo_posts");
    expect(posts.rows).toEqual([{ deposit: 1, team: "web", channel: "#web", token_set: true }]);
  });

  test("a job waits while its plugin isn't loaded", async () => {
    await as("ana")("deposit", { url: pr(1), team: "web" });
    const reading = await startPlugins(db, [{ ...echo, jobs: {} }], key);
    await run(db, [...consumers(db, reading), notifier(db)], new Date());
    expect((await db.query("select key from jobs")).rows).toEqual([{ key: "echo:post:1" }]);
    await tick();
    expect((await db.query("select deposit from echo_posts")).rows).toEqual([{ deposit: 1 }]);
  });

  test("a plugin starts at the latest event, so it skips what came before it", async () => {
    await db.query("delete from cursors where name = 'plugin:echo'");
    await as("ana")("deposit", { url: pr(1), team: "web" });
    await startPlugins(db, [echo], key);
    await tick();
    expect((await db.query("select * from echo_posts")).rows).toEqual([]);
  });

  test("a plugin that fails doesn't stop the notifier, and refuses a second plugin with its name", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = definePlugin({
      name: "broken",
      title: "Broken",
      events: async () => {
        throw new Error("broken");
      },
    });
    const loaded = await startPlugins(db, [broken]);
    await as("ana")("addMember", { team: "web", login: "bo" });
    await as("ana")("deposit", { url: pr(1, "cy"), team: "web", priority: 0 });
    await run(db, [...consumers(db, loaded), notifier(db)], new Date());
    quiet.mockRestore();
    expect((await visible(db, "bo", 0, Number.MAX_SAFE_INTEGER)).some((e) => e.kind === "notify")).toBe(true);
    await expect(startPlugins(db, [echo, echo], key)).rejects.toThrow(/its own name/);
    const strict = definePlugin({ name: "strict", title: "Strict", team: z.object({ channel: z.string() }) });
    await expect(startPlugins(db, [strict])).rejects.toThrow(/needs a default, or to be optional/);
    await expect(startPlugins(db, [echo])).rejects.toThrow("prq needs a secret key to keep the echo plugin's secrets");
  });

  test("keeps each secret encrypted in the database, where only its key opens it", async () => {
    await settings({ channel: "#web", token: "xoxb-secret" });
    const [row] = (await db.query<{ data: { token: string } }>("select data from team_settings")).rows;
    expect(row?.data.token).toMatch(/^prq1:/);
    expect(JSON.stringify(row)).not.toContain("xoxb-secret");
    await as("ana")("deposit", { url: pr(1), team: "web" });
    await tick();
    expect((await db.query("select token_set from echo_posts")).rows).toEqual([{ token_set: true }]);
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    app = createApp(db, fake.github, undefined, await startPlugins(db, [echo], randomBytes(32)));
    expect((await as("ana")("teamSettings", { team: "web", plugin: "echo" })).body.secrets).toEqual([]);
    expect(quiet).toHaveBeenCalledWith(expect.stringMatching(/can't read the echo plugin's token for web/));
    quiet.mockRestore();
  });

  test("seals each value differently, and opens only what its own key sealed", () => {
    const sealed = vault(key);
    expect(sealed.seal("xoxb-secret")).not.toBe(sealed.seal("xoxb-secret"));
    expect(sealed.open(sealed.seal("xoxb-secret"))).toBe("xoxb-secret");
    expect(vault(randomBytes(32)).open(sealed.seal("xoxb-secret"))).toBeUndefined();
    expect(sealed.open("xoxb-secret")).toBeUndefined();
  });

  test("makes a secret key file once, readable only by its owner, and reads it after", async () => {
    const file = join(await mkdtemp(join(tmpdir(), "prq-key-")), "prq", "secret-key");
    await expect(secretKey(file, { create: false })).rejects.toThrow(`There's no secret key at ${file}`);
    const made = await secretKey(file, { create: true });
    expect(made.made).toBe(true);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await secretKey(file, { create: true })).toEqual({ key: made.key, made: false });
    await writeFile(file, "short");
    await expect(secretKey(file, { create: false })).rejects.toThrow("doesn't hold a prq secret key");
    expect(await readFile(file, "utf8")).toBe("short");
  });
});
