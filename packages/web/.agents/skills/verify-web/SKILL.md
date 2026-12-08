---
name: verify-web
description: >
  Verify a change to prq's web UI in a real browser: the inboxes, the side panel, the deposit dialog,
  team settings, plugin settings, your own settings, sign-in, live updates, and the light and dark
  themes. Use after changing `packages/web`.
---

# Verify the web UI

The web UI is proven when a person could do the change's task in a real browser on the dev server, in both themes, and the page updates by itself when someone else changes the same data.

## Files this skill covers

- `packages/web/`

## 1. Run the checks

Run `pnpm check` and `pnpm build`. The build catches what the type check can't, such as a CSS import that doesn't resolve.

**Done when:** both pass on the commit you're verifying.

## 2. Open it in a browser

1. Start `pnpm dev` as a background process. It builds the UI, rebuilds it each time a file under `packages/web` changes, and prints the URL to open. For plugin settings, start `pnpm dev --plugins packages/server/src/fake-plugin/index.ts`. The fake plugin's personal settings have one field of each kind the settings form draws.
2. Give the page something to show. As ana, with `PRQ_URL=$(cat .scratch/dev/url) PRQ_HOME=.scratch/dev/ana bin/prq`, create a team, add bo and a few categories, and deposit the fake PRs at different priorities, into the team and into ana's own inbox.
3. Open the URL in a browser you can drive and screenshot, such as your harness's browser tool or Playwright. Click **Continue with GitHub**, then **Authorize** on the fake GitHub's page, which signs you in as the login in its box, ana by default.
4. Do the change's task the way a person would: click, type, and pick from menus. After each rebuild, reload the page.

**Done when:** you've done the change's task in the browser, and each step showed what you expected.

## 3. Check what a person sees

- **The look:** each screen the change touches looks like the rest of the UI. Take a screenshot of each.
- **Dark mode:** switch the browser to the dark color scheme and look again.
- **Live updates:** with the page open, change the same data as another user, such as `PRQ_HOME=.scratch/dev/bo bin/prq update --id 1 --priority 0`. The page shows the change within a second, with no reload.
- **Refusals:** cause one, such as moving a PR to a team whose inbox already has it. The page shows the server's message.
- **Another member:** sign in as bo in a private window, with `bo` in the fake GitHub's box, to see what a second member sees.
- **The console:** it has no errors, except a 401 from the first `/api/me` before you sign in.

**Done when:** each check that applies to the change passes, and you have the screenshots.

## 4. Write the evidence

Put the screenshots in the PR body with `![alt](./file.png)` and attach them with `gh pr create --attach`. Add the commands you ran and their output, trimmed to the lines that show the result.

## Where the web UI goes wrong

- Tailwind writes CSS only for class names spelled out in full in the source. A class built at runtime, such as `` `priority-${level}` ``, gets no CSS. Spell out each one, as `ui.tsx` does.
- The dev server builds into `.scratch/dev/web`. `bin/prq serve` serves `packages/web/dist`, which `pnpm build` writes. A change to how the server serves the UI needs a check on both.
- The page refetches what it shows after each event on the stream. Data you fetch outside `useCall` won't update live.
- Setting a `<select>`'s value from a script doesn't reach React. Use your browser tool's action for picking an option.
- A plugin's settings page is a form that `plugins.tsx` builds from the plugin's JSON schema: a text field, a password field for a secret, a checkbox, a menu for an enum, toggles for an array of up to 10 choices, and a JSON field for anything else. A secret's field never shows its value, only whether it's set. A new kind of setting falls back to the JSON field, so check how a new plugin's settings look.
- The Plugins group in team settings, and the settings link beside **Sign out**, show only when a plugin has settings of that kind. Check the screens you touched without `--plugins` too.
- A time field saves when it loses focus. Keys a browser tool sends go into whichever part of the time has focus, so read the saved value back with `bin/prq team`.
