import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Output, StreamEvent } from "@prq/contract";
import { z } from "zod";
import { Failure } from "./app.ts";
import { type Db, migrate } from "./db.ts";
import { record } from "./events.ts";
import { readTeam, teamInbox } from "./handlers.ts";
import { type Consumer, cancel, later } from "./scheduler.ts";
import { type Vault, vault } from "./vault.ts";

type Schema = z.ZodObject;

export type Context<T extends Schema = Schema, P extends Schema = Schema> = {
  db: Db;
  team(name: string): Promise<Output<"team">>;
  inbox(team: string): Promise<Output<"inbox">>;
  teamSettings(team: string): Promise<z.output<T>>;
  personSettings(login: string): Promise<z.output<P>>;
  later(key: string, kind: string, runAt: Date, data: object): Promise<void>;
  cancel(key: string): Promise<void>;
};

export type Plugin<T extends Schema = Schema, P extends Schema = Schema> = {
  name: string;
  title: string;
  team?: T;
  person?: P;
  migrations?: URL;
  events?: (event: StreamEvent, context: Context<T, P>, now: Date) => Promise<void>;
  jobs?: Record<string, (data: object, context: Context<T, P>, now: Date) => Promise<void>>;
};

export const definePlugin = <T extends Schema = Schema, P extends Schema = Schema>(plugin: Plugin<T, P>) =>
  plugin as unknown as Plugin;

function find(spec: string) {
  if (existsSync(resolve(spec))) return resolve(spec);
  try {
    return createRequire(join(process.cwd(), "prq.js")).resolve(spec);
  } catch {
    throw new Error(`Can't find the plugin ${spec}. Name a package installed where prq runs, or the path to its file.`);
  }
}

export async function loadPlugin(spec: string) {
  const path = find(spec);
  const loaded = ((await import(pathToFileURL(path).href)) as { default?: Plugin }).default;
  if (!loaded?.name) throw new Error(`${spec} doesn't export a prq plugin as its default`);
  return loaded;
}

const cursor = (plugin: Plugin) => `plugin:${plugin.name}`;

export type Plugins = { list: Plugin[]; vault?: Vault };

export async function startPlugins(db: Db, plugins: Plugin[], key?: Buffer): Promise<Plugins> {
  const names = new Set<string>();
  for (const plugin of plugins) {
    if (!/^[a-z0-9][a-z0-9-]{0,38}$/.test(plugin.name) || names.has(plugin.name)) {
      throw new Error(`Each plugin needs its own name of lowercase letters, digits, and dashes, not ${plugin.name}`);
    }
    names.add(plugin.name);
    for (const schema of [plugin.team, plugin.person]) {
      if (schema && !schema.safeParse({}).success) {
        throw new Error(`Each of the ${plugin.name} plugin's settings needs a default, or to be optional`);
      }
    }
    if (!key && [plugin.team, plugin.person].some((schema) => schema && secretsOf(schema).length)) {
      throw new Error(`prq needs a secret key to keep the ${plugin.name} plugin's secrets`);
    }
    if (plugin.migrations) await migrate(db, plugin.migrations, `${plugin.name}/`);
    await db.query(
      "insert into cursors (name, position) select $1, coalesce(max(id), 0) from events on conflict do nothing",
      [cursor(plugin)],
    );
  }
  return { list: plugins, vault: key && vault(key) };
}

const scopes = {
  team: { table: "team_settings", column: "team", label: "team" },
  person: { table: "person_settings", column: "login", label: "personal" },
} as const;
type Scope = keyof typeof scopes;

function sealer({ vault }: Plugins) {
  if (!vault) throw new Error("prq has no secret key to keep secrets with");
  return vault;
}

function secretsIn(plugins: Plugins, scope: Scope, plugin: string) {
  const schema = plugins.list.find((p) => p.name === plugin)?.[scope];
  return schema ? secretsOf(schema) : [];
}

async function stored(db: Db, plugins: Plugins, scope: Scope, owner: string, plugin: string) {
  const { table, column } = scopes[scope];
  const rows = await db.query<{ data: Record<string, unknown> }>(
    `select data from ${table} where ${column} = $1 and plugin = $2`,
    [owner, plugin],
  );
  const secret = secretsIn(plugins, scope, plugin);
  const opened = Object.entries(rows.rows[0]?.data ?? {}).map(([key, value]) => {
    if (!secret.includes(key)) return [key, value];
    const plain = sealer(plugins).open(value);
    if (plain === undefined) console.error(`prq: can't read the ${plugin} plugin's ${key} for ${owner}. Set it again.`);
    return [key, plain];
  });
  return Object.fromEntries(opened.filter(([, value]) => value !== undefined));
}

async function store(
  db: Db,
  plugins: Plugins,
  scope: Scope,
  owner: string,
  plugin: string,
  data: Record<string, unknown>,
) {
  const secret = secretsIn(plugins, scope, plugin);
  const sealed = Object.entries(data).map(([key, value]) =>
    secret.includes(key) ? [key, sealer(plugins).seal(value)] : [key, value],
  );
  const { table, column } = scopes[scope];
  await db.query(
    `insert into ${table} (${column}, plugin, data) values ($1, $2, $3::jsonb)
     on conflict (${column}, plugin) do update set data = $3::jsonb`,
    [owner, plugin, JSON.stringify(Object.fromEntries(sealed))],
  );
}

const schemaJson = (schema: Schema | undefined) =>
  schema ? (z.toJSONSchema(schema, { io: "input" }) as Record<string, unknown>) : null;

const secretsOf = (schema: Schema) =>
  Object.entries((schemaJson(schema)?.properties ?? {}) as Record<string, { secret?: unknown }>)
    .filter(([, field]) => field.secret === true)
    .map(([key]) => key);

export function pluginHandlers(db: Db, plugins: Plugins, member: (team: string, caller: string) => Promise<unknown>) {
  function schemaOf(name: string, scope: Scope) {
    const plugin = plugins.list.find((p) => p.name === name);
    if (!plugin) throw new Failure(404, `There's no plugin named ${name}`);
    const schema = plugin[scope];
    if (!schema) throw new Failure(404, `${plugin.title} has no ${scopes[scope].label} settings`);
    return schema;
  }

  async function read(scope: Scope, owner: string, plugin: string) {
    const schema = schemaOf(plugin, scope);
    const values = schema.parse(await stored(db, plugins, scope, owner, plugin)) as Record<string, unknown>;
    const secret = secretsOf(schema);
    return {
      plugin,
      values: Object.fromEntries(Object.entries(values).filter(([key]) => !secret.includes(key))),
      secrets: secret.filter((key) => values[key] !== undefined),
    };
  }

  async function change(scope: Scope, owner: string, plugin: string, settings: Record<string, unknown>, by: string) {
    const schema = schemaOf(plugin, scope);
    const stranger = Object.keys(settings).find((key) => !(key in schema.shape));
    if (stranger) throw new Failure(400, `${plugin} has no setting named ${stranger}`);
    const merged = { ...(await stored(db, plugins, scope, owner, plugin)), ...settings };
    const next = Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== null));
    const parsed = schema.safeParse(next);
    if (!parsed.success) throw new Failure(400, z.prettifyError(parsed.error));
    await store(db, plugins, scope, owner, plugin, next);
    const shown = await read(scope, owner, plugin);
    const inbox = scope === "team" ? { team: owner, person: null } : { team: null, person: owner };
    await record(db, { kind: "settings", ...inbox, by, ...shown });
    return shown;
  }

  return {
    async plugins() {
      return plugins.list.map((p) => ({
        name: p.name,
        title: p.title,
        team: schemaJson(p.team),
        person: schemaJson(p.person),
      }));
    },
    async teamSettings({ team, plugin }: { team: string; plugin: string }, caller: string) {
      await member(team, caller);
      return read("team", team, plugin);
    },
    async updateTeamSettings(
      { team, plugin, settings }: { team: string; plugin: string; settings: Record<string, unknown> },
      caller: string,
    ) {
      await member(team, caller);
      return change("team", team, plugin, settings, caller);
    },
    async mySettings({ plugin }: { plugin: string }, caller: string) {
      return read("person", caller, plugin);
    },
    async updateMySettings(
      { plugin, settings }: { plugin: string; settings: Record<string, unknown> },
      caller: string,
    ) {
      return change("person", caller, plugin, settings, caller);
    },
  };
}

export const consumers = (db: Db, plugins: Plugins) => plugins.list.map((plugin) => consumer(db, plugins, plugin));

function consumer(db: Db, plugins: Plugins, plugin: Plugin): Consumer {
  const prefix = `${plugin.name}:`;
  const settings = (scope: Scope, owner: string) =>
    stored(db, plugins, scope, owner, plugin.name).then((data) => (plugin[scope] ?? z.object({})).parse(data));
  const context: Context = {
    db,
    team: (name) => readTeam(db, name),
    inbox: (team) => teamInbox(db, team),
    teamSettings: (team) => settings("team", team),
    personSettings: (login) => settings("person", login),
    later: (key, kind, runAt, data) => later(db, { key: prefix + key, kind: prefix + kind, runAt, data }),
    cancel: (key) => cancel(db, prefix + key),
  };
  const { events, jobs = {} } = plugin;
  return {
    cursor: cursor(plugin),
    events: events && ((event, now) => events(event, context, now)),
    jobs: Object.fromEntries(
      Object.entries(jobs).map(([kind, job]) => [prefix + kind, (data: object, now: Date) => job(data, context, now)]),
    ),
  };
}
