import { NextResponse } from "next/server";
import { submitReimbursement } from "@/lib/store";

/** Simulated: records that the bill was sent to the college for reimbursement. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { to } = (await req.json()) as { to?: string };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to ?? "")) return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
  const ev = await submitReimbursement(id, to!);
  return ev ? NextResponse.json(ev) : NextResponse.json({ error: "Unknown event" }, { status: 404 });
}
