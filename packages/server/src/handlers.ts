import type { Output } from "@prq/contract";
import { Failure, type Handlers } from "./app.ts";
import type { Db } from "./db.ts";
import { record } from "./events.ts";
import type { GitHub } from "./github.ts";
import { type Plugins, pluginHandlers } from "./plugins.ts";

export type Row = {
  id: string;
  url: string;
  repo: string;
  number: number;
  person: string | null;
  team: string | null;
  depositor: string;
  title: string | null;
  author: string | null;
  from_team: boolean | null;
  note: string | null;
  priority: number | null;
  category: string | null;
  deposited_at: Date;
};

export const deposit = (row: Row): Output<"deposit"> => ({
  id: Number(row.id),
  url: row.url,
  repo: row.repo,
  number: row.number,
  person: row.person,
  team: row.team,
  depositor: row.depositor,
  title: row.title,
  author: row.author,
  fromTeam: row.from_team,
  note: row.note,
  priority: row.priority,
  category: row.category,
  depositedAt: row.deposited_at.toISOString(),
});

export const select = `select d.*, case when d.team is null then null else exists (
  select 1 from memberships m where m.team = d.team and m.login = d.author) end as from_team from deposits d`;
const order = "order by priority asc nulls last, deposited_at asc, id asc";

export async function teamInbox(db: Db, team: string) {
  return (await db.query<Row>(`${select} where person is null and team = $1 ${order}`, [team])).rows.map(deposit);
}

type TeamRow = {
  reviewers: string[];
  time_zone: string;
  quiet_start: string;
  quiet_end: string;
  notify: number[];
  skip_quiet_hours: number[];
};

const unique = <T extends string | number>(list: T[]) => [...new Set(list)].sort();

const duplicate = (error: unknown) => (error as { code?: string }).code === "23505";

export const inboxOf = (row: { person: string | null; team: string | null }) =>
  row.person === null ? { team: row.team, person: null } : { team: null, person: row.person };

export async function readTeam(db: Db, name: string): Promise<Output<"team">> {
  const row = (await db.query<TeamRow>("select * from teams where name = $1", [name])).rows[0];
  if (!row) throw new Failure(404, `There's no team named ${name}`);
  const members = await db.query<{ login: string }>("select login from memberships where team = $1 order by login", [
    name,
  ]);
  const categories = await db.query<{ name: string; reviewers: string[] }>(
    "select name, reviewers from categories where team = $1 order by name",
    [name],
  );
  return {
    name,
    members: members.rows.map((r) => r.login),
    categories: categories.rows,
    reviewers: row.reviewers,
    timeZone: row.time_zone,
    quietStart: row.quiet_start,
    quietEnd: row.quiet_end,
    notify: row.notify,
    skipQuietHours: row.skip_quiet_hours,
  };
}

export function handlers(db: Db, github: GitHub, plugins: Plugins = { list: [] }): Handlers {
  async function read(id: number | string) {
    return deposit((await db.query<Row>(`${select} where d.id = $1`, [id])).rows[0] as Row);
  }

  const team = (name: string) => readTeam(db, name);

  async function changed(name: string) {
    const info = await team(name);
    await record(db, { kind: "team", team: name, person: null, info });
    return info;
  }

  async function member(name: string, caller: string) {
    const found = await team(name);
    if (!found.members.includes(caller)) throw new Failure(403, `You're not a member of ${name}`);
    return found;
  }

  function reviewers(found: Output<"team">, list: string[]) {
    const stranger = list.find((login) => !found.members.includes(login));
    if (stranger) throw new Failure(400, `${stranger} isn't a member of ${found.name}`);
    return unique(list);
  }

  async function category(teamName: string | null, name: string | undefined) {
    if (name === undefined) return;
    if (!teamName) throw new Failure(400, "A category belongs to a team, so name the team too");
    if (!(await team(teamName)).categories.some((c) => c.name === name)) {
      throw new Failure(400, `${teamName} has no category named ${name}`);
    }
  }

  async function owned(id: number, caller: string) {
    const row = (await db.query<Row>(`${select} where d.id = $1`, [id])).rows[0];
    if (!row) throw new Failure(404, `There's no deposit ${id}`);
    if (row.person !== null ? row.person !== caller : !(await team(row.team as string)).members.includes(caller)) {
      throw new Failure(404, `There's no deposit ${id}`);
    }
    return row;
  }

  return {
    ...pluginHandlers(db, plugins, member),

    async me(_, caller) {
      const teams = await db.query<{ team: string }>("select team from memberships where login = $1 order by team", [
        caller,
      ]);
      return { login: caller, teams: teams.rows.map((r) => r.team) };
    },

    async createTeam({ name, timeZone }, caller) {
      try {
        await db.transaction(async (tx) => {
          await tx.query("insert into teams (name, time_zone) values ($1, $2)", [name, timeZone ?? "UTC"]);
          await tx.query("insert into memberships (team, login) values ($1, $2)", [name, caller]);
        });
      } catch (error) {
        if (duplicate(error)) throw new Failure(409, `A team named ${name} already exists`);
        throw error;
      }
      return changed(name);
    },

    async team({ team: name }, caller) {
      return member(name, caller);
    },

    async addMember({ team: name, login }, caller) {
      await member(name, caller);
      await db.query("insert into users (login) values ($1) on conflict do nothing", [login]);
      await db.query("insert into memberships (team, login) values ($1, $2) on conflict do nothing", [name, login]);
      return changed(name);
    },

    async addCategory({ team: name, name: categoryName }, caller) {
      await member(name, caller);
      try {
        await db.query("insert into categories (team, name) values ($1, $2)", [name, categoryName]);
      } catch (error) {
        if (duplicate(error)) throw new Failure(409, `${name} already has a category named ${categoryName}`);
        throw error;
      }
      return changed(name);
    },

    async updateTeam({ team: name, ...change }, caller) {
      const found = await member(name, caller);
      const next = { ...found, ...change };
      const notify = unique(next.notify);
      const skip = unique(next.skipQuietHours);
      const loud = skip.find((priority) => !notify.includes(priority));
      if (loud !== undefined) throw new Failure(400, `P${loud} doesn't notify, so it can't skip quiet hours`);
      await db.query(
        `update teams set reviewers = $2, time_zone = $3, quiet_start = $4, quiet_end = $5, notify = $6,
         skip_quiet_hours = $7 where name = $1`,
        [name, reviewers(found, next.reviewers), next.timeZone, next.quietStart, next.quietEnd, notify, skip],
      );
      return changed(name);
    },

    async updateCategory({ team: name, category: categoryName, reviewers: list }, caller) {
      const found = await member(name, caller);
      if (!found.categories.some((c) => c.name === categoryName)) {
        throw new Failure(404, `${name} has no category named ${categoryName}`);
      }
      await db.query("update categories set reviewers = $3 where team = $1 and name = $2", [
        name,
        categoryName,
        reviewers(found, list),
      ]);
      return changed(name);
    },

    async deposit(input, caller) {
      if (input.team && input.for) throw new Failure(400, "Give team or for, not both");
      const target = input.team ?? input.for ?? null;
      if (target) await member(target, caller);
      await category(target, input.category);
      const [, repo, number] = input.url.match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)$/) ?? [];
      const pull = (await github.pulls([input.url])).get(input.url);
      if (!pull) {
        throw new Failure(400, `prq can't see ${input.url}. Check the URL, or install prq's GitHub App on its owner.`);
      }
      if (pull.state !== "OPEN") throw new Failure(400, `That PR is already ${pull.state.toLowerCase()}`);
      try {
        const row = await db.query<{ id: string }>(
          `insert into deposits (url, repo, number, person, team, depositor, title, author, note, priority, category)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id`,
          [
            input.url,
            repo,
            Number(number),
            input.team ? null : caller,
            target,
            caller,
            pull.title,
            pull.author?.login.toLowerCase() ?? null,
            input.note ?? null,
            input.priority ?? null,
            input.category ?? null,
          ],
        );
        const created = await read((row.rows[0] as { id: string }).id);
        await record(db, { kind: "deposited", ...inboxOf(created), by: caller, deposit: created });
        return created;
      } catch (error) {
        if (duplicate(error)) throw new Failure(409, "That PR is already in that inbox");
        throw error;
      }
    },

    async inbox({ team: name }, caller) {
      if (name) {
        await member(name, caller);
        return teamInbox(db, name);
      }
      const rows = await db.query<Row>(`${select} where person = $1 ${order}`, [caller]);
      return rows.rows.map(deposit);
    },

    async update(input, caller) {
      const row = await owned(input.id, caller);
      await category(row.team, input.category);
      await db.query(
        `update deposits set note = coalesce($2, note), priority = coalesce($3, priority), category = coalesce($4, category)
         where id = $1`,
        [input.id, input.note ?? null, input.priority ?? null, input.category ?? null],
      );
      const updated = await read(input.id);
      await record(db, { kind: "updated", ...inboxOf(row), by: caller, deposit: updated, before: deposit(row) });
      return updated;
    },

    async move(input, caller) {
      const row = await owned(input.id, caller);
      if (row.person === null) throw new Failure(400, `Deposit ${input.id} is already in ${row.team}'s inbox`);
      const target = input.team ?? row.team;
      if (!target) throw new Failure(400, "Name the team to move it to");
      await member(target, caller);
      await category(target, row.category ?? undefined);
      try {
        await db.query("update deposits set person = null, team = $2, deposited_at = now() where id = $1", [
          input.id,
          target,
        ]);
        const moved = await read(input.id);
        await record(db, { kind: "moved", team: target, person: caller, by: caller, deposit: moved });
        return moved;
      } catch (error) {
        if (duplicate(error)) throw new Failure(409, `That PR is already in ${target}'s inbox`);
        throw error;
      }
    },
  };
}
