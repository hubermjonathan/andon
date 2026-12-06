import { type Input, type Name, type Output, operations, request } from "@prq/contract";
import { beforeEach, describe, expect, test } from "vitest";
import { createApp, createSession } from "./app.ts";
import { openDb } from "./db.ts";

const pr = (n: number) => `https://github.com/acme/app/pull/${n}`;

let as: (
  login: "ana" | "bo",
) => <N extends Name>(name: N, input: Input<N>) => Promise<{ status: number; body: Output<N> }>;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  const db = await openDb();
  app = createApp(db);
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
