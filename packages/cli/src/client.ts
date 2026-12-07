import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { ApiError, type Input, type Name, type Output, operations, request } from "@prq/contract";

export const home = process.env.PRQ_HOME ?? join(homedir(), ".config", "prq");
const tokenFile = join(home, "token");
export const url = process.env.PRQ_URL ?? "http://127.0.0.1:7788";

export class ApiFailure extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function token() {
  return process.env.PRQ_TOKEN ?? (await readFile(tokenFile, "utf8").catch(() => "")).trim();
}

export async function saveToken(token: string) {
  await mkdir(home, { recursive: true, mode: 0o700 });
  await writeFile(tokenFile, `${token}\n`, { mode: 0o600 });
}

export async function send(method: string, path: string, body?: unknown) {
  const response = await fetch(new URL(path, url), {
    method,
    headers: {
      authorization: `Bearer ${await token()}`,
      ...(body !== undefined && { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const reply: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiFailure(response.status, ApiError.safeParse(reply).data?.error ?? `HTTP ${response.status}`);
  }
  return { status: response.status, reply };
}

export async function call<N extends Name>(name: N, input: Input<N>): Promise<Output<N>> {
  const operation = operations[name];
  const { path, body } = request(operation, input as Record<string, unknown>);
  return operation.output.parse((await send(operation.method, path, body)).reply) as Output<N>;
}
