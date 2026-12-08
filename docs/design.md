# How prq works

prq is a PR inbox. Instead of a rule such as "a PR is ready when it's no longer a draft," each author decides when a PR is ready and deposits it. Agents deposit PRs too, for their human to approve first. prq keeps the inboxes, lets the team sort the flood by priority and category, and nudges people to review.

## Inboxes and deposits

- Each person has a private personal inbox. Each team has a team inbox, which only its members see.
- `prq deposit` with no team puts the PR in your personal inbox. `--team <name>` puts it straight into that team's inbox.
- A deposit into a personal inbox can name the team it's headed for with `--for`, along with that team's category and a priority. Moving it on then takes one action.
- Agents act as their human, with the same sign-in. By convention, an agent deposits into its human's personal inbox, and the human moves each PR on. A triage agent can deposit straight into a team inbox when its human tells it to.
- A deposit carries the PR's link, a note, a priority, and a category.
- prq checks each deposit on GitHub first. It refuses a PR it can't see, and one that's already merged or closed.
- A PR can sit in several teams' inboxes, and each inbox treats it separately.
- A PR leaves a team inbox when it merges or closes. It also leaves when a member of that team approves it, comments in a review, or requests changes.
- A PR that leaves on a review goes back to its author's personal inbox if the author uses prq, or else to the depositor's. It keeps its priority and category. GitHub already tells the author about the review, so the return notifies no one.
- The server polls GitHub every few minutes for each PR's state.

## Priorities and categories

One fixed scale covers every PR. The level says how soon the team reviews it, whoever wrote it.

| Level | Review it                         | From the team                                                   | From another team                                                  |
| ----- | --------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------ |
| P0    | Drop everything. Review it now.   | Production is broken, or a hotfix waits on this review.         | Their hotfix changes our code and can't ship without our approval. |
| P1    | Within a few working hours.       | It blocks a release cut, a backport, or a teammate's next step. | It blocks their release, or they have a deadline today.            |
| P2    | Normal. Today or tomorrow.        | Planned work that's ready. No one is blocked yet.               | A routine change that needs our approval as code owners.           |
| P3    | Backlog. When the queue is clear. | No one is waiting, such as a refactor or a cleanup.             | Extra work for us that blocks no one.                              |
| Unset | Triage it first.                  | Not prioritized yet.                                            | Not prioritized yet.                                               |

- Every deposit starts unset unless the depositor picks a level.
- prq marks each PR as from the team or from another team, by its author, so people can filter on it.
- Each team defines its own categories. Each category has a list of reviewers, and the team has a default list for PRs with no category. A category with no reviewers uses the default list, and an empty default list means every member. Each reviewer is a member.
- Any member, or their agent, sets the priority and category, at deposit time or later.

## Teams

- Anyone signed in can create a team, and becomes its first member.
- Every member can change every setting. There are no roles.
- A team's settings: its members, its categories and their reviewers, the default reviewers, its time zone, its quiet hours, which priorities notify, and which of those skip quiet hours. Each plugin adds its own settings to every team.

## Notifications

- A PR that lands in your personal inbox notifies you, on desktop only, even when you deposit it yourself, so a deposit by one of your agents notifies you, and so does a review that sends your PR back. It comes right away, at any hour. Plugins don't post it.
- Each team picks which priorities notify, and which of those skip quiet hours. A new team notifies on P0, P1, and P2, and only P0 skips quiet hours.
- A new team's quiet hours are 7 PM to 8 AM, in the time zone of the browser that created it, or UTC from the CLI and MCP. Quiet hours that start and end at the same time mean none.
- A team deposit at one of those priorities notifies the category's reviewers on desktop. The depositor, the author, and whoever moved it into the inbox are left out.
- A priority that skips quiet hours notifies right away, at any hour. The others wait until quiet hours end.
- When a member raises a team deposit to a priority that notifies, prq notifies as if the PR had just landed at that priority. The member who raised it is left out, and a notification still waiting for them for that PR drops.
- A notification that waits for quiet hours to end drops if the PR leaves the inbox, or falls to a priority that doesn't notify, before then.
- Each notification is an event on its person's event stream, which no one else sees.
- Plugins notify through their own channels, under their own settings.

## Plugins

- A plugin is a package that the server loads at startup. The server's configuration lists the plugins to load, such as `prq serve --plugins @prq/slack`, and the core code never names one.
- A plugin reads the same events as the event stream, from a position it saves, so it picks up where it stopped after a restart.
- A plugin declares its settings as Zod schemas: one for each team, and one for each person. Any member can change a team's settings, like every other team setting. Each person sets their own, once for all their teams.
- Generic operations read and change a team's plugin settings and your own, so the CLI, MCP, and the web UI reach every plugin's settings. The web UI shows a tab for each plugin in a team's settings and on your own settings page, with a form built from the plugin's schema.
- A setting that a plugin marks secret, such as a bot token, can be set but never read back. prq encrypts it with the server's secret key, which lives in a file outside the database, so a copy of the database alone doesn't give the secret away.
- A plugin keeps its own tables through its own migrations, and runs timed work on the server's scheduler.

### Slack

- `packages/slack` is the first plugin. Each team brings its own Slack bot.
- Its team settings: the bot token, the channel, which priorities post, the mention hours, the days with mention hours and summaries, the summary hours, and which priorities the summary lists. It posts and lists P0, P1, and P2, mentions from 9 AM to 5 PM, Monday to Friday, and sends one summary at 9 AM, until a member changes that.
- Its personal setting is your Slack member ID, so it can mention you.
- It posts each team deposit at a priority it posts to the team's channel, and mentions the category's reviewers. The depositor and the author are left out. A reviewer with no member ID is named by their GitHub login, with no mention.
- When a member raises a team deposit to a priority it posts, it posts then, or replies in the post's thread if the PR is posted already. The member who raised it is left out.
- A post at a priority that skips the team's quiet hours goes out right away, with its mentions. Every other post waits until quiet hours end. If it then goes out outside mention hours, its mentions come later, in a thread reply when mention hours start, if the PR still waits.
- Each post gets a reaction for the member review that sends the PR back, by its state: approved, changes requested, or commented. It gets another when the PR is merged or closed.
- The summary goes out at the summary hours, on the team's days. It lists the waiting PRs at its priorities, by category, and counts the rest. It skips a team whose inbox is empty.

## Entry points

- One operation table in `packages/contract` declares each operation once. The server's routes, input parsing, and reply checks come from it, and so do the typed client, the CLI commands, and the MCP tools.
- The `prq` CLI calls the server over HTTP. `prq mcp` serves every operation as an MCP tool over stdio, with the CLI's sign-in.
- The web UI and the desktop app use the same API.

## Architecture

- One server. The web UI, the desktop app, and the CLI are its clients.
- The server is Hono on Node. It serves the API under `/api`, the web UI at `/`, an event stream over SSE, and the desktop app's download and updates.
- The web UI is React and Tailwind, built with Vite, like T3 Code.
- Raw SQL runs on both Postgres and PGlite. Migrations run forward only, at startup.
- An append-only events table feeds the SSE stream, desktop notifications, and plugins. The stream resumes from `Last-Event-ID` and sends a heartbeat every 30 seconds.
- An in-process scheduler runs timed work for the core and for plugins, such as the end of quiet hours, with idempotent keys in the database.
- One server process runs at a time, so polling, the event stream, and plugins need no cross-process coordination.

## Sign-in

- Sign-in uses a GitHub App with read-only pull request access. The server polls GitHub with the app's installation token.
- The web UI and the desktop window use GitHub's web flow and get a prq session cookie. The CLI uses GitHub's device flow and gets a prq token.
- prq drops the GitHub user token after it reads the identity, and stores its own tokens only as hashes.
- The CLI keeps its token in a file only the user can read, with a `PRQ_TOKEN` override.
- `prq setup github` creates the GitHub App through GitHub's manifest flow. A manifest can't turn on the device flow, so the command asks you to turn it on in the app's settings.
- A private GitHub App installs only on the account that owns it. To install the app on an organization you don't own, create it with `--public`.

## Desktop app

- One Electron app. Its configuration sets the mode: with a server URL it's a client of that server, and without one it's in personal mode.
- It's a thin shell that loads the UI from its server. It adds native notifications, a dock badge, a tray icon, and updates. The badge counts the PRs waiting on you: those in your personal inbox, and those in your teams' inboxes whose reviewers include you. A hidden window stays alive for the event stream.
- Personal mode starts the same server as a child process on the app's own Node runtime, with PGlite, through your own GitHub App. Only you use it. It writes a daily dump of the database and keeps the last 7.
- The `prq` CLI ships inside the app, on the same runtime, and the app offers to put it on your PATH.
- The app keeps no secrets in the keychain, because an ad-hoc signature changes with every build and the keychain would prompt after each update.

## Builds and releases

- CI runs the checks on every PR. On a tag, it publishes `prq` to npm and attaches an ad-hoc signed macOS build to the GitHub release. No Apple account is involved.
- An install script downloads the app with curl, which doesn't quarantine it, so Gatekeeper never checks it. The script writes the server URL to the app's configuration and puts `prq` on the PATH.
- The app has its own updater. It downloads the new build from its server, checks the SHA-256 the server publishes, swaps the app, and relaunches. In personal mode, it updates from GitHub Releases.
- The server, the app, and the CLI share one version number.

## Deploying for a company

A company runs prq by installing a pinned version of the `prq` npm package into its own image, adding the matching app build to it, and giving it a Postgres database, the GitHub App's key, and the secret key for the plugins' secrets. That deployment lives in the company's own repo, not here.
