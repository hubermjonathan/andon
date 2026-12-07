#!/usr/bin/env node
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { type Name, operations } from "@prq/contract";
import { z } from "zod";
import { ApiFailure, call, home, saveToken, send, url } from "./client.ts";

const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const camel = (flag: string) => flag.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());

function flags(args: string[]) {
  const parsed: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const match = args[i]?.match(/^--([a-z-]+)(?:=(.*))?$/);
    if (!match?.[1]) throw new Error(`Expected a flag such as --url, not ${args[i]}`);
    const value = match[2] ?? args[++i];
    if (value === undefined) throw new Error(`--${match[1]} needs a value`);
    parsed[camel(match[1])] = value;
  }
  return parsed;
}

const list = (field: z.ZodType | undefined) =>
  (field instanceof z.ZodOptional ? field.unwrap() : field) instanceof z.ZodArray;

function input(name: Name, values: Record<string, string>) {
  const shape: Record<string, z.ZodType> = operations[name].input.shape;
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, list(shape[key]) ? value.split(",").filter(Boolean) : value]),
  );
}

function usage() {
  const lines = ["Usage: prq <command> [--flag value ...]", ""];
  for (const [name, operation] of Object.entries(operations)) {
    const options = Object.entries(operation.input.shape as Record<string, z.ZodType>).map(([key, field]) => {
      const flag = list(field) ? `--${kebab(key)} a,b` : `--${kebab(key)}`;
      return field.safeParse(undefined).success ? `[${flag}]` : flag;
    });
    lines.push(`  ${[kebab(name), ...options].join(" ")}`, `      ${operation.description}`);
  }
  lines.push(
    "  login",
    "      Sign in with GitHub, and save your token for the CLI and MCP",
    "  setup github [--url <server url>] [--public]",
    "      Create the GitHub App the prq server signs in and reads PRs with. --public lets other accounts install it.",
    "  serve [--port 7788] [--host 127.0.0.1] [--data <dir>] [--github-app <file>]",
    "      Run the prq server",
    "  mcp",
    "      Serve every command as an MCP tool over stdio",
  );
  return lines.join("\n");
}

const appFile = join(home, "github-app.json");

async function login() {
  const start = (await send("POST", "/auth/device")).reply as {
    device_code: string;
    user_code: string;
    verification_uri: string;
    interval: number;
  };
  console.error(`To sign in, open ${start.verification_uri} and enter ${start.user_code}`);
  let interval = start.interval;
  for (;;) {
    await sleep(interval * 1000);
    const { status, reply } = await send("POST", "/auth/device/token", { device_code: start.device_code });
    const answer = reply as { interval?: number; token: string; login: string };
    if (status === 202) {
      interval = answer.interval ?? interval;
      continue;
    }
    await saveToken(answer.token);
    return console.error(`Signed in as ${answer.login}`);
  }
}

async function main([command, ...args]: string[]) {
  if (!command || command === "help" || command === "--help") return console.log(usage());
  if (command === "mcp") return (await import("./mcp.ts")).serveMcp();
  if (command === "login") return login();
  if (command === "setup" && args[0] === "github") {
    const options = flags(args.slice(1).filter((arg) => arg !== "--public"));
    const { setupGitHub } = await import("./setup.ts");
    return setupGitHub({ serverUrl: options.url ?? url, public: args.includes("--public"), file: appFile });
  }
  if (command === "serve") {
    const options = flags(args);
    const { connect, loadApp, serve } = await import("@prq/server");
    const served = await serve({
      port: Number(options.port ?? 7788),
      host: options.host ?? "127.0.0.1",
      dataDir: options.data,
      github: connect(await loadApp(options.githubApp ?? appFile)),
    });
    return console.error(`prq is serving on ${served.url}`);
  }
  const name = camel(command);
  if (!Object.hasOwn(operations, name)) throw new Error(`There's no command ${command}. Run prq help to list them.`);
  console.log(JSON.stringify(await call(name as Name, input(name as Name, flags(args)) as never), null, 2));
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(`prq: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = error instanceof ApiFailure ? 1 : 2;
});
