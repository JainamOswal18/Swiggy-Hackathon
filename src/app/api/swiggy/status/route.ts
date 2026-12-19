import { NextResponse } from "next/server";
import { getAccessToken, signOut } from "@/lib/swiggy/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ connected: Boolean(await getAccessToken()) });
}

export async function DELETE() {
  await signOut();
  return NextResponse.json({ connected: false });
}
