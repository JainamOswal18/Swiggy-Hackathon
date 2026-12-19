import QRCode from "qrcode";

/** QR for the attendee sign-up page of this event. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(`/join/${id}`, new URL(req.url).origin).toString();
  const svg = await QRCode.toString(url, { type: "svg", margin: 1, color: { dark: "#02060c", light: "#ffffff" } });
  return new Response(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "no-store" } });
}
