import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { serve } from "@prq/server";
import { fakeGitHub } from "@prq/server/fake-github";
import echo from "@prq/server/fake-plugin";
import { afterAll, beforeAll, expect, test } from "vitest";

const main = new URL("./main.ts", import.meta.url).pathname;
let server: Server;
let fake: Awaited<ReturnType<typeof fakeGitHub>>;
let env: Record<string, string>;

const prq = (...args: string[]) =>
  promisify(execFile)(process.execPath, [main, ...args], { env }).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (error: { code: number; stdout: string; stderr: string }) => error,
  );

beforeAll(async () => {
  fake = await fakeGitHub();
  const home = await mkdtemp(join(tmpdir(), "prq-"));
  const served = await serve({
    port: 0,
    host: "127.0.0.1",
    github: fake.github,
    plugins: [echo],
    secretKey: randomBytes(32),
  });
  server = served.server;
  env = { PATH: process.env.PATH ?? "", PRQ_HOME: home, PRQ_URL: served.url };
  const login = await prq("login");
  expect(login.stderr).toMatch(/enter WDJB-MJHT[\s\S]*Signed in as ana/);
});

afterAll(() => {
  server.close();
  fake.close();
});

test("the CLI deposits a PR and lists it, signed in with the token prq login saved", async () => {
  const made = await prq("deposit", "--url", fake.open("https://github.com/acme/app/pull/7", "cy"), "--priority", "1");
  expect(made.code).toBe(0);
  expect(JSON.parse(made.stdout)).toMatchObject({ number: 7, person: "ana", priority: 1 });
  expect(JSON.parse((await prq("inbox")).stdout)).toHaveLength(1);
});

test("the CLI takes a list as values split by commas", async () => {
  await prq("create-team", "--name", "lists");
  const changed = await prq("update-team", "--team", "lists", "--notify", "0,1", "--skip-quiet-hours", "");
  expect(JSON.parse(changed.stdout)).toMatchObject({ notify: [0, 1], skipQuietHours: [] });
});

test("the CLI takes a JSON flag as JSON", async () => {
  await prq("create-team", "--name", "json");
  const args = ["update-team-settings", "--team", "json", "--plugin", "echo", "--settings"];
  expect(JSON.parse((await prq(...args, '{"channel":"#json"}')).stdout).values).toMatchObject({ channel: "#json" });
  const broken = await prq(...args, "channel=#json");
  expect(broken).toMatchObject({ code: 2, stderr: expect.stringMatching(/--settings takes JSON/) });
});

test("the CLI reports the server's error and exits 1", async () => {
  const failed = await prq("deposit", "--url", "https://example.com");
  expect(failed.code).toBe(1);
  expect(failed.stderr).toMatch(/GitHub pull request URL/);
});

test("help lists every operation as a command", async () => {
  const help = await prq("help");
  expect(help.stdout).toMatch(/create-team --name/);
  expect(help.stdout).toMatch(/deposit --url \[--team\] \[--for\]/);
  expect(help.stdout).toMatch(/update-category --team --category --reviewers a,b/);
});

test("MCP serves every operation as a tool that calls the server", async () => {
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [main, "mcp"], env }));
  try {
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining(["me", "create_team", "deposit", "inbox", "move", "add_category"]));
    const url = fake.open("https://github.com/acme/app/pull/8", "cy");
    const reply = await client.callTool({ name: "deposit", arguments: { url } });
    expect(JSON.parse((reply.content as { text: string }[])[0]?.text ?? "")).toMatchObject({ number: 8 });
    const refused = await client.callTool({ name: "move", arguments: { id: 999 } });
    expect(refused.isError).toBe(true);
  } finally {
    await client.close();
  }
});
