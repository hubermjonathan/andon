# prq

A PR inbox for teams and their agents.

Teams drown in PRs, and "ready for review" means something different to every author. With prq, people and agents deposit a PR when they judge it ready, into a personal inbox or a team's inbox, with a priority and a category. prq then nudges the team to review what matters first.

prq is early. The inbox core works from the CLI and MCP. Sign-in with GitHub, the web UI, notifications, and the desktop app come next, as `docs/plan.md` lays out.

## Try it

```sh
pnpm install
PRQ_DEV_LOGIN=you bin/prq serve --data ~/.local/share/prq &
bin/prq create-team --name web
bin/prq deposit --url https://github.com/owner/repo/pull/1 --team web --priority 1
bin/prq inbox --team web
```

`bin/prq help` lists every command, and `bin/prq mcp` serves the same operations as MCP tools over stdio.

## License

MIT
