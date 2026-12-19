import { NextResponse } from "next/server";
import { getEvent } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ev = await getEvent(id);
  return ev ? NextResponse.json(ev) : NextResponse.json({ error: "Unknown event" }, { status: 404 });
}
