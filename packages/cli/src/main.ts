#!/usr/bin/env node
import { type Name, operations } from "@prq/contract";
import { ApiFailure, call, tokenFile } from "./client.ts";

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

function usage() {
  const lines = ["Usage: prq <command> [--flag value ...]", ""];
  for (const [name, operation] of Object.entries(operations)) {
    const options = Object.entries(operation.input.shape).map(([key, field]) =>
      field.safeParse(undefined).success ? `[--${kebab(key)}]` : `--${kebab(key)}`,
    );
    lines.push(`  ${[kebab(name), ...options].join(" ")}`, `      ${operation.description}`);
  }
  lines.push(
    "  serve [--port 7788] [--host 127.0.0.1] [--data <dir>]",
    "      Run the prq server. PRQ_DEV_LOGIN=<login> signs that login in and saves its token.",
    "  mcp",
    "      Serve every command as an MCP tool over stdio",
  );
  return lines.join("\n");
}

async function main([command, ...args]: string[]) {
  if (!command || command === "help" || command === "--help") return console.log(usage());
  if (command === "mcp") return (await import("./mcp.ts")).serveMcp();
  if (command === "serve") {
    const options = flags(args);
    const { serve } = await import("@prq/server");
    const { url } = await serve({
      port: Number(options.port ?? 7788),
      host: options.host ?? "127.0.0.1",
      dataDir: options.data,
      devLogin: process.env.PRQ_DEV_LOGIN,
      tokenFile,
    });
    return console.error(`prq is serving on ${url}`);
  }
  const name = camel(command);
  if (!Object.hasOwn(operations, name)) throw new Error(`There's no command ${command}. Run prq help to list them.`);
  console.log(JSON.stringify(await call(name as Name, flags(args) as never), null, 2));
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(`prq: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = error instanceof ApiFailure ? 1 : 2;
});
