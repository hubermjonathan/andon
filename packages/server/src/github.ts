import { createSign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { Failure } from "./app.ts";

const GitHubApp = z.object({ client_id: z.string(), client_secret: z.string(), pem: z.string() });
export type GitHubApp = z.infer<typeof GitHubApp>;

export type Pull = {
  state: "OPEN" | "CLOSED" | "MERGED";
  title: string;
  author: { login: string } | null;
  reviews: { nodes: { author: { login: string } | null; state: string; submittedAt: string }[] };
};

type Token = { access_token?: string; error?: string; error_description?: string; interval?: number };

export type GitHub = ReturnType<typeof connect>;

export async function loadApp(file: string) {
  const text = await readFile(file, "utf8").catch(() => {
    throw new Error(`There's no GitHub App in ${file}. Run prq setup github first.`);
  });
  return GitHubApp.parse(JSON.parse(text));
}

export const github = { api: "https://api.github.com", web: "https://github.com" };

const fields =
  "state title author { login } reviews(last: 100, states: [APPROVED, CHANGES_REQUESTED, COMMENTED]) { nodes { author { login } state submittedAt } }";

export function connect(app: GitHubApp, hosts = github) {
  const tokens = new Map<string, { token: string; expires: number }>();

  async function send<T>(url: string, init: { method?: string; token?: string; body?: unknown } = {}): Promise<T> {
    const response = await fetch(url, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "user-agent": "prq",
        ...(init.token && { authorization: `Bearer ${init.token}` }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    if (!response.ok) throw new Failure(502, `GitHub answered ${response.status} to ${new URL(url).pathname}`);
    return (await response.json()) as T;
  }

  function jwt() {
    const now = Math.floor(Date.now() / 1000);
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const body = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iat: now - 60, exp: now + 540, iss: app.client_id })}`;
    return `${body}.${createSign("RSA-SHA256").update(body).sign(app.pem, "base64url")}`;
  }

  async function installationToken(owner: string) {
    const cached = tokens.get(owner);
    if (cached && cached.expires > Date.now() + 60_000) return cached.token;
    const installations = await send<{ id: number; account: { login: string } }[]>(
      `${hosts.api}/app/installations?per_page=100`,
      { token: jwt() },
    );
    const installation = installations.find((found) => found.account.login.toLowerCase() === owner);
    if (!installation) return;
    const made = await send<{ token: string; expires_at: string }>(
      `${hosts.api}/app/installations/${installation.id}/access_tokens`,
      { method: "POST", token: jwt() },
    );
    tokens.set(owner, { token: made.token, expires: Date.parse(made.expires_at) });
    return made.token;
  }

  async function pulls(urls: string[]) {
    const found = new Map<string, Pull | null>(urls.map((url) => [url, null]));
    const parsed = urls.map((url) => {
      const [, owner = "", name = "", number = ""] =
        url.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)$/) ?? [];
      return { url, owner, name, number: Number(number) };
    });
    for (const [owner, group] of Map.groupBy(parsed, (pull) => pull.owner.toLowerCase())) {
      const token = await installationToken(owner);
      if (!token) continue;
      for (let start = 0; start < group.length; start += 50) {
        const chunk = group.slice(start, start + 50);
        const variables = Object.fromEntries(
          chunk.flatMap((pull, i) => [
            [`o${i}`, pull.owner],
            [`n${i}`, pull.name],
            [`k${i}`, pull.number],
          ]),
        );
        const query = `query(${chunk.map((_, i) => `$o${i}: String!, $n${i}: String!, $k${i}: Int!`).join(", ")}) { ${chunk
          .map((_, i) => `p${i}: repository(owner: $o${i}, name: $n${i}) { pullRequest(number: $k${i}) { ${fields} } }`)
          .join(" ")} }`;
        const reply = await send<{ data?: Record<string, { pullRequest: Pull | null } | null> }>(
          `${hosts.api}/graphql`,
          {
            token,
            body: { query, variables },
          },
        );
        chunk.forEach((pull, i) => {
          found.set(pull.url, reply.data?.[`p${i}`]?.pullRequest ?? null);
        });
      }
    }
    return found;
  }

  return {
    pulls,
    authorizeUrl: (state: string) =>
      `${hosts.web}/login/oauth/authorize?${new URLSearchParams({ client_id: app.client_id, state })}`,
    deviceCode: () =>
      send<{ device_code: string; user_code: string; verification_uri: string; expires_in: number; interval: number }>(
        `${hosts.web}/login/device/code`,
        { body: { client_id: app.client_id } },
      ),
    deviceToken: (deviceCode: string) =>
      send<Token>(`${hosts.web}/login/oauth/access_token`, {
        body: {
          client_id: app.client_id,
          device_code: deviceCode,
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        },
      }),
    webToken: (code: string) =>
      send<Token>(`${hosts.web}/login/oauth/access_token`, {
        body: { client_id: app.client_id, client_secret: app.client_secret, code },
      }),
    login: async (userToken: string) =>
      (await send<{ login: string }>(`${hosts.api}/user`, { token: userToken })).login.toLowerCase(),
  };
}
