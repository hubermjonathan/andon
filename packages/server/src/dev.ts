import { rmSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { build, type Rolldown } from "vite";
import { fakeGitHub } from "./fake-github.ts";
import { serve } from "./index.ts";
import { loadPlugin } from "./plugins.ts";
import { secretKey } from "./vault.ts";

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "0" },
    dir: { type: "string", default: ".scratch/dev" },
    plugins: { type: "string", default: "" },
  },
});
const dir = resolve(values.dir);
const urlFile = join(dir, "url");
await rm(urlFile, { force: true });
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    rmSync(urlFile, { force: true });
    process.exit();
  });
}

const fake = await fakeGitHub();
const pulls = "https://github.com/acme/app/pull";
fake.open(`${pulls}/1`, "ana", [], "Fix the crash when the cart is empty");
fake.open(`${pulls}/2`, "bo", [], "Add retries to the payments webhook");
fake.open(`${pulls}/3`, "cy", [], "Cache the home feed for 30 seconds");
fake.pulls.set(`${pulls}/4`, {
  state: "MERGED",
  title: "Cut the release branch",
  author: { login: "bo" },
  reviews: { nodes: [] },
});

const web = join(dir, "web");
const watcher = (await build({
  configFile: fileURLToPath(new URL("../../web/vite.config.ts", import.meta.url)),
  logLevel: "warn",
  build: { outDir: web, emptyOutDir: true, watch: {} },
})) as Rolldown.RolldownWatcher;
await new Promise<void>((built) =>
  watcher.on("event", (event) => {
    if (event.code === "END") built();
  }),
);

const { url } = await serve({
  port: Number(values.port),
  host: "127.0.0.1",
  dataDir: join(dir, "data"),
  web,
  github: fake.github,
  plugins: await Promise.all(values.plugins.split(",").filter(Boolean).map(loadPlugin)),
  secretKey: (await secretKey(join(dir, "secret-key"), { create: true })).key,
});
fake.callbackTo(`${url}/auth/github/callback`);

const post = async <T>(path: string, body: unknown = {}) => {
  const response = await fetch(new URL(path, url), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await response.json()) as T;
};
const users = ["ana", "bo", "cy"];
for (const login of users) {
  fake.signInAs(login);
  const { device_code } = await post<{ device_code: string }>("/auth/device");
  let reply: { pending?: boolean; token?: string };
  do reply = await post("/auth/device/token", { device_code });
  while (reply.pending);
  await mkdir(join(dir, login), { recursive: true, mode: 0o700 });
  await writeFile(join(dir, login, "token"), `${reply.token}\n`, { mode: 0o600 });
}
await writeFile(urlFile, `${url}\n`);

console.log(`prq is serving on ${url}, against a fake GitHub, with its data in ${join(dir, "data")}.`);
console.log(`Open ${url} in a browser and sign in as ana, bo, or cy. The web UI rebuilds when you change it.`);
console.log(`Signed in as ${users.join(", ")}. To act as ana: PRQ_URL=${url} PRQ_HOME=${join(dir, "ana")} bin/prq me`);
console.log(`Open PRs: ${pulls}/1 by ana, ${pulls}/2 by bo, and ${pulls}/3 by cy. Merged: ${pulls}/4.`);
console.log("The app is installed only on acme, so prq can't see a PR such as https://github.com/other/app/pull/1.");
