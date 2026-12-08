import { randomBytes } from "node:crypto";
import { type Input, type Name, type Output, operations, request } from "@prq/contract";
import { consumers, createApp, createSession, fakeGitHub, openDb, poll, run, startPlugins } from "@prq/server/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { fakeSlack } from "./fake-slack.ts";
import { next, within } from "./hours.ts";
import { slack } from "./index.ts";

let github: Awaited<ReturnType<typeof fakeGitHub>>;
let fake: Awaited<ReturnType<typeof fakeSlack>>;
beforeAll(async () => {
  github = await fakeGitHub();
  fake = await fakeSlack();
});
afterAll(() => {
  github.close();
  fake.close();
});

type Login = "ana" | "bo" | "cy";
let as: (login: Login) => <N extends Name>(name: N, input: Input<N>) => Promise<Output<N>>;
let tick: (iso: string) => Promise<void>;
let db: Awaited<ReturnType<typeof openDb>>;

const tuesday = "2026-12-08";
const at = (time: string, day = tuesday) => `${day}T${time}:00Z`;
const pr = (n: number) => github.open(`https://github.com/acme/app/pull/${n}`, "dee");
const link = (n: number) => `<https://github.com/acme/app/pull/${n}|acme/app#${n}> Change ${n} · by dee`;
const configure = (settings: Record<string, unknown> = {}) =>
  as("ana")("updateTeamSettings", {
    team: "web",
    plugin: "slack",
    settings: { token: "xoxb-fake", channel: "#web", summaryHours: [], ...settings },
  });
const texts = () => fake.messages.map((m) => m.text);

beforeEach(async () => {
  github.pulls.clear();
  fake.messages.length = 0;
  fake.reactions.length = 0;
  db = await openDb();
  const plugins = await startPlugins(db, [slack(fake.url)], randomBytes(32));
  const app = createApp(db, github.github, undefined, plugins);
  const tokens = {
    ana: await createSession(db, "ana"),
    bo: await createSession(db, "bo"),
    cy: await createSession(db, "cy"),
  };
  as = (login) => async (name, input) => {
    const operation = operations[name];
    const { path, body } = request(operation, input as Record<string, unknown>);
    const response = await app.request(path, {
      method: operation.method,
      headers: { authorization: `Bearer ${tokens[login]}`, "content-type": "application/json" },
      body: body && JSON.stringify(body),
    });
    const reply = await response.json();
    if (!response.ok) throw new Error(reply.error);
    return reply;
  };
  tick = (iso) => run(db, consumers(db, plugins), new Date(iso));
  await as("ana")("createTeam", { name: "web" });
  await as("ana")("addMember", { team: "web", login: "bo" });
  await as("ana")("addMember", { team: "web", login: "cy" });
  await as("bo")("updateMySettings", { plugin: "slack", settings: { memberId: "U0BO" } });
});

describe("posts", () => {
  test("posts a team deposit and mentions its reviewers, leaving out the depositor and the author", async () => {
    await configure();
    await as("ana")("deposit", { url: pr(1), team: "web", priority: 1, note: "Fixes <login> & more" });
    await tick(at("10:00"));
    expect(fake.messages).toEqual([
      {
        channel: "C0WEB",
        ts: expect.any(String),
        text: `P1 · ${link(1)}\n> Fixes &lt;login&gt; &amp; more\n<@U0BO> cy`,
      },
    ]);
  });

  test("names the category, and mentions only its reviewers", async () => {
    await configure();
    await as("ana")("addCategory", { team: "web", name: "ios" });
    await as("ana")("updateCategory", { team: "web", category: "ios", reviewers: ["cy"] });
    await as("ana")("deposit", { url: pr(1), team: "web", priority: 2, category: "ios" });
    await tick(at("10:00"));
    expect(texts()).toEqual([`P2 · ${link(1)} · ios\ncy`]);
  });

  test("skips personal deposits, priorities it doesn't post, and teams with no token or channel", async () => {
    await as("ana")("deposit", { url: pr(1), team: "web", priority: 1 });
    await tick(at("10:00"));
    await configure({ priorities: [0, 1] });
    await as("ana")("deposit", { url: pr(2), team: "web", priority: 2 });
    await as("ana")("deposit", { url: pr(3), priority: 0 });
    await tick(at("10:01"));
    expect(fake.messages).toEqual([]);
  });

  test("waits for quiet hours to end, then mentions in a thread when mention hours start", async () => {
    await configure();
    await as("ana")("deposit", { url: pr(1), team: "web", priority: 1 });
    await tick(at("22:00"));
    expect(fake.messages).toEqual([]);
    await tick(at("08:00", "2026-12-09"));
    expect(texts()).toEqual([`P1 · ${link(1)}`]);
    await tick(at("09:00", "2026-12-09"));
    expect(fake.messages[1]).toEqual({
      channel: "C0WEB",
      ts: expect.any(String),
      thread_ts: fake.messages[0]?.ts,
      text: "<@U0BO> cy This is waiting for your review.",
    });
  });

  test("a priority that skips quiet hours posts with its mentions at any hour", async () => {
    await configure();
    await as("ana")("deposit", { url: pr(1), team: "web", priority: 0 });
    await tick(at("22:00"));
    expect(texts()).toEqual([`P0 · ${link(1)}\n<@U0BO> cy`]);
  });

  test("holds mentions for the team's days, and drops them once the PR stops waiting", async () => {
    await configure();
    await as("ana")("deposit", { url: pr(1), team: "web", priority: 1 });
    await as("ana")("deposit", { url: pr(2), team: "web", priority: 2 });
    await tick(at("18:00", "2026-12-11"));
    expect(texts().sort()).toEqual([`P1 · ${link(1)}`, `P2 · ${link(2)}`]);
    const runs = await db.query<{ run_at: Date }>("select run_at from jobs where key = 'slack:mention:1'");
    expect(runs.rows[0]?.run_at.toISOString()).toBe("2026-12-14T09:00:00.000Z");
    github.pulls.set("https://github.com/acme/app/pull/2", {
      state: "CLOSED",
      title: "Change 2",
      author: { login: "dee" },
      reviews: { nodes: [] },
    });
    await poll(db, github.github);
    await tick(at("09:00", "2026-12-14"));
    expect(fake.messages.filter((m) => m.thread_ts).map((m) => m.text)).toEqual([
      "<@U0BO> cy This is waiting for your review.",
    ]);
  });

  test("posts a PR raised to a priority it posts, and replies in its thread when it's posted already", async () => {
    await configure();
    const made = await as("ana")("deposit", { url: pr(1), team: "web", priority: 3 });
    await tick(at("10:00"));
    expect(fake.messages).toEqual([]);
    await as("bo")("update", { id: made.id, priority: 2 });
    await tick(at("10:01"));
    expect(texts()).toEqual([`P2 · ${link(1)}\ncy`]);
    await as("cy")("update", { id: made.id, priority: 0 });
    await tick(at("10:02"));
    expect(fake.messages[1]).toMatchObject({ thread_ts: fake.messages[0]?.ts, text: "Raised to P0. <@U0BO>" });
  });

  test("a failed post doesn't hold up the next ones", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    await configure({ token: "xoxb-revoked" });
    await as("ana")("deposit", { url: pr(1), team: "web", priority: 1 });
    await tick(at("10:00"));
    expect(quiet).toHaveBeenCalledWith("prq: the job slack:post:1 failed:", expect.any(Error));
    expect(String(quiet.mock.calls[0]?.[1])).toContain("Slack's chat.postMessage answered invalid_auth");
    quiet.mockRestore();
    await configure();
    await as("ana")("deposit", { url: pr(2), team: "web", priority: 1 });
    await tick(at("10:01"));
    expect(texts()).toEqual([`P1 · ${link(2)}\n<@U0BO> cy`]);
  });
});

describe("reactions", () => {
  test("follow the review that sends the PR back, then its merge, or its close", async () => {
    await configure();
    const url = pr(1);
    await as("ana")("deposit", { url, team: "web", priority: 1 });
    await as("ana")("deposit", { url: pr(2), team: "web", priority: 1 });
    await tick(at("10:00"));
    const review = {
      author: { login: "bo" },
      state: "CHANGES_REQUESTED",
      submittedAt: new Date(Date.now() + 60_000).toISOString(),
    };
    github.open(url, "dee", [review]);
    await poll(db, github.github);
    await tick(at("10:05"));
    const post = (n: number) => fake.messages.find((m) => m.text.includes(`pull/${n}|`))?.ts;
    expect(fake.reactions).toEqual([{ channel: "C0WEB", timestamp: post(1), name: "pencil2" }]);
    github.pulls.set(url, { state: "MERGED", title: "Change 1", author: { login: "dee" }, reviews: { nodes: [] } });
    const closed = { state: "CLOSED" as const, title: "Change 2", author: { login: "dee" }, reviews: { nodes: [] } };
    github.pulls.set("https://github.com/acme/app/pull/2", closed);
    await poll(db, github.github);
    await tick(at("10:10"));
    expect(fake.reactions.slice(1).sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { channel: "C0WEB", timestamp: post(1), name: "tada" },
      { channel: "C0WEB", timestamp: post(2), name: "x" },
    ]);
    expect((await db.query("select * from slack_posts")).rows).toEqual([]);
  });
});

describe("the summary", () => {
  test("lists the waiting PRs at its priorities by category, counts the rest, and skips the team's days off", async () => {
    await as("ana")("addCategory", { team: "web", name: "ios" });
    await configure({ priorities: [], summaryHours: ["09:00", "14:00"] });
    await as("ana")("deposit", { url: pr(1), team: "web", priority: 1, category: "ios" });
    await as("ana")("deposit", { url: pr(2), team: "web", priority: 0 });
    await as("ana")("deposit", { url: pr(3), team: "web", priority: 3 });
    await tick(at("10:00"));
    expect(fake.messages).toEqual([]);
    await tick(at("14:00"));
    expect(texts()).toEqual([
      `*Waiting for review in web*\n*ios*\n• P1 · ${link(1)} · 0m\n*No category*\n• P0 · ${link(2)} · 0m\n_1 more at other priorities_`,
    ]);
    await tick(at("14:00", "2026-12-11"));
    const runs = await db.query<{ run_at: Date }>("select run_at from jobs where key = 'slack:summary:web'");
    expect(runs.rows[0]?.run_at.toISOString()).toBe("2026-12-14T09:00:00.000Z");
  });

  test("follows changes to the summary hours, and stops without a token", async () => {
    await configure({ summaryHours: ["16:30"] });
    await tick(at("10:00"));
    const runs = () => db.query<{ run_at: Date }>("select run_at from jobs where key = 'slack:summary:web'");
    expect((await runs()).rows[0]?.run_at.toISOString()).toBe(at("16:30").replace("Z", ".000Z"));
    await configure({ token: null, summaryHours: ["16:30"] });
    await tick(at("10:01"));
    expect((await runs()).rows).toEqual([]);
  });
});

describe("settings", () => {
  test("refuses a token, a time, or a member ID in the wrong shape", async () => {
    await expect(configure({ token: "abc" })).rejects.toThrow("A bot token, which starts with xoxb-");
    await expect(configure({ summaryHours: ["9am"] })).rejects.toThrow("A 24-hour time, such as 09:00");
    await expect(as("cy")("updateMySettings", { plugin: "slack", settings: { memberId: "cy" } })).rejects.toThrow(
      "A Slack member ID",
    );
  });
});

describe("hours", () => {
  test("finds the next time on the team's days, across a daylight saving change", () => {
    const saturday = new Date("2026-10-31T20:00:00Z");
    expect(next(saturday, "America/Los_Angeles", ["09:00"], ["mon"])?.toISOString()).toBe("2026-11-02T17:00:00.000Z");
    expect(next(new Date(at("09:00")), "UTC", ["09:00", "14:00"], ["tue"])?.toISOString()).toBe(
      at("14:00").replace("Z", ".000Z"),
    );
    expect(next(new Date(at("09:00")), "UTC", [], ["tue"])).toBeNull();
  });

  test("knows mention hours, including hours that wrap past midnight", () => {
    expect(within(new Date(at("16:59")), "UTC", "09:00", "17:00", ["tue"])).toBe(true);
    expect(within(new Date(at("17:00")), "UTC", "09:00", "17:00", ["tue"])).toBe(false);
    expect(within(new Date(at("10:00")), "UTC", "09:00", "17:00", ["mon"])).toBe(false);
    expect(within(new Date(at("23:00")), "UTC", "22:00", "06:00", ["tue"])).toBe(true);
  });
});
