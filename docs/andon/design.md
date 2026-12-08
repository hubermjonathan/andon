# Andon design

Andon is where you go for anything your coding agents need from you. The name comes from the andon cord on a factory line: a worker pulls it when they need help. In the first version, the only thing agents ask for is a check of a pull request. An agent adds a PR it wants you to look at. You check it and send it on. The PR comes back when a person reviews it, and it leaves when it merges or closes. Later kinds, such as a decision an agent is waiting on or a sign-in it needs, fit the same item model.

Andon is a SwiftUI app for one person, on macOS, iPadOS, and iOS, including iPhone Duo. It replaces prq, the TypeScript team inbox, in the same repo. The team product is a separate project, and this doc doesn't cover it.

[`plan.md`](plan.md) is the build plan.

## Items

An item is one thing waiting on you. Each item has a kind. In v1, the only kind is `pr`. Each kind brings its own source of updates, so a new kind adds code without changing the model or the CLI's verbs.

An item is in one of three states:

| State | Meaning | In the inbox |
|---|---|---|
| `new` | Added, and waiting for your check | Yes |
| `out` | You sent it on | No |
| `returned` | A person reviewed it after you sent it on | Yes |

CloudKit record type `Item`:

| Field | Type | Notes |
|---|---|---|
| `kind` | string | `pr` |
| `url` | string | The PR's URL on github.com |
| `repo` | string | `owner/name`, filled in by the Mac |
| `number` | int | Filled in by the Mac |
| `title` | string | Filled in by the Mac |
| `state` | string | `new`, `out`, or `returned` |
| `review` | string | The latest review by a person: `approved`, `changes_requested`, or `commented` |
| `ci` | string | `passing`, `failing`, or `running` |
| `enteredAt` | date | When the item last entered the inbox. The list sorts on it |
| `sentAt` | date | When you last sent it on |

Items carry no priority, note, or category. The PR's title and body already say what changed and what to check.

## How an item moves

- **Add:** run `andon add <url>` on the Mac, or tap **Add** on any device, which pastes a PR link. Either way works whatever the PR's state on GitHub, draft or ready. Adding a PR that's already tracked moves it back to `new`, at the top.
- **Send on:** moves the item to `out`, which hides it. Nothing changes on GitHub.
- **Return:** a review from a person other than you, submitted after `sentAt`, moves an `out` item to `returned`. Reviews from bot accounts (author type `Bot`) don't count, because bots often review on every push. A review on a `new` item only updates its `review` field.
- **Remove:** deletes the item, and Andon stops tracking the PR.
- **Merge or close:** the Mac deletes the item when the PR merges or closes on GitHub. No notification goes out.

When your agents add PRs is up to your own skills and flows, outside this repo.

## Devices

Only one Mac runs Andon: your personal Mac. It's the only device that talks to GitHub, and the only one with the CLI. Agents on other machines don't add PRs. You add any other PR yourself with **Add**.

- **Mac:** a menu bar icon with the count of inbox items. Clicking it shows the inbox, and the full window is one click away. No Dock icon. It starts at login, through `SMAppService`.
- **iPhone, iPad, and iPhone Duo:** read and write items in iCloud. They never sign in to GitHub. An item added on one of them shows only its link until the Mac fills in the rest.

Every device shows the same list:

- One list, newest first by `enteredAt`. Wide screens show the same list, wider: the Mac window, iPad, and iPhone Duo unfolded. iPhone Duo runs iOS, not iPadOS, and its inner screen has a regular horizontal size class.
- Each row shows the title, `repo#number`, why the item is there (new, or the review's state), how long since `enteredAt`, and CI status.
- Tapping a row opens the PR's URL in GitHub's app or the browser. Swiping sends the item on, or removes it.

## GitHub

The Mac app gets its token by running `/opt/homebrew/bin/gh auth token`, so it needs no OAuth app and no sign-in screen. That works only because the Mac app isn't sandboxed: a sandboxed app's child processes inherit its sandbox, and `gh` can't read its own token from inside one.

Every minute while the Mac is awake, one GraphQL query reads every tracked PR: its title, state, reviews with each author's type and `submittedAt`, and its CI rollup. GraphQL allows 5,000 points an hour, so a query a minute uses little of it. Andon reads github.com only. A change that comes in while the Mac sleeps waits until it wakes.

## Sync and push

Andon uses plain CloudKit: your private database, in one custom zone. It has no SwiftData, no `CKSyncEngine`, and no local database. Each device fetches every item when it opens and when a push arrives, and keeps the last fetch to show offline. Changes need a network. Writes save only the changed keys (`savePolicy` `.changedKeys`), so the Mac and a phone changing different fields don't conflict.

SwiftData would sync on its own and work offline, but it isn't worth it here. Its sync runs on silent pushes, which iOS may delay or drop. Visible alerts would need a subscription on Core Data's internal record names, which Apple doesn't say it supports. With at most about 50 items, fetching them all is cheap.

Pushes go out through notices:

- The Mac writes a `Notice` record for each add through the CLI and for each return. Its one field, `text`, holds the alert, such as "Approved: Fix the sign-in redirect". CloudKit may cut alert text over 100 characters, so keep it shorter.
- iPhone and iPad each hold a `CKQuerySubscription` that fires when a `Notice` is created, with an alert built from the `text` field.
- CloudKit doesn't push to the device that made the change. So the Mac shows the same text as a local notification.
- An add through **Add** writes no notice, since you just did it yourself.
- A notice exists only to set off a push. The Mac deletes notices older than a day, and that never touches an item. An item stays until its PR merges or closes, or you remove it.

## CLI

`andon` is a Swift command-line tool inside the app bundle, at `Andon.app/Contents/Helpers/andon`. It can't sit beside the app's own executable in `Contents/MacOS`, because on a case-insensitive disk `andon` and `Andon` are the same file. The cask's `binary` stanza links it onto your `PATH`.

| Command | What it does |
|---|---|
| `andon add <url>` | Adds the PR, or moves it back to `new` |
| `andon list` | Prints one line per item in the inbox. `--json` prints JSON for agents |
| `andon remove <url>` | Stops tracking the PR |

The CLI talks to the running app over a Unix socket at `~/Library/Application Support/Andon/andon.sock`. If the app isn't running, the CLI starts it. Each command prints its result, or an error with a non-zero exit code, so an agent knows whether it worked.

Andon has no MCP server. As of macOS 27, Apple gives MCP clients no way to call an app's App Intents, and any agent with a shell can run the CLI.

## Platforms and project

- Every target requires OS version 27: macOS 27, iOS 27, and iPadOS 27.
- [XcodeGen](https://github.com/yonaskolb/XcodeGen) generates the project. `project.yml` is in git, and the generated `.xcodeproj` isn't. The targets are the multiplatform app, the CLI, and the tests.
- One `.xcconfig` holds the bundle ID prefix and the team ID, so a fork sets its own.

## Distribution

- **iPhone and iPad:** TestFlight, internal testing only. A TestFlight build expires after 90 days.
- **Mac:** a Developer ID build, notarized, outside the sandbox. Mac TestFlight would require the sandbox, which would break `gh`. Each release puts a zip on GitHub Releases and updates the cask in `hubermjonathan/homebrew-tap`, so `brew upgrade` updates Andon and dot installs it like any other cask.
- **GitHub Actions:** runs the check script on each PR, and releases on each merge to `main`. The signing material, the App Store Connect API key, and the tap's deploy key are the repo's Actions secrets.
- **CloudKit environment:** TestFlight builds always use the production environment, and nothing changes that. The Mac build must use production too, or the Mac and the phones see different data. Set `com.apple.developer.icloud-container-environment` to `Production` in the Mac app's entitlements.

## Repo conventions

These carry over from prq:

- `AGENTS.md` holds the agent instructions, and `CLAUDE.md` is a symlink to it.
- Each area has a verify skill beside its code, and a check fails when a file has no skill or a skill lists a file that's gone.
- `scripts/check` generates the project, builds for macOS and iOS, runs the tests, and checks the skills' coverage. Run it before every commit.
- Commit subjects are `<scope>: <description>`, 50 characters at most. Changes land through PRs, squash-merged.
- The repo names no company.
