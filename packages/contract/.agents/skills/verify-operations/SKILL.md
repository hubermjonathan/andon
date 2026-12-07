---
name: verify-operations
description: >
  Verify a change to a prq operation, in the contract or in its handler, by running it through HTTP,
  the CLI, and MCP on a live server. Use after adding or changing an operation in `packages/contract`
  or `packages/server/src/handlers.ts`.
---

# Verify an operation

An operation is proven when every branch it adds or changes has run on a live server and answered with the reply or the refusal you expect.

## Files this skill covers

- `packages/contract/`
- `packages/server/src/handlers.ts`

## 1. Run the checks

Run `pnpm check`. While you work, `pnpm vitest run packages/server/src/app.test.ts` is the quicker loop.

**Done when:** `pnpm check` passes on the commit you're verifying.

## 2. Run it on the dev server

1. Start `pnpm dev` as a background process. When it prints, it's ready, and it says how to act as ana, bo, or cy and which fake PRs you can deposit.
2. List the branches the change adds or changes: the success, each refusal the handler throws, a user who isn't on the team, and an author who is or isn't on the team when `fromTeam` matters.
3. Run every branch through the CLI, as `bin/prq <command> --<flag> <value>`. `bin/prq help` lists the commands and flags.
4. Run one success and one refusal over HTTP, with the user's token as a bearer: `curl -s -H "authorization: Bearer $(cat .scratch/dev/ana/token)" "$(cat .scratch/dev/url)/api/inbox"`. The paths are in `packages/contract/src/index.ts`.
5. Run the same success and refusal over MCP, the way the `verify-cli` skill drives `bin/prq mcp`.
6. Stop the dev server.

**Done when:** every branch has run through the CLI, and one success and one refusal have run over both HTTP and MCP, each with the output you expected.

## 3. Write the evidence

For each branch, record the command and its output, trimmed to the lines that show the result.

## Where operations go wrong

- A refusal is a 400, 403, 404, or 409 with an `error` message. Any other failure is a 500, and the dev server's output has the stack.
- `bin/prq help` shows a flag as optional only when its Zod field accepts `undefined`.
- Logins are lowercase everywhere inside prq, so try an input with a capital letter in it.
- The CLI sends each flag as a string, or a list of strings for a list, and the contract's `z.coerce` makes numbers of them. A list of numbers needs coerced items, as `Priorities` has.
