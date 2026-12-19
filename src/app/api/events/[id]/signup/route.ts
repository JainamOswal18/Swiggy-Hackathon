import { NextResponse } from "next/server";
import { addSignup, eventSignups, getEvent } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Live sign-up count and club credit for the organiser's QR screen. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return NextResponse.json(await eventSignups(id));
}

/** F6 (simulated Student Rewards sign-up): credit once per student per club per term. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await getEvent(id))) return NextResponse.json({ error: "Unknown event" }, { status: 404 });
  const { email, name } = (await req.json()) as { email: string; name: string };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email ?? "")) return NextResponse.json({ error: "Enter a valid college email." }, { status: 400 });
  return NextResponse.json(await addSignup(id, email, name || "Student"));
}
