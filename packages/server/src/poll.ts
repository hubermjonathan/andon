import type { Db } from "./db.ts";
import { record } from "./events.ts";
import type { GitHub } from "./github.ts";
import { deposit, inboxOf, type Row, select } from "./handlers.ts";

type Review = "approved" | "changes_requested" | "commented";

export async function poll(db: Db, github: GitHub) {
  const urls = (await db.query<{ url: string }>("select distinct url from deposits")).rows.map((row) => row.url);
  for (const [url, pull] of await github.pulls(urls)) {
    if (!pull) continue;
    const rows = async () => (await db.query<Row>(`${select} where d.url = $1`, [url])).rows;
    if (pull.state !== "OPEN") {
      const leaving = await rows();
      await db.query("delete from deposits where url = $1", [url]);
      const reason = pull.state === "MERGED" ? "merged" : "closed";
      for (const row of leaving)
        await record(db, { kind: "left", ...inboxOf(row), by: null, deposit: deposit(row), reason });
      continue;
    }
    const author = pull.author?.login.toLowerCase() ?? null;
    await db.query(
      "update deposits set author = $2, title = $3 where url = $1 and (author, title) is distinct from ($2, $3)",
      [url, author, pull.title],
    );
    const reviews = pull.reviews.nodes.flatMap((review) => {
      const login = review.author?.login.toLowerCase();
      const state = review.state.toLowerCase() as Review;
      return login && login !== author ? [{ login, state, at: Date.parse(review.submittedAt) }] : [];
    });
    if (!reviews.length) continue;
    for (const row of (await rows()).filter((row) => row.person === null)) {
      const members = await db.query<{ login: string }>("select login from memberships where team = $1", [row.team]);
      const review = reviews.findLast(
        (review) => review.at > row.deposited_at.getTime() && members.rows.some((m) => m.login === review.login),
      );
      if (review) await giveBack(db, row, author, review.state);
    }
  }
}

async function giveBack(db: Db, row: Row, author: string | null, review: Review) {
  const known = author && (await db.query("select 1 from users where login = $1", [author])).rows[0];
  const person = known ? author : row.depositor;
  const taken = await db.query("select 1 from deposits where person = $1 and url = $2", [person, row.url]);
  if (taken.rows[0]) {
    await db.query("delete from deposits where id = $1", [row.id]);
    await record(db, { kind: "left", ...inboxOf(row), by: null, deposit: deposit(row), reason: "reviewed", review });
    return;
  }
  await db.query("update deposits set person = $2, deposited_at = now() where id = $1", [row.id, person]);
  const returned = (await db.query<Row>(`${select} where d.id = $1`, [row.id])).rows[0] as Row;
  await record(db, { kind: "returned", team: row.team, person, by: null, deposit: deposit(returned), review });
}
