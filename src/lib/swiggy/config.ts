import "server-only";

/**
 * Sandbox only. The app talks to Swiggy's staging MCP (seeded data, no
 * real orders) or a local stub. Production (mcp.swiggy.com) is refused.
 */
const DEFAULT_BASE = "https://mcp-staging.swiggy.com";

/** True when talking to the local stand-in (no sign-in needed). */
export function isStub(): boolean {
  const host = new URL(swiggyBase()).hostname;
  return host === "localhost" || host === "127.0.0.1";
}

export function swiggyBase(): string {
  const base = (process.env.SWIGGY_MCP_BASE || DEFAULT_BASE).replace(/\/+$/, "");
  const host = new URL(base).hostname;
  if (host === "mcp.swiggy.com" || host === "www.mcp.swiggy.com") {
    throw new Error("Swiggy production is disabled for this prototype. Use staging or a local stub.");
  }
  return base;
}
