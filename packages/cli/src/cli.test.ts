import { execFile } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { serve } from "@prq/server";
import { afterAll, beforeAll, expect, test } from "vitest";

const main = new URL("./main.ts", import.meta.url).pathname;
let server: Server;
let env: Record<string, string>;

beforeAll(async () => {
  const home = await mkdtemp(join(tmpdir(), "prq-"));
  const served = await serve({ port: 0, host: "127.0.0.1", devLogin: "ana", tokenFile: join(home, "token") });
  server = served.server;
  env = { PATH: process.env.PATH ?? "", PRQ_HOME: home, PRQ_URL: served.url };
});

afterAll(() => server.close());

const prq = (...args: string[]) =>
  promisify(execFile)(process.execPath, [main, ...args], { env }).then(
    ({ stdout }) => ({ code: 0, stdout, stderr: "" }),
    (error: { code: number; stdout: string; stderr: string }) => error,
  );

test("the CLI deposits a PR and lists it, signed in with the saved token", async () => {
  const made = await prq("deposit", "--url", "https://github.com/acme/app/pull/7", "--priority", "1");
  expect(made.code).toBe(0);
  expect(JSON.parse(made.stdout)).toMatchObject({ number: 7, person: "ana", priority: 1 });
  expect(JSON.parse((await prq("inbox")).stdout)).toHaveLength(1);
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
});

test("MCP serves every operation as a tool that calls the server", async () => {
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [main, "mcp"], env }));
  try {
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining(["me", "create_team", "deposit", "inbox", "move", "add_category"]));
    const reply = await client.callTool({ name: "deposit", arguments: { url: "https://github.com/acme/app/pull/8" } });
    expect(JSON.parse((reply.content as { text: string }[])[0]?.text ?? "")).toMatchObject({ number: 8 });
    const refused = await client.callTool({ name: "move", arguments: { id: 999 } });
    expect(refused.isError).toBe(true);
  } finally {
    await client.close();
  }
});
