import type { StreamEvent } from "@prq/contract";
import type { Db } from "./db.ts";

type Recorded<E = StreamEvent> = E extends unknown ? Omit<E, "id" | "at"> : never;
type Row = { id: string; at: Date; kind: string; team: string | null; person: string | null; data: object };

const wakers = new WeakMap<Db, EventTarget>();

export function waker(db: Db) {
  const found = wakers.get(db) ?? new EventTarget();
  wakers.set(db, found);
  return found;
}

export async function record(db: Db, event: Recorded) {
  const { kind, team, person, ...data } = event;
  await db.query("insert into events (kind, team, person, data) values ($1, $2, $3, $4::jsonb)", [
    kind,
    team,
    person,
    JSON.stringify(data),
  ]);
  waker(db).dispatchEvent(new Event("recorded"));
}

export async function latest(db: Db) {
  return Number((await db.query<{ id: string }>("select coalesce(max(id), 0) as id from events")).rows[0]?.id);
}

export async function visible(db: Db, caller: string, after: number, upTo: number) {
  const rows = await db.query<Row>(
    `select * from events where id > $1 and id <= $2
     and (person = $3 or team in (select team from memberships where login = $3)) order by id`,
    [after, upTo, caller],
  );
  return rows.rows.map(read);
}

export const read = (row: Row) =>
  ({
    id: Number(row.id),
    at: row.at.toISOString(),
    kind: row.kind,
    team: row.team,
    person: row.person,
    ...row.data,
  }) as StreamEvent;

export async function after(db: Db, id: number) {
  return (await db.query<Row>("select * from events where id > $1 order by id", [id])).rows.map(read);
}
