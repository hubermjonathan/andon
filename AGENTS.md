# prq

prq is a PR inbox. People and their agents deposit pull requests when they judge them ready, into a personal inbox or a team's inbox, with a priority and a category. prq then nudges the team to review them. `docs/design.md` is the design, and `docs/plan.md` is the build plan, one milestone at a time.

## Layout

- `packages/contract`: the operation table. Each operation has a name, an HTTP method and path, a Zod input, and a Zod output. The server's routes, the CLI's commands, and the MCP tools all come from it, so add or change an operation here first.
- `packages/server`: the Hono server, one handler for each operation, which the type check requires, the sign-in routes, the poller that follows each deposited PR, the event stream at `/api/events`, which sends each recorded event to the people who can see it, the notifier, which reads the events from a saved position and puts a `notify` event on each reviewer's stream when the team's settings say to, and the plugin loader, which runs each plugin's migrations and gives it its settings, the events, and timed jobs. Only `github.ts` talks to GitHub. The database is PGlite through raw SQL. A migration in `packages/server/migrations/` never changes after it lands.
- `packages/cli`: the `prq` CLI and `prq mcp`. Both call the server over HTTP with the token in `~/.config/prq/token`, or in `PRQ_TOKEN`.
- `packages/web`: the web UI, in React and Tailwind, built with Vite. It calls the same operations as the CLI, with the session cookie, and refetches what it shows after each event on the stream. The server serves `packages/web/dist`, which `pnpm build` writes.
- `packages/slack`: the Slack plugin. It calls Slack only from its jobs, and its tests run it on the real server, through `@prq/server/testing`, against a fake Slack.
- `bin/prq`: runs the CLI from a checkout.

## Work here

- Node 22.18 or later runs the TypeScript directly. Use only syntax that type stripping erases, so no enums, namespaces, or constructor parameter properties, and import local files with their `.ts` extension.
- `pnpm check` runs Biome, the type check, the verify skills' coverage check, and the tests. Run it before every commit.
- The tests run on an in-memory PGlite, against the fake GitHub in `packages/server/src/fake-github.ts`. It answers with the shapes the real API returns, so check a new GitHub call against the real API before you fake it.
- `pnpm dev` runs a local server against the fake GitHub, with three users signed in, and serves the web UI, which it rebuilds each time you change it. `pnpm dev --plugins packages/server/src/fake-plugin/index.ts` also loads the fake plugin. `pnpm dev --plugins packages/slack/src/index.ts` loads the Slack plugin, which posts to real Slack once a team sets its token. A server on real GitHub needs a GitHub App: `bin/prq setup github` creates one and saves its keys in `~/.config/prq/github-app.json`.
- Keep this repo free of any one company's names, hosts, and config. A company's deployment lives in that company's own repo, on top of the published package.
- Commit subjects are `<scope>: <description>`, 50 characters at most. Changes land through PRs, squash-merged.

## Verify your work

Each domain has a verify skill beside its code, at `packages/<package>/.agents/skills/verify-<domain>/SKILL.md`, and each skill lists the files it covers. `packages/<package>/.claude/skills` links to the same folder, for Claude Code.

- Before you call a change done, run `pnpm skills`. It lists the verify skills that cover the files you changed. Follow each one.
- In the same change, update each of those skills wherever your change makes it wrong or incomplete. When your change starts a new domain, such as a new package, write its verify skill.
- `pnpm check` fails when a file under `packages/` or `bin/` has no verify skill, or when a skill lists a file that's gone.
