import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { buildStubServer } from "@/lib/swiggy/stub";

/** Local Swiggy MCP stand-in: /api/swiggy-stub/food and /api/swiggy-stub/im (stateless JSON mode, like Swiggy). */
async function handle(req: Request, { params }: { params: Promise<{ server: string }> }) {
  if (process.env.NODE_ENV === "production" && process.env.SWIGGY_STUB !== "1") return new Response("Not found", { status: 404 });
  const { server } = await params;
  if (server !== "food" && server !== "im") return new Response("Unknown server", { status: 404 });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await buildStubServer(server).connect(transport);
  return transport.handleRequest(req);
}

export { handle as GET, handle as POST, handle as DELETE };
