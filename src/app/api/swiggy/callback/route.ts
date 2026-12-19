import { NextResponse } from "next/server";
import { finishLogin } from "@/lib/swiggy/auth";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state) {
    return NextResponse.json({ error: url.searchParams.get("error") || "Missing code" }, { status: 400 });
  }
  try {
    const next = await finishLogin(code, state);
    return NextResponse.redirect(new URL(`${next}${next.includes("?") ? "&" : "?"}swiggy=connected`, url.origin));
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 502 });
  }
}
