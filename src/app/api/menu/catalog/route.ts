import { NextResponse } from "next/server";
import { loadCatalog, loadMenuData } from "@/lib/menu/server";

export const maxDuration = 60;

/** What restaurants near the venue serve, so the intake only asks sensible questions. */
export async function GET() {
  const { catalog, dataSource, restaurantsSearched } = await loadCatalog();
  return NextResponse.json({ catalog, dataSource, restaurantsSearched });
}

/** Run the AI menu review ahead of time, so the first dish list opens quickly. */
export async function POST(req: Request) {
  const { note } = (await req.json()) as { note?: string };
  await loadMenuData(note ?? "", [], false);
  return NextResponse.json({ ready: true });
}
