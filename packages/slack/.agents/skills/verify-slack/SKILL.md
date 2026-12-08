---
name: verify-slack
description: >
  Verify a change to the Slack plugin: its settings, its posts and mentions, its reactions, its
  summary, and the fake Slack. Use after changing `packages/slack`, and before you fake a new Slack
  call.
---

# Verify Slack

The Slack plugin is proven when the fake Slack answers like the real one, and each post, thread reply, and reaction the change touches has gone out to a real Slack channel.

## Files this skill covers

- `packages/slack/`

## 1. Run the checks

Run `pnpm check`. The tests in `packages/slack/src/slack.test.ts` run the plugin on the real server, against the fake GitHub and the fake Slack in `packages/slack/src/fake-slack.ts`. They pass a time to each tick, so they can cross quiet hours, mention hours, and days.

**Done when:** `pnpm check` passes on the commit you're verifying.

## 2. Match the fake to Slack

This step and the next need a test workspace's bot, made from `packages/slack/manifest.json` as the README says, and a channel it's in. Read its token from `PRQ_SLACK_TOKEN` and the channel's ID from `PRQ_SLACK_CHANNEL`. If either is unset, stop and ask the human to set up the bot and put both in their shell's environment. Never print the token.

For each Slack method the change adds or changes, call it on Slack and compare the reply with the fake's:

```sh
curl -s https://slack.com/api/chat.postMessage -H "authorization: Bearer $PRQ_SLACK_TOKEN" \
  -H 'content-type: application/json; charset=utf-8' -d "{\"channel\":\"$PRQ_SLACK_CHANNEL\",\"text\":\"prq test\"}"
```

Check the replies for success and for the errors the code handles, such as `already_reacted` from `reactions.add`.

**Done when:** every field the code reads is in the real reply, with the same name and type.

## 3. Run it on real Slack

1. Start `pnpm dev --plugins packages/slack/src/index.ts` as a background process.
2. As ana, create a team, add bo, and set the plugin's team settings with `PRQ_URL=$(cat .scratch/dev/url) PRQ_HOME=.scratch/dev/ana bin/prq update-team-settings --team <team> --plugin slack --settings "{\"token\":\"$PRQ_SLACK_TOKEN\",\"channel\":\"$PRQ_SLACK_CHANNEL\"}"`. Its output lists the token in `secrets`, with no value.
3. As bo, set `memberId` to the human's Slack member ID only if they agree to be mentioned. Otherwise leave it unset, and the post names bo with no mention.
4. Run each branch the change touches. Times follow the team's time zone, so to see one, set it a minute or two ahead and wait:
   - Deposit the fake PRs into the team at different priorities, and raise one.
   - Set the team's quiet hours to end soon, with `bin/prq update-team`, and deposit at P1. The post waits until they end.
   - Set `mentionStart` soon, and post outside mention hours. The mentions come in a thread reply at `mentionStart`.
   - Set `summaryHours` soon. The summary goes out then.
   - The dev server's fake GitHub can't review, merge, or close a PR from outside, so the tests cover what sets off a reaction. Step 2's `reactions.add` call covers Slack's side.
5. Read the channel in a browser. Stop the server.

**Done when:** each post, thread reply, reaction, and summary the change touches is in the channel, with the text you expected.

## 4. Write the evidence

Record the `curl` comparisons and the real run's commands and output, trimmed to the lines that show the result, with a screenshot of the channel. Leave the token out.

## Where Slack goes wrong

- Slack answers HTTP 200 with `"ok": false` and an `error`. The plugin throws on `ok: false`, so check `ok`, not the status.
- The plugin calls Slack only from its jobs, never from its event handler. A failed job is gone, so a bad token loses that post but holds up nothing. A failed event would stay unread and stall every later event for the plugin.
- `chat.postMessage` takes a channel's name or ID, but `reactions.add` needs the ID. The plugin stores the ID from the post's reply, in `slack_posts`.
- The bot can post only in a channel it's in. A missing invite answers `not_in_channel`.
- Mentions need each person's Slack member ID, from their personal settings. A reviewer with none is named by their GitHub login, which mentions no one.
- Slack's mrkdwn treats `&`, `<`, and `>` as markup. The plugin escapes them in titles, notes, and names.
- Times in the settings are in the team's time zone, and the days are the team's local days. `hours.ts` finds the next time across a daylight saving change.
