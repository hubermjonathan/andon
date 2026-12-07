# Build plan

Each milestone ends with prq working end to end on a real run, not only in tests.

## 1. The inbox core

Personal and team inboxes, teams, categories, priorities, and moving a personal deposit to its team, through the CLI and MCP, on PGlite.

- The operation table, with the server's routes, the CLI commands, and the MCP tools built from it.
- Sessions stored as token hashes. `PRQ_DEV_LOGIN` signs one login in for local runs and tests, until GitHub sign-in lands.
- Done when `bin/prq serve` and the CLI deposit, move, and list PRs, and the data survives a restart.

## 2. GitHub

- `prq setup github` creates the GitHub App through the manifest flow.
- Sign-in: the web flow for browsers and the device flow for the CLI.
- Polling each deposited PR's state with the installation token. A merge or close takes a PR out of every inbox. A review by a team member takes it out of that team's inbox and returns it to its author or depositor.
- prq marks each PR as from the team or from another team.

## 3. The web UI and the event stream

- The append-only events table and the SSE stream.
- The web UI, in T3 Code's design and on its stack, served by the server: the inboxes, deposits, teams, and their settings.

## 4. Notifications and plugins

- Team settings for the reviewers of each category, the time zone, the quiet hours, which priorities notify, and which of those skip quiet hours.
- The scheduler, and who gets notified and when, for the desktop app to show in milestone 5.
- The plugin loader: team and personal plugin settings and their operations, each plugin's tab in the web UI, plugin tables, and the event feed.
- The Slack plugin: its settings, posts, thread mentions, reactions, and the summary.

## 5. The desktop app

- The Electron shell, its notifications, its updater, and the CLI on its runtime.
- Personal mode, with its local server and daily dumps.
- The install script, and the ad-hoc signed build in CI.

## 6. A shared server

- Postgres support beside PGlite, health and readiness checks, and npm releases, so a company can deploy prq from the package.
