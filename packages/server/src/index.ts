import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname } from "node:path";
import { serve as listen } from "@hono/node-server";
import { createApp, createSession } from "./app.ts";
import { openDb } from "./db.ts";

type ServeOptions = {
  port: number;
  host: string;
  dataDir?: string;
  devLogin?: string;
  tokenFile: string;
};

export async function serve(options: ServeOptions) {
  const db = await openDb(options.dataDir);
  if (options.devLogin) {
    const token = await createSession(db, options.devLogin);
    await mkdir(dirname(options.tokenFile), { recursive: true, mode: 0o700 });
    await writeFile(options.tokenFile, `${token}\n`, { mode: 0o600 });
  }
  const server = listen({ fetch: createApp(db).fetch, port: options.port, hostname: options.host }) as Server;
  if (!server.listening) await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://${options.host}:${port}` };
}
