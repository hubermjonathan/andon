import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { type Name, operations } from "@prq/contract";
import { ApiFailure, call } from "./client.ts";

const snake = (name: string) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

export async function serveMcp() {
  const server = new McpServer({ name: "prq", version: "0.0.0" });
  for (const [name, operation] of Object.entries(operations)) {
    const config = {
      description: operation.description,
      inputSchema: operation.input,
      annotations: { readOnlyHint: operation.method === "GET" },
    };
    server.registerTool(snake(name), config, async (input: Record<string, unknown>) => {
      try {
        const reply = await call(name as Name, input as never);
        return { content: [{ type: "text" as const, text: JSON.stringify(reply) }] };
      } catch (error) {
        if (!(error instanceof ApiFailure)) throw error;
        return { isError: true, content: [{ type: "text" as const, text: error.message }] };
      }
    });
  }
  await server.connect(new StdioServerTransport());
}
