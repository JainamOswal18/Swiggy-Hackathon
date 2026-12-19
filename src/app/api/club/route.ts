import { NextResponse } from "next/server";
import { CREDIT_CAP_SHARE, CREDIT_PER_SIGNUP, getData, resetDemo } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const d = await getData();
  return NextResponse.json({
    club: d.club,
    creditPerSignup: CREDIT_PER_SIGNUP,
    capShare: CREDIT_CAP_SHARE,
    events: d.events.map((e) => ({
      id: e.id,
      name: e.event.name,
      date: e.event.date,
      headcount: e.event.headcount,
      paid: e.paid,
      creditUsed: e.creditUsed,
      orders: e.orders.length,
      signups: d.signups.filter((s) => s.eventId === e.id).length,
      reimbursed: Boolean(e.reimbursement),
    })),
  });
}

/** Dev helper to start a demo recording from a clean slate. */
export async function DELETE() {
  if (process.env.NODE_ENV === "production") return NextResponse.json({ error: "disabled" }, { status: 404 });
  await resetDemo();
  return NextResponse.json({ ok: true });
}
