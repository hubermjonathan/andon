import { createHash, randomBytes } from "node:crypto";
import { type Name, type Operation, type Output, operations, type Parsed } from "@prq/contract";
import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "./db.ts";
import { handlers } from "./handlers.ts";

export class Failure extends Error {
  readonly status: 400 | 403 | 404 | 409;

  constructor(status: 400 | 403 | 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

export type Handlers = { [N in Name]: (input: Parsed<N>, caller: string) => Promise<Output<N>> };

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createSession(db: Db, login: string) {
  const token = randomBytes(32).toString("base64url");
  await db.query("insert into users (login) values ($1) on conflict do nothing", [login]);
  await db.query("insert into sessions (token_hash, login) values ($1, $2)", [hash(token), login]);
  return token;
}

export function createApp(db: Db) {
  const app = new Hono<{ Variables: { caller: string } }>();
  app.get("/healthz", (c) => c.json({ ok: true }));
  app.use("/api/*", async (c, next) => {
    const token = c.req.header("authorization")?.match(/^Bearer (\S+)$/)?.[1];
    const rows = token
      ? (await db.query<{ login: string }>("select login from sessions where token_hash = $1", [hash(token)])).rows
      : [];
    if (!rows[0]) return c.json({ error: "Sign in first" }, 401);
    c.set("caller", rows[0].login);
    await next();
  });
  const handle = handlers(db) as Record<string, (input: unknown, caller: string) => Promise<unknown>>;
  for (const [name, operation] of Object.entries(operations) as [Name, Operation][]) {
    app.on(operation.method, operation.path, async (c) => {
      const body = operation.method === "GET" ? c.req.query() : await c.req.json().catch(() => ({}));
      const input = operation.input.safeParse({ ...body, ...c.req.param() });
      if (!input.success) return c.json({ error: z.prettifyError(input.error) }, 400);
      try {
        return c.json(operation.output.parse(await handle[name]?.(input.data, c.get("caller"))));
      } catch (error) {
        if (error instanceof Failure) return c.json({ error: error.message }, error.status);
        throw error;
      }
    });
  }
  app.notFound((c) => c.json({ error: "Not found" }, 404));
  return app;
}
