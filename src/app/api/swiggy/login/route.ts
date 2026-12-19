import { NextResponse } from "next/server";
import { startLogin } from "@/lib/swiggy/auth";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const returnTo = url.searchParams.get("returnTo") || "/clubs";
  try {
    return NextResponse.redirect(await startLogin(url.origin, returnTo.startsWith("/") ? returnTo : "/clubs"));
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 502 });
  }
}
