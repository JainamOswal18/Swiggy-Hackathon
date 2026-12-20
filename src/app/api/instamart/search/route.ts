import { NextResponse } from "next/server";
import { searchInstamartProducts } from "@/lib/swiggy";

export const maxDuration = 30;

/** Search Instamart (sandbox) so the organiser can add or change an item. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q") ?? "";
  try {
    const { products, source } = await searchInstamartProducts(q);
    return NextResponse.json({ products, source });
  } catch (err) {
    return NextResponse.json({ products: [], error: String(err) }, { status: 500 });
  }
}
