import {
  ApiError,
  eventKinds,
  eventStream,
  type Input,
  type Name,
  type Output,
  operations,
  request,
} from "@prq/contract";
import { createContext, createElement, type ReactNode, useContext, useEffect, useState } from "react";

export class ApiFailure extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function call<N extends Name>(name: N, input: Input<N>): Promise<Output<N>> {
  const operation = operations[name];
  const { path, body } = request(operation, input as Record<string, unknown>);
  const response = await fetch(path, {
    method: operation.method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body && JSON.stringify(body),
  });
  const reply: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiFailure(response.status, ApiError.safeParse(reply).data?.error ?? `HTTP ${response.status}`);
  }
  return reply as Output<N>;
}

const Changes = createContext(0);

export function Live({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const source = new EventSource(eventStream);
    const bump = () => setVersion((current) => current + 1);
    for (const kind of eventKinds) source.addEventListener(kind, bump);
    source.addEventListener("open", bump);
    return () => source.close();
  }, []);
  return createElement(Changes, { value: version }, children);
}

export function useCall<N extends Name>(name: N, input: Input<N> | null) {
  const version = useContext(Changes);
  const key = JSON.stringify(input);
  const [state, setState] = useState<{ key?: string; version?: number; data?: Output<N>; error?: ApiFailure }>({});
  useEffect(() => {
    let current = true;
    if (key === "null") return;
    call(name, JSON.parse(key)).then(
      (data) => current && setState({ key, version, data }),
      (error: ApiFailure) => current && setState({ key, version, error }),
    );
    return () => {
      current = false;
    };
  }, [name, key, version]);
  return state.key === key ? state : {};
}
