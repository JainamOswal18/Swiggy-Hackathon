import { NextResponse } from "next/server";
import { loadCatalog } from "@/lib/menu/server";

export const maxDuration = 60;

/** What restaurants near the venue serve, so the intake only asks sensible questions. */
export async function GET() {
  return NextResponse.json(await loadCatalog());
}
