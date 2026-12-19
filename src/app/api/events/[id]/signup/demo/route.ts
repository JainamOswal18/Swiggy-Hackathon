import { NextResponse } from "next/server";
import { addSignup, getEvent } from "@/lib/store";

const NAMES = ["Aarav", "Ishita", "Kabir", "Meera", "Rohan", "Sanya", "Vihaan", "Ananya", "Arjun", "Diya", "Neel", "Riya"];

/** Demo helper for the video: simulates attendees scanning the QR. */
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (process.env.NODE_ENV === "production") return NextResponse.json({ error: "disabled" }, { status: 404 });
  const { id } = await params;
  if (!(await getEvent(id))) return NextResponse.json({ error: "Unknown event" }, { status: 404 });
  let last = null;
  for (let i = 0; i < 5; i++) {
    const n = NAMES[Math.floor(Math.random() * NAMES.length)];
    last = await addSignup(id, `${n.toLowerCase()}.${Math.random().toString(36).slice(2, 7)}@college.edu`, n);
  }
  return NextResponse.json(last);
}
