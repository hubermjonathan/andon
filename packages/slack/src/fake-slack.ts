import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

type Message = { channel: string; ts: string; text: string; thread_ts?: string };
type Reaction = { channel: string; timestamp: string; name: string };
type Body = Record<string, string | undefined>;

export async function fakeSlack() {
  const tokens = new Set(["xoxb-fake"]);
  const channels = new Map([
    ["#web", "C0WEB"],
    ["C0WEB", "C0WEB"],
  ]);
  const messages: Message[] = [];
  const reactions: Reaction[] = [];
  let clock = 1765200000;

  function answer(method: string, token: string, body: Body) {
    if (!tokens.has(token)) return { ok: false, error: "invalid_auth" };
    if (method === "chat.postMessage") {
      const channel = channels.get(body.channel ?? "");
      if (!channel) return { ok: false, error: "channel_not_found" };
      const ts = `${clock++}.000100`;
      messages.push({ channel, ts, text: body.text ?? "", ...(body.thread_ts && { thread_ts: body.thread_ts }) });
      return { ok: true, channel, ts, message: { type: "message", text: body.text, ts } };
    }
    if (method === "reactions.add") {
      const { channel = "", timestamp = "", name = "" } = body;
      if (!messages.some((m) => m.channel === channel && m.ts === timestamp)) {
        return { ok: false, error: "message_not_found" };
      }
      if (reactions.some((r) => r.channel === channel && r.timestamp === timestamp && r.name === name)) {
        return { ok: false, error: "already_reacted" };
      }
      reactions.push({ channel, timestamp, name });
      return { ok: true };
    }
    return { ok: false, error: "unknown_method" };
  }

  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const token = request.headers.authorization?.replace("Bearer ", "") ?? "";
    const reply = answer(request.url?.slice(1) ?? "", token, raw ? JSON.parse(raw) : {});
    response.setHeader("content-type", "application/json; charset=utf-8");
    response.end(JSON.stringify(reply));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, tokens, channels, messages, reactions, close: () => server.close() };
}
