import { createVerify, generateKeyPairSync, randomBytes } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { type Context, Hono } from "hono";
import { connect, type Pull } from "./github.ts";

const random = () => randomBytes(8).toString("hex");

export async function fakeGitHub() {
  const keys = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs1", format: "pem" },
  });
  const app = { client_id: "Iv23fake", client_secret: "fake-secret", pem: keys.privateKey };
  const installed = ["acme"];
  const pulls = new Map<string, Pull>();
  const users = new Map<string, string>();
  const devices = new Map<string, { login: string; polled: boolean }>();
  const codes = new Map<string, string>();
  const installationTokens = new Map<string, string>();
  let next = "ana";

  const signedByApp = (c: Context) => {
    const [head, body, signature] = (c.req.header("authorization")?.replace("Bearer ", "") ?? "").split(".");
    if (!head || !body || !signature) return false;
    const claims = JSON.parse(Buffer.from(body, "base64url").toString());
    const verified = createVerify("RSA-SHA256")
      .update(`${head}.${body}`)
      .verify(keys.publicKey, signature, "base64url");
    return verified && claims.iss === app.client_id && claims.exp > Date.now() / 1000;
  };
  const bearer = (c: Context) => c.req.header("authorization")?.replace("Bearer ", "") ?? "";
  const grant = (login: string) => {
    const token = `ghu_${random()}`;
    users.set(token, login);
    return { access_token: token, token_type: "bearer", scope: "" };
  };

  const fake = new Hono();
  fake.get("/app/installations", (c) =>
    signedByApp(c) ? c.json(installed.map((login, i) => ({ id: i + 1, account: { login } }))) : c.json({}, 401),
  );
  fake.post("/app/installations/:id/access_tokens", (c) => {
    const owner = installed[Number(c.req.param("id")) - 1];
    if (!signedByApp(c) || !owner) return c.json({}, 401);
    const token = `ghs_${random()}`;
    installationTokens.set(token, owner);
    return c.json({ token, expires_at: new Date(Date.now() + 3600_000).toISOString() }, 201);
  });
  fake.post("/graphql", async (c) => {
    const owner = installationTokens.get(bearer(c));
    if (!owner) return c.json({}, 401);
    const { variables } = await c.req.json<{ variables: Record<string, string | number> }>();
    const data: Record<string, unknown> = {};
    for (let i = 0; `o${i}` in variables; i++) {
      const repo = `https://github.com/${variables[`o${i}`]}/${variables[`n${i}`]}/pull/`;
      const exists = [...pulls.keys()].some((url) => url.startsWith(repo));
      data[`p${i}`] =
        exists && variables[`o${i}`] === owner
          ? { pullRequest: pulls.get(`${repo}${variables[`k${i}`]}`) ?? null }
          : null;
    }
    return c.json({ data });
  });
  fake.post("/login/device/code", (c) => {
    const device_code = random();
    devices.set(device_code, { login: next, polled: false });
    return c.json({
      device_code,
      user_code: "WDJB-MJHT",
      verification_uri: `${url}/login/device`,
      expires_in: 900,
      interval: 0,
    });
  });
  fake.post("/login/oauth/access_token", async (c) => {
    const body = await c.req.json<Record<string, string>>();
    if (body.client_id !== app.client_id) return c.json({ error: "incorrect_client_credentials" });
    if (body.code) {
      const login = codes.get(body.code);
      if (!login || body.client_secret !== app.client_secret) return c.json({ error: "bad_verification_code" });
      return c.json(grant(login));
    }
    const device = devices.get(body.device_code ?? "");
    if (!device) return c.json({ error: "incorrect_device_code" });
    if (!device.polled) {
      device.polled = true;
      return c.json({
        error: "authorization_pending",
        error_description: "The authorization request is still pending.",
      });
    }
    return c.json(grant(device.login));
  });
  fake.get("/user", (c) => {
    const login = users.get(bearer(c));
    return login ? c.json({ login, id: 1, type: "User" }) : c.json({ message: "Bad credentials" }, 401);
  });

  const server = serve({ fetch: fake.fetch, port: 0, hostname: "127.0.0.1" }) as Server;
  if (!server.listening) await once(server, "listening");
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    github: connect(app, { api: url, web: url }),
    url,
    pulls,
    open: (
      pr: string,
      author: string,
      reviews: Pull["reviews"]["nodes"] = [],
      title = `Change ${pr.split("/").pop()}`,
    ) => {
      pulls.set(pr, { state: "OPEN", title, author: { login: author }, reviews: { nodes: reviews } });
      return pr;
    },
    signInAs: (login: string) => {
      next = login;
    },
    code: (login: string) => {
      const code = random();
      codes.set(code, login);
      return code;
    },
    close: () => server.close(),
  };
}
