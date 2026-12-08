# Slack for prq

Posts each team's PRs to its Slack channel, mentions the reviewers, reacts as the PRs get reviewed, merged, or closed, and sends a summary of what's waiting.

## Set it up

1. Load the plugin: `prq serve --plugins @prq/slack`.
2. Create the team's Slack bot. At [api.slack.com/apps](https://api.slack.com/apps), choose **Create New App**, then **From a manifest**, pick your workspace, and paste `manifest.json`. Then choose **Install to Workspace**.
3. Copy the **Bot User OAuth Token** from **OAuth & Permissions**. It starts with `xoxb-`.
4. In the channel the team wants, invite the bot: `/invite @prq`.
5. In prq, open the team's settings, then **Slack**, and set the token and the channel. Or run `prq update-team-settings --team <team> --plugin slack --settings '{"token":"xoxb-…","channel":"#reviews"}'`.
6. Each member sets their Slack member ID in **Your settings**, so the bot can mention them. A reviewer with no member ID is named by their GitHub login, with no mention.
