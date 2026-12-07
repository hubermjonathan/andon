# prq

A PR inbox for teams and their agents.

Teams drown in PRs, and "ready for review" means something different to every author. With prq, people and agents deposit a PR when they judge it ready, into a personal inbox or a team's inbox, with a priority and a category. prq then nudges the team to review what matters first.

prq is early. The inbox core works from the web UI, the CLI, and MCP, you sign in with GitHub, and prq follows each deposited PR on GitHub. Notifications and the desktop app come next, as `docs/plan.md` lays out.

## Try it

prq signs in and reads PRs through a GitHub App you create once. `bin/prq setup github` creates it, then lists two steps to finish on GitHub: turn on the device flow, and install the app on the accounts whose PRs prq follows.

```sh
pnpm install
pnpm build
bin/prq setup github
bin/prq serve --data ~/.local/share/prq &
bin/prq login
bin/prq create-team --name web
bin/prq deposit --url https://github.com/owner/repo/pull/1 --team web --priority 1
bin/prq inbox --team web
```

The server also serves the web UI, at http://127.0.0.1:7788. `bin/prq help` lists every command, and `bin/prq mcp` serves the same operations as MCP tools over stdio.

## License

MIT
