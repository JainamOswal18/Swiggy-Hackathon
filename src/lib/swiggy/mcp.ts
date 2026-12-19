import "server-only";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { getAccessToken } from "./auth";
import { isInProcess, swiggyBase } from "./config";
import { buildStubServer } from "./stub";

export type SwiggyServer = "food" | "im";

export class NotSignedInError extends Error {
  constructor() {
    super("Not signed in to Swiggy");
  }
}

const clients = new Map<string, Promise<Client>>();

async function connect(server: SwiggyServer, token: string) {
  const client = new Client({ name: "club-event-planner", version: "0.1.0" });
  if (isInProcess()) {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await buildStubServer(server).connect(serverSide);
    await client.connect(clientSide);
    return client;
  }
  const transport = new StreamableHTTPClientTransport(new URL(`${swiggyBase()}/${server}`), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  await client.connect(transport);
  return client;
}

/** One connection per server and token, reused across calls (as the docs ask). */
async function getClient(server: SwiggyServer) {
  const token = await getAccessToken();
  if (!token) throw new NotSignedInError();
  const key = `${server}:${token.slice(-12)}`;
  if (!clients.has(key)) {
    const p = connect(server, token);
    p.catch(() => clients.delete(key));
    clients.set(key, p);
  }
  return clients.get(key)!;
}

/** Calls a tool and returns its structured result (falls back to parsed text). */
export async function callTool<T = unknown>(server: SwiggyServer, name: string, args: Record<string, unknown>): Promise<T> {
  const client = await getClient(server);
  const res = await client.callTool({ name, arguments: args });
  const structured = (res as { structuredContent?: unknown }).structuredContent;
  let out: unknown = structured;
  if (out === undefined) {
    const text = (res.content as { type: string; text?: string }[] | undefined)?.find((c) => c.type === "text")?.text ?? "";
    try {
      out = JSON.parse(text);
    } catch {
      out = { text };
    }
  }
  const failed = out as { success?: boolean; error?: { message?: string } };
  if (res.isError || failed?.success === false) {
    throw new Error(`${name} failed: ${failed?.error?.message ?? JSON.stringify(out).slice(0, 300)}`);
  }
  return out as T;
}

export async function listTools(server: SwiggyServer) {
  const client = await getClient(server);
  return client.listTools();
}
