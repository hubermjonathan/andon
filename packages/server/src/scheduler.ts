import type { StreamEvent } from "@prq/contract";
import type { Db } from "./db.ts";
import { after } from "./events.ts";

export async function follow(db: Db, name: string, handle: (event: StreamEvent) => Promise<void>) {
  const cursor = (await db.query<{ position: string }>("select position from cursors where name = $1", [name])).rows[0];
  for (const event of await after(db, Number(cursor?.position ?? 0))) {
    await handle(event);
    await db.query(
      "insert into cursors (name, position) values ($1, $2) on conflict (name) do update set position = $2",
      [name, event.id],
    );
  }
}

export type Job = { key: string; kind: string; runAt: Date; data: object };

export async function later(db: Db, job: Job) {
  await db.query(
    `insert into jobs (key, kind, run_at, data) values ($1, $2, $3, $4::jsonb)
     on conflict (key) do update set kind = $2, run_at = $3, data = $4::jsonb`,
    [job.key, job.kind, job.runAt, JSON.stringify(job.data)],
  );
}

export async function cancel(db: Db, key: string) {
  await db.query("delete from jobs where key = $1", [key]);
}

export type Consumer = {
  cursor: string;
  events?: (event: StreamEvent, now: Date) => Promise<void>;
  jobs?: Record<string, (data: object, now: Date) => Promise<void>>;
};

const failed = (what: string) => (error: unknown) => console.error(`prq: ${what} failed:`, error);

export async function run(db: Db, consumers: Consumer[], now: Date) {
  for (const { cursor, events } of consumers) {
    if (events) await follow(db, cursor, (event) => events(event, now)).catch(failed(`reading events for ${cursor}`));
  }
  const jobs: Record<string, (data: object, now: Date) => Promise<void>> = Object.assign(
    {},
    ...consumers.map((consumer) => consumer.jobs ?? {}),
  );
  const due = await db.query<{ key: string; kind: string; data: object }>(
    `with due as (delete from jobs where run_at <= $1 and kind = any($2) returning key, kind, data, run_at)
     select * from due order by run_at`,
    [now, Object.keys(jobs)],
  );
  for (const job of due.rows) await jobs[job.kind]?.(job.data, now).catch(failed(`the job ${job.key}`));
}

export function serial(work: () => Promise<void>) {
  let running = false;
  let again = false;
  return async function run() {
    if (running) {
      again = true;
      return;
    }
    running = true;
    do {
      again = false;
      await work().catch((error: unknown) => console.error("prq: scheduled work failed:", error));
    } while (again);
    running = false;
  };
}
