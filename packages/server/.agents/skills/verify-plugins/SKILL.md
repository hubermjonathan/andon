---
name: verify-plugins
description: >
  Verify a change to how prq loads and runs plugins: loading by package or path, plugin settings for
  each team and each person, secrets and the key that encrypts them, plugin migrations, the event
  feed, and plugin jobs. Use after changing `plugins.ts`, `vault.ts`, or the fake plugin.
---

# Verify plugins

The plugin loader is proven when a plugin loaded by the server reads and changes its settings through the CLI, never sends a secret back or stores it in plain text, keeps its own table, and reads each event once, across a restart.

## Files this skill covers

- `packages/server/src/plugins.ts`
- `packages/server/src/testing.ts`
- `packages/server/src/vault.ts`
- `packages/server/src/fake-plugin/`

## 1. Run the checks

Run `pnpm check`. The `plugins` tests in `packages/server/src/app.test.ts` run the fake plugin in `packages/server/src/fake-plugin/`, named echo. It has team settings with a secret, personal settings with one field of each kind the web UI's settings form draws, its own table, an event handler, and a job.

**Done when:** `pnpm check` passes on the commit you're verifying.

## 2. Run a plugin on the dev server

1. Start `pnpm dev --plugins packages/server/src/fake-plugin/index.ts` as a background process. `--plugins` takes a comma list of package names or paths, resolved from the folder you run in, and so does `bin/prq serve --plugins`.
2. As ana, create a team, then run each branch the change touches:
   - `bin/prq plugins` lists echo, with the JSON schema of its team and personal settings. Its token has `"secret": true`.
   - `bin/prq update-team-settings --team web --plugin echo --settings '{"channel":"#web","token":"xoxb-1"}'` shows the channel and `"secrets":["token"]`, and no token. A `null` unsets a setting.
   - The refusals: a plugin or setting that doesn't exist, a value the schema refuses, and bo before he joins the team.
   - `bin/prq update-my-settings --plugin echo --settings '{"handle":"@ana"}'`, then `bin/prq my-settings --plugin echo`, as ana and as bo.
   - Open ana's event stream, as the `verify-server` skill does. A change to settings sends a `settings` event with no secret in it.
3. Deposit a PR into the team, then stop the server. Read the fake plugin's table and the stored settings from the data folder:

   ```sh
   node --input-type=module -e 'import { PGlite } from "@electric-sql/pglite"; const db = await PGlite.create("../../.scratch/dev/data"); for (const t of ["echo_posts", "team_settings"]) console.log((await db.query(`select * from ${t}`)).rows)'
   ```

   Run it from `packages/server`, so Node finds PGlite. The token in `team_settings` starts with `prq1:`, and the plain token isn't in it. The echo row has `token_set: true`, so the plugin read the token back.
4. Start the server again on the same folder, wait a minute, stop it, and read the table again. It has the same rows, so the plugin didn't read the same events twice. `bin/prq team-settings` still lists the token in `secrets`, so the server opened it with the same key.
5. When the change touches the key, run `bin/prq serve` with `PRQ_HOME` set to an empty folder under `.scratch`, so you don't touch `~/.config/prq`:
   - With `--plugins` and no `--secret-key`, it makes `secret-key` in that folder with mode 600, and says to back it up. A second start uses the same file and says nothing.
   - With `--secret-key` naming a file that isn't there, it exits with an error.
   - Without `--plugins`, it makes no key.

**Done when:** each branch gave the output you expected, the table has one row for each team deposit, the stored token is sealed, and no output or event has the secret in it.

## 3. Write the evidence

Record each command and its output, trimmed to the lines that show the result.

## Where plugins go wrong

- Settings start unset, so the server refuses to load a plugin with a setting that has no default and isn't optional.
- prq seals each secret with AES-256-GCM before it stores it, as `prq1:` and then the IV, tag, and ciphertext in base64. The key lives in a file outside the database: `~/.config/prq/secret-key`, which `prq serve` makes the first time it loads a plugin, or the file `--secret-key` names. A secret that won't open with the server's key reads as unset, and the server's output says to set it again. prq never sends a secret back, on the API or on the event stream. A plugin reads it with `context.teamSettings` or `context.personSettings`.
- A plugin reads events from its own cursor, `plugin:<name>`. The first time the server loads a plugin, its cursor starts at the latest event, so the plugin skips what came before.
- prq records a plugin's migrations as `<plugin>/<file>` in the `migrations` table, and prefixes its job keys and kinds with `<plugin>:`. Name a plugin's tables after it, such as `echo_posts`.
- A plugin reads a team's inbox with `context.inbox`, and reuses the core's `quietUntil` and `reviewersOf` from `@prq/server`. Its tests run it on the real server through `@prq/server/testing`, as `packages/slack` does.
- One plugin's failure doesn't stop the others. An event a plugin fails on stays unread, and the plugin gets it again at each tick until it succeeds. A failed job is gone. A job for a plugin the server didn't load waits until it loads that plugin again. The server's output has each error.
