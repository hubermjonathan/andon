---
name: verify-plugins
description: >
  Verify a change to how prq loads and runs plugins: loading by package or path, plugin settings for
  each team and each person, secrets, plugin migrations, the event feed, and plugin jobs. Use after
  changing `plugins.ts` or the fake plugin.
---

# Verify plugins

The plugin loader is proven when a plugin loaded by the server reads and changes its settings through the CLI, never sends a secret back, keeps its own table, and reads each event once, across a restart.

## Files this skill covers

- `packages/server/src/plugins.ts`
- `packages/server/src/fake-plugin/`

## 1. Run the checks

Run `pnpm check`. The `plugins` tests in `packages/server/src/app.test.ts` run the fake plugin in `packages/server/src/fake-plugin/`, named echo. It has team settings with a secret, personal settings, its own table, an event handler, and a job.

**Done when:** `pnpm check` passes on the commit you're verifying.

## 2. Run a plugin on the dev server

1. Start `pnpm dev --plugins packages/server/src/fake-plugin/index.ts` as a background process. `--plugins` takes a comma list of package names or paths, resolved from the folder you run in, and so does `bin/prq serve --plugins`.
2. As ana, create a team, then run each branch the change touches:
   - `bin/prq plugins` lists echo, with the JSON schema of its team and personal settings. Its token has `"secret": true`.
   - `bin/prq update-team-settings --team web --plugin echo --settings '{"channel":"#web","token":"xoxb-1"}'` shows the channel and `"secrets":["token"]`, and no token. A `null` unsets a setting.
   - The refusals: a plugin or setting that doesn't exist, a value the schema refuses, and bo before he joins the team.
   - `bin/prq update-my-settings --plugin echo --settings '{"handle":"@ana"}'`, then `bin/prq my-settings --plugin echo`, as ana and as bo.
   - Open ana's event stream, as the `verify-server` skill does. A change to settings sends a `settings` event with no secret in it.
3. Deposit a PR into the team, then stop the server. Read the fake plugin's table from the data folder:

   ```sh
   node --input-type=module -e 'import { PGlite } from "@electric-sql/pglite"; const db = await PGlite.create(".scratch/dev/data"); console.log((await db.query("select * from echo_posts")).rows)' 
   ```

   Run it from `packages/server`, with the folder as `../../.scratch/dev/data`, so Node finds PGlite.
4. Start the server again on the same folder, wait a minute, stop it, and read the table again. It has the same rows, so the plugin didn't read the same events twice.

**Done when:** each branch gave the output you expected, the table has one row for each team deposit, and no output or event has the secret in it.

## 3. Write the evidence

Record each command and its output, trimmed to the lines that show the result.

## Where plugins go wrong

- Settings start unset, so the server refuses to load a plugin with a setting that has no default and isn't optional.
- prq stores a secret as it is in the database, and never sends it back, on the API or on the event stream. A plugin reads it with `context.teamSettings` or `context.personSettings`.
- A plugin reads events from its own cursor, `plugin:<name>`. The first time the server loads a plugin, its cursor starts at the latest event, so the plugin skips what came before.
- prq records a plugin's migrations as `<plugin>/<file>` in the `migrations` table, and prefixes its job keys and kinds with `<plugin>:`. Name a plugin's tables after it, such as `echo_posts`.
- One plugin's failure doesn't stop the others. An event a plugin fails on stays unread, and the plugin gets it again at each tick until it succeeds. A failed job is gone. A job for a plugin the server didn't load waits until it loads that plugin again. The server's output has each error.
