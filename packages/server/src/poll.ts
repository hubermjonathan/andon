import type { Db } from "./db.ts";
import type { GitHub } from "./github.ts";

type Waiting = { id: string; team: string; depositor: string; deposited_at: Date };

export async function poll(db: Db, github: GitHub) {
  const urls = (await db.query<{ url: string }>("select distinct url from deposits")).rows.map((row) => row.url);
  for (const [url, pull] of await github.pulls(urls)) {
    if (!pull) continue;
    if (pull.state !== "OPEN") {
      await db.query("delete from deposits where url = $1", [url]);
      continue;
    }
    const author = pull.author?.login.toLowerCase() ?? null;
    await db.query("update deposits set author = $2 where url = $1 and author is distinct from $2", [url, author]);
    const reviews = pull.reviews.nodes.flatMap((review) => {
      const login = review.author?.login.toLowerCase();
      return login && login !== author ? [{ login, at: Date.parse(review.submittedAt) }] : [];
    });
    if (!reviews.length) continue;
    const waiting = await db.query<Waiting>(
      "select id, team, depositor, deposited_at from deposits where url = $1 and person is null",
      [url],
    );
    for (const row of waiting.rows) {
      const members = await db.query<{ login: string }>("select login from memberships where team = $1", [row.team]);
      const reviewed = reviews.some(
        (review) => review.at > row.deposited_at.getTime() && members.rows.some((m) => m.login === review.login),
      );
      if (reviewed) await giveBack(db, url, row, author);
    }
  }
}

async function giveBack(db: Db, url: string, row: Waiting, author: string | null) {
  const known = author && (await db.query("select 1 from users where login = $1", [author])).rows[0];
  const person = known ? author : row.depositor;
  const taken = await db.query("select 1 from deposits where person = $1 and url = $2", [person, url]);
  if (taken.rows[0]) {
    await db.query("delete from deposits where id = $1", [row.id]);
  } else {
    await db.query("update deposits set person = $2, deposited_at = now() where id = $1", [row.id, person]);
  }
}
