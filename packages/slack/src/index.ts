import type { Output, StreamEvent } from "@prq/contract";
import { type Context, definePlugin, quietUntil, reviewersOf } from "@prq/server";
import { z } from "zod";
import { next, weekdays, within } from "./hours.ts";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "A 24-hour time, such as 09:00");
const priorities = z.array(z.number().int().min(0).max(3));

const team = z.object({
  token: z
    .string()
    .startsWith("xoxb-", "A bot token, which starts with xoxb-")
    .optional()
    .meta({ secret: true })
    .describe("The bot's token, which starts with xoxb-"),
  channel: z.string().optional().describe("The channel it posts to, by name or ID. Invite the bot to it first"),
  priorities: priorities.default([0, 1, 2]).describe("The priorities it posts"),
  mentionStart: time.default("09:00").describe("When mention hours start, in the team's time zone"),
  mentionEnd: time.default("17:00").describe("When mention hours end"),
  days: z
    .array(z.enum(weekdays))
    .default(["mon", "tue", "wed", "thu", "fri"])
    .describe("The days with mention hours and summaries"),
  summaryHours: z.array(time).default(["09:00"]).describe("When the summary goes out, in the team's time zone"),
  summaryPriorities: priorities.default([0, 1, 2]).describe("The priorities the summary lists"),
});

const person = z.object({
  memberId: z
    .string()
    .regex(/^[UW][A-Z0-9]{2,}$/, "A Slack member ID, such as U0123456789")
    .optional()
    .meta({ title: "Member ID" })
    .describe(
      "Your Slack member ID, so it can mention you. In Slack, open your profile, then More, then Copy member ID",
    ),
});

type Settings = z.output<typeof team>;
type Slack = Context<typeof team, typeof person>;
type Deposit = Output<"deposit">;
type Planned = { deposit: number; team: string; by: string | null; raised?: boolean };
type Post = { team: string; channel: string; ts: string };

const reactions = {
  approved: "white_check_mark",
  changes_requested: "pencil2",
  commented: "speech_balloon",
  merged: "tada",
  closed: "x",
};

const mrkdwn = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function age(iso: string, now: Date) {
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60_000));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h`;
  return `${Math.round(minutes / 60 / 24)}d`;
}

const reviewers = (info: Output<"team">, d: Deposit, by: string | null) =>
  reviewersOf(info, d.category).filter((login) => ![d.depositor, d.author, by].includes(login));

const line = (d: Deposit) =>
  [
    `P${d.priority}`,
    `<${d.url}|${mrkdwn(`${d.repo}#${d.number}`)}>${d.title ? ` ${mrkdwn(d.title)}` : ""}`,
    d.author && `by ${mrkdwn(d.author)}`,
  ]
    .filter(Boolean)
    .join(" · ");

function summary(name: string, inbox: Deposit[], settings: Settings, now: Date) {
  const listed = inbox.filter((d) => d.priority !== null && settings.summaryPriorities.includes(d.priority));
  const groups = Map.groupBy(listed, (d) => d.category ?? "");
  const order = [...groups.keys()].sort((a, b) => (a && b ? a.localeCompare(b) : a ? -1 : 1));
  const rest = inbox.length - listed.length;
  return [
    `*Waiting for review in ${mrkdwn(name)}*`,
    ...order.flatMap((category) => [
      `*${category ? mrkdwn(category) : "No category"}*`,
      ...(groups.get(category) ?? []).map((d) => `• ${line(d)} · ${age(d.depositedAt, now)}`),
    ]),
    ...(rest ? [`_${rest} more at other priorities_`] : []),
  ].join("\n");
}

export function slack(api = "https://slack.com/api") {
  async function call(token: string, method: string, body: object) {
    const response = await fetch(`${api}/${method}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
    });
    const reply = (await response.json()) as { ok: boolean; error?: string; channel?: string; ts?: string };
    if (!reply.ok) throw new Error(`Slack's ${method} answered ${reply.error ?? response.status}`);
    return reply;
  }

  const say = (token: string, channel: string, text: string, thread?: string) =>
    call(token, "chat.postMessage", { channel, text, thread_ts: thread, unfurl_links: false, unfurl_media: false });

  async function postOf(context: Slack, deposit: number) {
    const rows = await context.db.query<Post>("select team, channel, ts from slack_posts where deposit = $1", [
      deposit,
    ]);
    return rows.rows[0];
  }

  async function waiting(context: Slack, name: string, id: number) {
    const settings = await context.teamSettings(name);
    const d = (await context.inbox(name)).find((d) => d.id === id);
    const { token, channel } = settings;
    if (!token || !channel || d?.priority == null || !settings.priorities.includes(d.priority)) return undefined;
    return { d, settings, token, channel };
  }

  async function mentions(context: Slack, people: string[]) {
    const tags = [];
    for (const login of people) {
      const { memberId } = await context.personSettings(login);
      tags.push(memberId ? `<@${memberId}>` : login);
    }
    return tags.join(" ");
  }

  async function planSummary(context: Slack, name: string, now: Date) {
    const settings = await context.teamSettings(name);
    const { timeZone } = await context.team(name);
    const at = settings.token && settings.channel ? next(now, timeZone, settings.summaryHours, settings.days) : null;
    if (at) await context.later(`summary:${name}`, "summary", at, { team: name });
    else await context.cancel(`summary:${name}`);
  }

  async function events(event: StreamEvent, context: Slack, now: Date) {
    if (event.kind === "settings" || event.kind === "team") {
      if (event.team && (event.kind === "team" || event.plugin === "slack"))
        await planSummary(context, event.team, now);
      return;
    }
    if (event.kind === "notify") return;
    const d = event.deposit;
    if (event.kind === "returned" || event.kind === "left") {
      const outcome = event.kind === "left" && event.reason !== "reviewed" ? event.reason : event.review;
      if (!outcome || !(await postOf(context, d.id))) return;
      const name = reactions[outcome];
      await context.later(`react:${d.id}:${name}`, "react", now, { deposit: d.id, name, last: event.kind === "left" });
      return;
    }
    if (d.person !== null || d.team === null || d.priority === null) return;
    const landed = event.kind === "deposited" || event.kind === "moved";
    const raised = event.kind === "updated" && (event.before?.priority == null || d.priority < event.before.priority);
    if (!landed && !raised) return;
    if (!(await context.teamSettings(d.team)).priorities.includes(d.priority)) return;
    const info = await context.team(d.team);
    const runAt = info.skipQuietHours.includes(d.priority) ? now : (quietUntil(info, now) ?? now);
    const planned: Planned = { deposit: d.id, team: d.team, by: event.by, raised };
    await context.later(`post:${d.id}`, "post", runAt, planned);
  }

  return definePlugin({
    name: "slack",
    title: "Slack",
    team,
    person,
    migrations: new URL("../migrations/", import.meta.url),
    events,
    jobs: {
      async post(data, context, now) {
        const { deposit: id, team: name, by, raised } = data as Planned;
        const found = await waiting(context, name, id);
        if (!found) return;
        const { d, settings, token, channel } = found;
        const info = await context.team(name);
        const people = reviewers(info, d, by);
        const urgent = d.priority !== null && info.skipQuietHours.includes(d.priority);
        const mentionNow =
          urgent || within(now, info.timeZone, settings.mentionStart, settings.mentionEnd, settings.days);
        const tags = mentionNow ? await mentions(context, people) : "";
        const post = await postOf(context, id);
        if (raised && post) {
          await say(token, post.channel, [`Raised to P${d.priority}.`, tags].filter(Boolean).join(" "), post.ts);
        } else {
          const note = d.note && `> ${mrkdwn(d.note)}`;
          const text = [`${line(d)}${d.category ? ` · ${mrkdwn(d.category)}` : ""}`, note, tags].filter(Boolean);
          const reply = await say(token, channel, text.join("\n"));
          await context.db.query(
            `insert into slack_posts (deposit, team, channel, ts) values ($1, $2, $3, $4)
             on conflict (deposit) do update set team = $2, channel = $3, ts = $4`,
            [id, name, reply.channel, reply.ts],
          );
        }
        if (mentionNow || !people.length) return;
        const at = next(now, info.timeZone, [settings.mentionStart], settings.days);
        if (at) await context.later(`mention:${id}`, "mention", at, { deposit: id, team: name, by } satisfies Planned);
      },
      async mention(data, context) {
        const { deposit: id, team: name, by } = data as Planned;
        const found = await waiting(context, name, id);
        const post = await postOf(context, id);
        if (!found || !post) return;
        const tags = await mentions(context, reviewers(await context.team(name), found.d, by));
        if (tags) await say(found.token, post.channel, `${tags} This is waiting for your review.`, post.ts);
      },
      async react(data, context) {
        const { deposit: id, name, last } = data as { deposit: number; name: string; last: boolean };
        const post = await postOf(context, id);
        if (!post) return;
        const { token } = await context.teamSettings(post.team);
        if (last) await context.db.query("delete from slack_posts where deposit = $1", [id]);
        if (!token) return;
        await call(token, "reactions.add", { channel: post.channel, timestamp: post.ts, name }).catch(
          (error: Error) => {
            if (!error.message.endsWith("already_reacted")) throw error;
          },
        );
      },
      async summary(data, context, now) {
        const { team: name } = data as { team: string };
        await planSummary(context, name, now);
        const settings = await context.teamSettings(name);
        const inbox = await context.inbox(name);
        if (settings.token && settings.channel && inbox.length) {
          await say(settings.token, settings.channel, summary(name, inbox, settings, now));
        }
      },
    },
  });
}

export default slack();
