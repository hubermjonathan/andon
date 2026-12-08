import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { serve as listen } from "@hono/node-server";
import { createApp } from "./app.ts";
import { openDb } from "./db.ts";
import { waker } from "./events.ts";
import type { GitHub } from "./github.ts";
import { notifier } from "./notify.ts";
import { consumers, type Plugin, startPlugins } from "./plugins.ts";
import { poll } from "./poll.ts";
import { run, serial } from "./scheduler.ts";

export { connect, github, loadApp } from "./github.ts";
export { quietUntil, reviewersOf } from "./notify.ts";
export { type Context, definePlugin, loadPlugin, type Plugin } from "./plugins.ts";
export { secretKey } from "./vault.ts";

type ServeOptions = {
  port: number;
  host: string;
  dataDir?: string;
  web?: string;
  github: GitHub;
  plugins?: Plugin[];
  secretKey?: Buffer;
};

const every = 2 * 60 * 1000;
const minute = 60 * 1000;
const web = fileURLToPath(new URL("../../web/dist/", import.meta.url));

export async function serve(options: ServeOptions) {
  const db = await openDb(options.dataDir);
  const plugins = await startPlugins(db, options.plugins ?? [], options.secretKey);
  const server = listen({
    fetch: createApp(db, options.github, options.web ?? web, plugins).fetch,
    port: options.port,
    hostname: options.host,
  }) as Server;
  if (!server.listening) await once(server, "listening");
  let timer: NodeJS.Timeout | undefined;
  const loop = async () => {
    await poll(db, options.github).catch((error: unknown) => console.error("prq: polling GitHub failed:", error));
    if (server.listening) timer = setTimeout(loop, every);
  };
  const everyone = [notifier(db), ...consumers(db, plugins)];
  const tick = serial(() => run(db, everyone, new Date()));
  const clock = setInterval(tick, minute);
  waker(db).addEventListener("recorded", tick);
  server.on("close", () => {
    clearTimeout(timer);
    clearInterval(clock);
    waker(db).removeEventListener("recorded", tick);
  });
  void loop();
  void tick();
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://${options.host}:${port}` };
}
