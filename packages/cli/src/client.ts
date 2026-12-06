import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { ApiError, type Input, type Name, type Output, operations, request } from "@prq/contract";

const home = process.env.PRQ_HOME ?? join(homedir(), ".config", "prq");
export const tokenFile = join(home, "token");
const url = process.env.PRQ_URL ?? "http://127.0.0.1:7788";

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

export async function call<N extends Name>(name: N, input: Input<N>): Promise<Output<N>> {
  const operation = operations[name];
  const { path, body } = request(operation, input as Record<string, unknown>);
  const response = await fetch(new URL(path, url), {
    method: operation.method,
    headers: { authorization: `Bearer ${await token()}`, ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  const reply = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiFailure(response.status, ApiError.safeParse(reply).data?.error ?? `HTTP ${response.status}`);
  }
  return operation.output.parse(reply) as Output<N>;
}
