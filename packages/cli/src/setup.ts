import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname } from "node:path";
import { github } from "@prq/server";

const attribute = (text: string) =>
  text.replace(/[&"<>]/g, (char) => ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[char] ?? char);

export async function setupGitHub(options: { serverUrl: string; public: boolean; file: string }) {
  const state = randomBytes(16).toString("hex");
  const created = Promise.withResolvers<{ slug: string; html_url: string }>();
  let page = "";
  const server = createServer(async (req, res) => {
    const at = new URL(req.url ?? "/", "http://127.0.0.1");
    if (at.pathname === "/") return res.writeHead(200, { "content-type": "text/html" }).end(page);
    if (at.pathname !== "/done" || at.searchParams.get("state") !== state) return res.writeHead(404).end();
    const made = await fetch(
      `${github.api}/app-manifests/${encodeURIComponent(at.searchParams.get("code") ?? "")}/conversions`,
      {
        method: "POST",
        headers: { accept: "application/json", "user-agent": "prq" },
      },
    );
    if (!made.ok) return res.writeHead(502).end(`GitHub answered ${made.status}. Run prq setup github again.`);
    const app = await made.json();
    await mkdir(dirname(options.file), { recursive: true, mode: 0o700 });
    await writeFile(options.file, JSON.stringify(app, null, 2), { mode: 0o600 });
    res.writeHead(200, { "content-type": "text/plain" }).end("prq's GitHub App is ready. Go back to your terminal.");
    created.resolve(app);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const manifest = {
    name: "prq",
    url: "https://github.com/hubermjonathan/prq",
    callback_urls: [`${options.serverUrl}/auth/github/callback`],
    redirect_url: `${local}/done`,
    public: options.public,
    default_permissions: { pull_requests: "read" },
  };
  page = `<!doctype html><form method="post" action="${github.web}/settings/apps/new?state=${state}">
<input type="hidden" name="manifest" value="${attribute(JSON.stringify(manifest))}"></form>
<script>document.forms[0].submit()</script>`;
  console.error(`Open ${local} to create prq's GitHub App. You can change its name on GitHub before you create it.`);
  const app = await created.promise;
  server.close();
  console.error(
    [
      `Saved the app's keys in ${options.file}.`,
      "Two more steps on GitHub:",
      `1. Turn on "Enable Device Flow" at ${github.web}/settings/apps/${app.slug}, so prq login works.`,
      `2. Install the app on each account whose PRs prq tracks: ${app.html_url}/installations/new`,
    ].join("\n"),
  );
}
