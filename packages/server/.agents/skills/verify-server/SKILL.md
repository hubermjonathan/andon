---
name: verify-server
description: >
  Verify a change to the prq server itself: sessions and cookies, the database and its migrations,
  the event stream, startup, and the dev server. Use after changing those parts of `packages/server`,
  and after adding a migration.
---

# Verify the server

The server is proven when each part the change touches works on a live server with real data on disk, not only on the tests' empty in-memory database.

## Files this skill covers

- `packages/server/migrations/`
- `packages/server/package.json`
- `packages/server/src/app.test.ts`
- `packages/server/src/app.ts`
- `packages/server/src/db.ts`
- `packages/server/src/dev.ts`
- `packages/server/src/events.ts`
- `packages/server/src/index.ts`

## 1. Run the checks

Run `pnpm check`.

**Done when:** `pnpm check` passes on the commit you're verifying.

## 2. Upgrade real data, when the change adds a migration

The tests start from an empty database every time, so only this step catches a migration that breaks data that's already there.

1. Make a worktree at the base: `git worktree add .scratch/worktrees/base $(git merge-base HEAD origin/main)`, and run `pnpm install` in it.
2. From your checkout, start the base's dev server as a background process: `node .scratch/worktrees/base/packages/server/src/dev.ts --dir .scratch/upgrade`. Give every table rows: create a team, add a member and a category, deposit, update, and move. Then stop the server.
3. Start your own dev server on the same folder: `node packages/server/src/dev.ts --dir .scratch/upgrade`.
4. Read the rows back with `bin/prq inbox` and `bin/prq team`, as the users who made them.
5. Stop the server, and remove the worktree with `git worktree remove .scratch/worktrees/base`.

**Done when:** the new code starts on the old data with no error, and every row made on the base reads back as you expect, new columns included.

## 3. Sign-in, when the change touches `app.ts`

Start `pnpm dev` as a background process, and check each branch the change touches:

- With no token, `/api/me` answers 401: `curl -s -o /dev/null -w '%{http_code}\n' "$(cat .scratch/dev/url)/api/me"`.
- A bearer token and the `prq_session` cookie both sign in: `curl -s -b "prq_session=$(cat .scratch/dev/bo/token)" "$(cat .scratch/dev/url)/api/me"`.
- `/auth/github` redirects to GitHub's authorize URL and sets `prq_state`: `curl -si "$(cat .scratch/dev/url)/auth/github"`. Cookies are `Secure` only behind HTTPS, so add `-H 'x-forwarded-proto: https'` to see the flag.
- `POST /auth/sign-out` with the cookie answers 204, and the same cookie then gets a 401 from `/api/me`.
- Any other path outside `/api` and `/auth` answers with the web UI's page, and a missing file such as `/assets/missing.js` answers 404.

The dev server's fake GitHub has a sign-in page, so the whole browser sign-in runs on the dev server. The `verify-web` skill drives it in a browser. The `verify-github` skill runs it on real GitHub.

**Done when:** each branch the change touches answers as you expect.

## 4. The event stream, when the change records or streams events

Start `pnpm dev` as a background process. Open a stream for ana and one for bo as background processes, each writing to its own file. curl needs `-N`, or it holds the events in its buffer:

```sh
curl -sN -H "authorization: Bearer $(cat .scratch/dev/ana/token)" "$(cat .scratch/dev/url)/api/events" > .scratch/dev/ana.events
```

1. As ana, make each change the change touches, such as `create-team`, a team deposit, a personal deposit, `update`, `move`, and `add-member` for bo.
2. Read both files. Each event shows `id:`, `event:` with its kind, and `data:` with the event as JSON.
3. Open a new stream with `-H 'last-event-id: <an id from step 2>'`. It sends every later event you can see right away.
4. Leave a stream idle for 30 seconds. It sends a `: heartbeat` line.

The dev server's fake GitHub can't merge or review a PR while it runs, so the tests cover the poller's `left` and `returned` events.

**Done when:** ana's file has an event for each change she can see, and bo's file has only the events for the team after he joined it, his own `notify` events, and none for ana's personal inbox.

## 5. Restart, when the change touches startup or the database

Make a deposit on the dev server, stop it, and start it again on the same `--dir`.

**Done when:** the deposit is still in the inbox after the restart.

## 6. Write the evidence

For each step you ran, record the commands and their output, trimmed to the lines that show the result.

## Where the server goes wrong

- PGlite lets only one process open a data folder. Stop one server before you start another on the same folder.
- A 500 reply means the server logged a stack trace. Read it in the server's output.
- The stream decides who sees an event by the memberships when it sends it. A new member gets the team's events from when they joined, not its history.
