import type { Output } from "@prq/contract";
import { Failure, type Handlers } from "./app.ts";
import type { Db } from "./db.ts";
import { record } from "./events.ts";
import type { GitHub } from "./github.ts";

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

const duplicate = (error: unknown) => (error as { code?: string }).code === "23505";

export const inboxOf = (row: { person: string | null; team: string | null }) =>
  row.person === null ? { team: row.team, person: null } : { team: null, person: row.person };

export function handlers(db: Db, github: GitHub): Handlers {
  async function read(id: number | string) {
    return deposit((await db.query<Row>(`${select} where d.id = $1`, [id])).rows[0] as Row);
  }

  async function team(name: string): Promise<Output<"team">> {
    const found = await db.query("select 1 from teams where name = $1", [name]);
    if (!found.rows[0]) throw new Failure(404, `There's no team named ${name}`);
    const members = await db.query<{ login: string }>("select login from memberships where team = $1 order by login", [
      name,
    ]);
    const categories = await db.query<{ name: string }>("select name from categories where team = $1 order by name", [
      name,
    ]);
    return { name, members: members.rows.map((r) => r.login), categories: categories.rows.map((r) => r.name) };
  }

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

  async function category(teamName: string | null, name: string | undefined) {
    if (name === undefined) return;
    if (!teamName) throw new Failure(400, "A category belongs to a team, so name the team too");
    if (!(await team(teamName)).categories.includes(name)) {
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
    async me(_, caller) {
      const teams = await db.query<{ team: string }>("select team from memberships where login = $1 order by team", [
        caller,
      ]);
      return { login: caller, teams: teams.rows.map((r) => r.team) };
    },

    async createTeam({ name }, caller) {
      try {
        await db.transaction(async (tx) => {
          await tx.query("insert into teams (name) values ($1)", [name]);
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
        await record(db, { kind: "deposited", ...inboxOf(created), deposit: created });
        return created;
      } catch (error) {
        if (duplicate(error)) throw new Failure(409, "That PR is already in that inbox");
        throw error;
      }
    },

    async inbox({ team: name }, caller) {
      if (name) {
        await member(name, caller);
        const rows = await db.query<Row>(`${select} where person is null and team = $1 ${order}`, [name]);
        return rows.rows.map(deposit);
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
      await record(db, { kind: "updated", ...inboxOf(row), deposit: updated, before: deposit(row) });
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
        await record(db, { kind: "moved", team: target, person: caller, deposit: moved });
        return moved;
      } catch (error) {
        if (duplicate(error)) throw new Failure(409, `That PR is already in ${target}'s inbox`);
        throw error;
      }
    },
  };
}
