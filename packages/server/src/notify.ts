import type { Output, StreamEvent } from "@prq/contract";
import type { Db } from "./db.ts";
import { record } from "./events.ts";
import { deposit, type Row, readTeam, select } from "./handlers.ts";
import { cancel, follow, later, runDue } from "./scheduler.ts";

type Team = Output<"team">;
type Reason = "landed" | "raised" | "returned";
type Planned = { deposit: number; person: string; team: string | null; reason: Reason };

const day = 24 * 60;
const minutes = (time: string) => {
  const [hours, mins] = time.split(":").map(Number);
  return (hours ?? 0) * 60 + (mins ?? 0);
};
const wrap = (mins: number) => (((mins % day) + day + day / 2) % day) - day / 2;

function local(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return part("hour") * 60 + part("minute");
}

export function quietUntil(team: Pick<Team, "timeZone" | "quietStart" | "quietEnd">, now: Date) {
  const start = minutes(team.quietStart);
  const end = minutes(team.quietEnd);
  const at = local(now, team.timeZone);
  const quiet = start < end ? at >= start && at < end : start > end && (at >= start || at < end);
  if (!quiet) return null;
  const until = new Date(now.getTime() + ((end - at + day) % day) * 60_000);
  until.setUTCSeconds(0, 0);
  return new Date(until.getTime() + wrap(end - local(until, team.timeZone)) * 60_000);
}

export function reviewersOf(team: Team, category: string | null) {
  const own = team.categories.find((c) => c.name === category)?.reviewers ?? [];
  if (own.length) return own;
  return team.reviewers.length ? team.reviewers : team.members;
}

async function plan(db: Db, event: StreamEvent, now: Date) {
  if (event.kind === "team" || event.kind === "notify") return;
  const d = event.deposit;
  const key = (person: string) => `notify:${d.id}:${person}`;
  if (event.by) await cancel(db, key(event.by));
  const job = (person: string, reason: Reason, runAt: Date) =>
    later(db, {
      key: key(person),
      kind: "notify",
      runAt,
      data: { deposit: d.id, person, team: d.person === null ? d.team : null, reason } satisfies Planned,
    });
  if (d.person !== null) {
    if ((event.kind === "deposited" || event.kind === "returned") && event.by !== d.person) {
      await job(d.person, event.kind === "returned" ? "returned" : "landed", now);
    }
    return;
  }
  const landed = event.kind === "deposited" || event.kind === "moved";
  const raised =
    event.kind === "updated" &&
    d.priority !== null &&
    (event.before?.priority == null || d.priority < event.before.priority);
  if (!(landed || raised) || d.priority === null || d.team === null) return;
  const team = await readTeam(db, d.team);
  if (!team.notify.includes(d.priority)) return;
  const runAt = team.skipQuietHours.includes(d.priority) ? now : (quietUntil(team, now) ?? now);
  for (const person of reviewersOf(team, d.category)) {
    if (![d.depositor, d.author, event.by].includes(person)) await job(person, landed ? "landed" : "raised", runAt);
  }
}

async function deliver(db: Db, planned: Planned) {
  const row = (await db.query<Row>(`${select} where d.id = $1`, [planned.deposit])).rows[0];
  if (!row) return;
  const d = deposit(row);
  const waiting =
    planned.team === null
      ? d.person === planned.person
      : d.person === null &&
        d.team === planned.team &&
        d.priority !== null &&
        (await readTeam(db, planned.team)).notify.includes(d.priority);
  if (waiting)
    await record(db, { kind: "notify", team: null, person: planned.person, deposit: d, reason: planned.reason });
}

export async function notifications(db: Db, now = new Date()) {
  await follow(db, "notify", (event) => plan(db, event, now));
  await runDue(db, { notify: (data) => deliver(db, data as Planned) }, now);
}
