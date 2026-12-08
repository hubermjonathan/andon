---
name: verify-github
description: >
  Verify a change to how prq talks to GitHub: the GitHub App and `prq setup github`, sign-in through
  GitHub, the deposit check, and polling. Use after changing `github.ts`, `poll.ts`, the fake GitHub,
  or `setup.ts`, and before you fake a new GitHub call.
---

# Verify GitHub

A GitHub change is proven when the fake GitHub answers like the real one, and each GitHub call the change touches has run against real GitHub.

## Files this skill covers

- `packages/cli/src/setup.ts`
- `packages/server/src/fake-github.ts`
- `packages/server/src/github.ts`
- `packages/server/src/poll.ts`

## 1. Run the checks

Run `pnpm check`.

**Done when:** `pnpm check` passes on the commit you're verifying.

## 2. Match the fake to GitHub

The tests and the dev server run on `fake-github.ts`, so a fake that answers differently from GitHub hides bugs. For each GitHub call the change adds or changes, call the real API and compare its reply with the fake's:

- A call your own GitHub sign-in can make: `gh api <path>`, or `gh api graphql -f query='<the query from github.ts>'` with its variables as `-F` flags.
- A call that needs the app's JWT or an installation token, such as `/app/installations`: compare the fake with the reply schema in GitHub's REST docs now, and run the call itself in step 3.

**Done when:** every field the code reads is in the real reply, with the same name, type, and case.

## 3. Run it on real GitHub

This step needs the GitHub App's keys in `~/.config/prq/github-app.json`. If that file is missing, stop and ask the human to create the app. Run `bin/prq setup github` as a background process and give them the link it prints, because the browser steps are theirs.

1. Start `bin/prq serve --data .scratch/real/data` as a background process.
2. Sign in with `PRQ_HOME=.scratch/real bin/prq login`, which leaves the human's own token in `~/.config/prq` alone. Give the human the code and the link it prints. For the web sign-in, ask the human to open `http://127.0.0.1:7788/auth/github` in a browser on this machine. It ends on `/api/me`, showing their login.
3. With `PRQ_HOME=.scratch/real`, run each branch the change touches against real PRs: an open PR in a repo the app is installed on, a merged PR, a PR in a private repo the installation leaves out, and a PR whose owner hasn't installed the app.
4. For polling, restart the server, which polls at startup, and read the inbox. To see the poll remove a PR without changing GitHub, stop the server, insert a deposit of a merged PR into its database with PGlite, and start it again. PGlite imports only from `packages/server`, so run that script from there with the data folder's absolute path. To see a merge, a close, or a review, ask the human first and use a PR they pick, because each of those changes something on GitHub.
5. Stop the server.

**Done when:** each GitHub call the change touches has run against real GitHub with the result you expected.

## 4. Write the evidence

Record the `gh api` comparisons and the real run's commands and output, trimmed to the lines that show the result. Leave tokens, keys, and the client secret out.

## Where GitHub goes wrong

- The app's device flow stays off until someone turns it on in the app's settings, because a manifest can't. Until then, `prq login` fails.
- A private GitHub App installs only on the account that owns it. To install it on an organization you don't own, create it with `bin/prq setup github --public`.
- An installation token reads every public repo, including ones the installation leaves out. GitHub answers with no PR, not an error, only for a private repo the installation leaves out. An owner who hasn't installed the app gives prq no token, so prq can't see any of their PRs.
- The poller asks only for reviews that approve, request changes, or comment. It puts the state of the latest member review, in lowercase, on the `returned` or `left` event it records. The Slack plugin reacts to it.
- GitHub returns logins in the case people typed them. `github.login()` lowercases them, so compare logins in lowercase.
- The app only reads. prq never writes to GitHub, so any write in a real run is one the human made or approved.
