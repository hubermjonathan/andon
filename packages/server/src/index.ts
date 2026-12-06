import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { serve as listen } from "@hono/node-server";
import { createApp } from "./app.ts";
import { openDb } from "./db.ts";
import type { GitHub } from "./github.ts";
import { poll } from "./poll.ts";

export { connect, github, loadApp } from "./github.ts";

type ServeOptions = {
  port: number;
  host: string;
  dataDir?: string;
  github: GitHub;
};

const every = 2 * 60 * 1000;

export async function serve(options: ServeOptions) {
  const db = await openDb(options.dataDir);
  const server = listen({
    fetch: createApp(db, options.github).fetch,
    port: options.port,
    hostname: options.host,
  }) as Server;
  if (!server.listening) await once(server, "listening");
  let timer: NodeJS.Timeout | undefined;
  const loop = async () => {
    await poll(db, options.github).catch((error: unknown) => console.error("prq: polling GitHub failed:", error));
    if (server.listening) timer = setTimeout(loop, every);
  };
  server.on("close", () => clearTimeout(timer));
  void loop();
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://${options.host}:${port}` };
}
