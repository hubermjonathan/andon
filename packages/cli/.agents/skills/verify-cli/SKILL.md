---
name: verify-cli
description: >
  Verify a change to the prq CLI or its MCP server: commands, flags, output, exit codes, the saved
  token, and `prq mcp`. Use after changing `packages/cli` or `bin/prq`.
---

# Verify the CLI

The CLI is proven when each command the change touches prints what you expect, on the stream you expect, with the exit code you expect, against a live server.

## Files this skill covers

- `bin/prq`
- `packages/cli/package.json`
- `packages/cli/src/cli.test.ts`
- `packages/cli/src/client.ts`
- `packages/cli/src/main.ts`
- `packages/cli/src/mcp.ts`

## 1. Run the checks

Run `pnpm check`. While you work, `pnpm vitest run packages/cli` is the quicker loop.

**Done when:** `pnpm check` passes on the commit you're verifying.

## 2. Run it on the dev server

Start `pnpm dev` as a background process. When it prints, it's ready, and it says how to act as ana, bo, or cy. Then check each branch the change touches:

- `bin/prq help` lists every operation with its flags, then `login`, `setup github`, `serve`, and `mcp`.
- A success prints JSON on stdout and exits 0. A refusal from the server prints `prq: <message>` on stderr and exits 1. Any other error, such as a bad flag or no server, exits 2. Read the exit code with `echo $?`.
- `PRQ_HOME=.scratch/dev/new bin/prq login` prints a code, then `Signed in as cy` with no browser, because the fake GitHub signs in the last user that `pnpm dev` signed in. It saves the token with mode 600, so `ls -l .scratch/dev/new/token` shows `-rw-------`.
- `PRQ_TOKEN` wins over the token file.
- A flag for a list takes its values split by commas, such as `--reviewers ana,bo`, and `--reviewers ""` sends an empty list. `bin/prq help` shows a list flag as `--reviewers a,b`.
- A flag for an object takes JSON, such as `--settings '{"channel":"#web"}'`. Anything else exits 2 with an example. `bin/prq help` shows it as `--settings <json>`.
- `bin/prq serve` with `--plugins` makes `secret-key` in `PRQ_HOME` the first time, with mode 600, and says to back it up. With `--secret-key <file>`, it reads that file, and exits 2 when the file isn't there. Run it with `PRQ_HOME` set to a folder under `.scratch`, so you don't touch `~/.config/prq`.
- `bin/prq mcp` serves every operation as a tool. Drive it by piping JSON-RPC lines into it:

  ```sh
  printf '%s\n' \
    '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"probe","version":"0"}}}' \
    '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
    '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
    '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"inbox","arguments":{}}}' \
    | PRQ_URL="$(cat .scratch/dev/url)" PRQ_HOME=.scratch/dev/ana bin/prq mcp
  ```

  Tool names are the snake_case of the operation names. A success comes back as JSON text, and a refusal has `"isError":true`. Replies can come back out of order, so match each one to its `id`.

Stop the dev server when you're done.

**Done when:** every branch the change touches has run, with the output, the stream, and the exit code you expected.

## 3. Write the evidence

For each branch, record the command, its output, and its exit code, trimmed to the lines that show the result.
