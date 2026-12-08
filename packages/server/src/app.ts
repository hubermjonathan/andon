import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { eventStream, type Name, type Operation, type Output, operations, type Parsed } from "@prq/contract";
import { type Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import type { Db } from "./db.ts";
import { latest, visible, waker } from "./events.ts";
import type { GitHub } from "./github.ts";
import { handlers } from "./handlers.ts";
import type { Plugin } from "./plugins.ts";

type Status = 400 | 403 | 404 | 409 | 502;

export class Failure extends Error {
  readonly status: Status;

  constructor(status: Status, message: string) {
    super(message);
    this.status = status;
  }
}

export type Handlers = { [N in Name]: (input: Parsed<N>, caller: string) => Promise<Output<N>> };

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

const random = () => randomBytes(32).toString("base64url");

export async function createSession(db: Db, login: string) {
  const token = random();
  await db.query("insert into users (login) values ($1) on conflict do nothing", [login]);
  await db.query("insert into sessions (token_hash, login) values ($1, $2)", [hash(token), login]);
  return token;
}

const cookie = (c: Context) => ({
  httpOnly: true,
  sameSite: "Lax" as const,
  secure: new URL(c.req.url).protocol === "https:" || c.req.header("x-forwarded-proto") === "https",
});

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

export function createApp(db: Db, github: GitHub, web?: string, plugins: Plugin[] = []) {
  const app = new Hono<{ Variables: { caller: string } }>();
  app.onError((error, c) => {
    if (error instanceof Failure) return c.json({ error: error.message }, error.status);
    console.error(error);
    return c.json({ error: "Something went wrong in the prq server" }, 500);
  });
  app.get("/healthz", (c) => c.json({ ok: true }));

  const signIn = async (userToken: string) => {
    const login = await github.login(userToken);
    return { login, token: await createSession(db, login) };
  };
  app.post("/auth/device", async (c) => c.json(await github.deviceCode()));
  app.post("/auth/device/token", async (c) => {
    const body = z.object({ device_code: z.string() }).safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) throw new Failure(400, "Send the device_code from /auth/device");
    const reply = await github.deviceToken(body.data.device_code);
    if (reply.access_token) return c.json(await signIn(reply.access_token));
    if (reply.error === "authorization_pending" || reply.error === "slow_down") {
      return c.json({ pending: true, interval: reply.interval }, 202);
    }
    throw new Failure(400, reply.error_description ?? reply.error ?? "GitHub refused the sign-in");
  });
  app.get("/auth/github", (c) => {
    const state = random();
    setCookie(c, "prq_state", state, { ...cookie(c), path: "/auth", maxAge: 600 });
    return c.redirect(github.authorizeUrl(state));
  });
  app.get("/auth/github/callback", async (c) => {
    const { code, state } = c.req.query();
    if (!code || !state || state !== getCookie(c, "prq_state"))
      throw new Failure(400, "That sign-in expired. Try again.");
    const reply = await github.webToken(code);
    if (!reply.access_token) throw new Failure(400, reply.error_description ?? "GitHub refused the sign-in");
    const { token } = await signIn(reply.access_token);
    setCookie(c, "prq_session", token, { ...cookie(c), path: "/", maxAge: 60 * 60 * 24 * 365 });
    return c.redirect("/");
  });
  app.post("/auth/sign-out", async (c) => {
    const token = getCookie(c, "prq_session");
    if (token) await db.query("delete from sessions where token_hash = $1", [hash(token)]);
    deleteCookie(c, "prq_session", { path: "/" });
    return c.body(null, 204);
  });

  app.use("/api/*", async (c, next) => {
    const token = c.req.header("authorization")?.match(/^Bearer (\S+)$/)?.[1] ?? getCookie(c, "prq_session");
    const rows = token
      ? (await db.query<{ login: string }>("select login from sessions where token_hash = $1", [hash(token)])).rows
      : [];
    if (!rows[0]) return c.json({ error: "Sign in first" }, 401);
    c.set("caller", rows[0].login);
    await next();
  });
  app.get(eventStream, async (c) => {
    const caller = c.get("caller");
    const resume = c.req.header("last-event-id") ?? "";
    let last = /^\d+$/.test(resume) ? Number(resume) : await latest(db);
    return streamSSE(c, async (stream) => {
      let sending = Promise.resolve();
      const send = () => {
        sending = sending
          .then(async () => {
            const upTo = await latest(db);
            for (const event of await visible(db, caller, last, upTo)) {
              await stream.writeSSE({ id: String(event.id), event: event.kind, data: JSON.stringify(event) });
            }
            last = upTo;
          })
          .catch((error: unknown) => console.error("prq: sending events failed:", error));
      };
      const heartbeat = setInterval(() => void stream.write(": heartbeat\n\n"), 30_000);
      waker(db).addEventListener("recorded", send);
      send();
      await new Promise<void>((resolve) => stream.onAbort(resolve));
      clearInterval(heartbeat);
      waker(db).removeEventListener("recorded", send);
    });
  });
  const handle = handlers(db, github, plugins) as Record<string, (input: unknown, caller: string) => Promise<unknown>>;
  for (const [name, operation] of Object.entries(operations) as [Name, Operation][]) {
    app.on(operation.method, operation.path, async (c) => {
      const body = operation.method === "GET" ? c.req.query() : await c.req.json().catch(() => ({}));
      const input = operation.input.safeParse({ ...body, ...c.req.param() });
      if (!input.success) return c.json({ error: z.prettifyError(input.error) }, 400);
      return c.json(operation.output.parse(await handle[name]?.(input.data, c.get("caller"))));
    });
  }
  app.get("*", async (c, next) => {
    const path = normalize(c.req.path);
    if (!web || /^\/(api|auth)(\/|$)/.test(path)) return next();
    if (extname(path)) {
      const asset = await readFile(join(web, path)).catch(() => null);
      if (!asset) return next();
      return c.body(asset, 200, { "content-type": types[extname(path)] ?? "application/octet-stream" });
    }
    const page = await readFile(join(web, "index.html")).catch(() => null);
    if (!page) return c.text("The web UI isn't built yet. Run pnpm build.", 503);
    return c.body(page, 200, { "content-type": types[".html"] as string, "cache-control": "no-cache" });
  });
  app.notFound((c) => c.json({ error: "Not found" }, 404));
  return app;
}
