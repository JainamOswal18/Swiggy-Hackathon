import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { getEvent } from "@/lib/store";
import { instamartLabel } from "@/lib/planner";

/** F5: one-page reimbursement bill. Standard PDF fonts have no ₹ glyph, so amounts use "Rs.". */
const rs = (n: number) => "Rs. " + Math.round(n).toLocaleString("en-IN");
const INK = rgb(0.01, 0.02, 0.05);
const MUTED = rgb(0.4, 0.42, 0.45);
const BRAND = rgb(1, 0.32, 0);
const LINE = rgb(0.88, 0.88, 0.9);

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ev = await getEvent(id);
  if (!ev) return new Response("Unknown event", { status: 404 });
  const { event, plan } = ev;

  const pdf = await PDFDocument.create();
  pdf.setTitle(`${event.clubName} - ${event.name} - food bill`);
  const page = pdf.addPage([595, 842]); // A4
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const L = 48;
  const R = 547;
  let y = 790;

  const text = (s: string, x: number, size = 9, f: PDFFont = font, color = INK) => page.drawText(s, { x, y, size, font: f, color });
  const right = (s: string, x: number, size = 9, f: PDFFont = font, color = INK) =>
    page.drawText(s, { x: x - f.widthOfTextAtSize(s, size), y, size, font: f, color });
  const rule = (p: PDFPage = page) => p.drawLine({ start: { x: L, y: y + 4 }, end: { x: R, y: y + 4 }, thickness: 0.6, color: LINE });
  const fit = (s: string, max: number, size = 9) => {
    let t = s;
    while (font.widthOfTextAtSize(t, size) > max && t.length > 4) t = t.slice(0, -2);
    return t === s ? s : t.trimEnd() + "...";
  };

  // Header
  text("EVENT FOOD BILL", L, 9, bold, BRAND);
  y -= 22;
  text(`${event.clubName}: ${event.name}`, L, 18, bold);
  y -= 16;
  text("For reimbursement. All orders placed through Swiggy.", L, 9, font, MUTED);
  y -= 26;

  const facts: [string, string][] = [
    ["Date", `${event.date}, food by ${event.time}`],
    ["Venue", event.venue],
    ["Headcount", `${event.headcount} (veg ${event.diet.veg}, non-veg ${event.diet.nonveg}${event.diet.jain ? `, Jain ${event.diet.jain}` : ""})`],
    ["Budget", `${rs(plan.budget)} (${rs(event.budgetPerHead)} per head)`],
    ["Bill no.", `SFC-${ev.id.toUpperCase()}`],
  ];
  for (const [k, v] of facts) {
    text(k, L, 9, font, MUTED);
    text(v, L + 80, 9);
    y -= 14;
  }
  y -= 10;

  // Orders
  const orderIds = new Map(ev.orders.map((o) => [o.name, o.orderId]));
  for (const o of plan.orders) {
    rule();
    y -= 12;
    text(o.restaurantName, L, 10, bold);
    right(`Order ${orderIds.get(o.restaurantName) ?? "-"}`, R, 8, font, MUTED);
    y -= 14;
    for (const l of o.lines) {
      text(`${l.qty} x`, L, 9, font, MUTED);
      text(fit(`${l.name}  (${l.isVeg ? "veg" : "non-veg"})`, 330), L + 30, 9);
      right(rs(l.unitPrice), 460, 9, font, MUTED);
      right(rs(l.total), R, 9);
      y -= 13;
    }
    text(`Delivery ${rs(o.deliveryFee)}  ·  Platform ${rs(o.platformFee)}  ·  GST ${rs(o.gst)}`.replace(/·/g, "|"), L + 30, 8, font, MUTED);
    right(rs(o.total), R, 9, bold);
    y -= 18;
  }
  if (plan.supplies) {
    rule();
    y -= 12;
    text(instamartLabel(plan), L, 10, bold);
    right(`Order ${ev.orders.find((o) => o.domain === "im")?.orderId ?? "-"}`, R, 8, font, MUTED);
    y -= 14;
    for (const s of plan.supplies.lines) {
      text(`${s.qty} x`, L, 9, font, MUTED);
      text(fit(`${s.name} (${s.packLabel})`, 330), L + 30, 9);
      right(rs(s.unitPrice), 460, 9, font, MUTED);
      right(rs(s.total), R, 9);
      y -= 13;
    }
    text(`Handling ${rs(plan.supplies.handlingFee)} | Delivery free`, L + 30, 8, font, MUTED);
    right(rs(plan.supplies.total), R, 9, bold);
    y -= 18;
  }

  // Totals
  rule();
  y -= 16;
  const totals: [string, string, boolean][] = [
    ["Total of all orders", rs(plan.total), false],
    ["Less: Swiggy club credit", ev.creditUsed ? `- ${rs(ev.creditUsed)}` : rs(0), false],
    ["Paid by the club", rs(ev.paid), true],
  ];
  for (const [k, v, strong] of totals) {
    text(k, 330, strong ? 11 : 9, strong ? bold : font, strong ? INK : MUTED);
    right(v, R, strong ? 11 : 9, strong ? bold : font);
    y -= strong ? 18 : 14;
  }
  text(`Cost per head: ${rs(ev.paid / event.headcount)}`, 330, 9, font, MUTED);

  // Sign-off
  y = 120;
  for (const [i, label] of ["Prepared by (organiser)", "Checked by (treasurer)", "Approved by (faculty coordinator)"].entries()) {
    const x = L + i * 170;
    page.drawLine({ start: { x, y: y + 20 }, end: { x: x + 150, y: y + 20 }, thickness: 0.6, color: MUTED });
    page.drawText(label, { x, y: y + 6, size: 8, font, color: MUTED });
  }
  y = 60;
  text("Order IDs can be checked in the Swiggy app. GST invoices per restaurant are available from Swiggy on request.", L, 7.5, font, MUTED);
  y -= 11;
  text("Prototype: orders were placed on a sandbox, not real Swiggy orders.", L, 7.5, font, MUTED);

  const bytes = await pdf.save();
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${event.name.replace(/[^\w-]+/g, "-")}-bill.pdf"`,
    },
  });
}
