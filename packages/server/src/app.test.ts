import { type Input, type Name, type Output, operations, request } from "@prq/contract";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { createApp, createSession } from "./app.ts";
import { type Db, openDb } from "./db.ts";
import { fakeGitHub } from "./fake-github.ts";
import { poll } from "./poll.ts";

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

beforeEach(async () => {
  fake.pulls.clear();
  db = await openDb();
  app = createApp(db, fake.github);
  const tokens = { ana: await createSession(db, "ana"), bo: await createSession(db, "bo") };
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
    expect(done.headers.get("location")).toBe("/api/me");
    const session = done.headers.get("set-cookie")?.split(";")[0] ?? "";
    expect(await (await app.request("/api/me", { headers: { cookie: session } })).json()).toMatchObject({
      login: "ana",
    });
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
    fake.pulls.set(url, { state: "MERGED", author: { login: "cy" }, reviews: { nodes: [] } });
  const wait = () => new Promise((resolve) => setTimeout(resolve, 5));

  test("a deposit records the PR's author, and whether they're on the team", async () => {
    const fromBo = await as("ana")("deposit", { url: pr(1, "Bo"), team: "web" });
    expect(fromBo.body).toMatchObject({ author: "bo", fromTeam: true });
    expect((await as("ana")("deposit", { url: pr(2), team: "web" })).body).toMatchObject({
      author: "cy",
      fromTeam: false,
    });
    expect((await as("ana")("deposit", { url: pr(3) })).body).toMatchObject({ author: "cy", fromTeam: null });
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
});
