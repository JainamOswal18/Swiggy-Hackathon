import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { isStub, swiggyBase } from "./config";

/**
 * Swiggy MCP sign-in: OAuth 2.1 + PKCE with dynamic client registration.
 * The organiser signs in once with phone + OTP; tokens are kept in
 * .swiggy/auth.json on this machine (git-ignored). Prototype only:
 * one Swiggy account per running app.
 */

const STORE = path.join(process.cwd(), ".swiggy", "auth.json");

interface Store {
  /** Server the client id and tokens belong to */
  base?: string;
  clientId?: string;
  redirectUri?: string;
  pending?: { state: string; verifier: string; returnTo: string };
  tokens?: { access_token: string; refresh_token: string; expires_at: number };
}

/** Ignores anything stored for a different server (e.g. old production tokens). */
async function load(): Promise<Store> {
  try {
    const s = JSON.parse(await readFile(STORE, "utf8")) as Store;
    return s.base === swiggyBase() ? s : { base: swiggyBase() };
  } catch {
    return { base: swiggyBase() };
  }
}

async function save(s: Store) {
  await mkdir(path.dirname(STORE), { recursive: true });
  await writeFile(STORE, JSON.stringify(s, null, 2), { mode: 0o600 });
}

const b64url = (b: Buffer) => b.toString("base64url");

async function ensureClient(s: Store, redirectUri: string) {
  if (s.clientId && s.redirectUri === redirectUri) return s.clientId;
  const res = await fetch(`${swiggyBase()}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Club event planner (prototype)",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  if (!res.ok) throw new Error(`Client registration failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  s.clientId = data.client_id;
  s.redirectUri = redirectUri;
  return s.clientId!;
}

/** Returns the Swiggy URL to send the browser to. */
export async function startLogin(origin: string, returnTo = "/clubs") {
  const s = await load();
  const redirectUri = `${origin}/api/swiggy/callback`;
  const clientId = await ensureClient(s, redirectUri);
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const state = b64url(randomBytes(16));
  s.pending = { state, verifier, returnTo };
  await save(s);
  const u = new URL(`${swiggyBase()}/auth/authorize`);
  u.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    scope: "mcp:tools",
  }).toString();
  return u.toString();
}

/** Exchanges the code from the callback. Returns where to send the user next. */
export async function finishLogin(code: string, state: string) {
  const s = await load();
  if (!s.pending || s.pending.state !== state) throw new Error("Sign-in expired or state mismatch. Try again.");
  const res = await fetch(`${swiggyBase()}/auth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "authorization_code",
      code,
      code_verifier: s.pending.verifier,
      redirect_uri: s.redirectUri,
      client_id: s.clientId,
    }),
  });
  if (!res.ok) throw new Error(`Token exchange failed: ${res.status} ${await res.text()}`);
  const t = await res.json();
  const returnTo = s.pending.returnTo;
  s.tokens = { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Date.now() + t.expires_in * 1000 };
  delete s.pending;
  await save(s);
  return returnTo;
}

/** A valid access token, refreshed if it expires within 10 minutes; null if not signed in. */
export async function getAccessToken(): Promise<string | null> {
  if (isStub()) return "local-stub";
  const s = await load();
  if (!s.tokens) return null;
  if (s.tokens.expires_at - Date.now() > 10 * 60 * 1000) return s.tokens.access_token;
  const res = await fetch(`${swiggyBase()}/auth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grant_type: "refresh_token", refresh_token: s.tokens.refresh_token, client_id: s.clientId }),
  });
  if (!res.ok) {
    delete s.tokens;
    await save(s);
    return null;
  }
  const t = await res.json();
  s.tokens = {
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? s.tokens.refresh_token,
    expires_at: Date.now() + t.expires_in * 1000,
  };
  await save(s);
  return s.tokens.access_token;
}

export async function signOut() {
  const s = await load();
  delete s.tokens;
  await save(s);
}
