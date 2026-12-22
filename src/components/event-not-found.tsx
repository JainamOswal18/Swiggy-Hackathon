"use client";

import Link from "next/link";
import { Screen, TopBar } from "@/components/ui";

/** Shown when an event or bill link points at an event that doesn't exist. */
export function EventNotFound() {
  return (
    <>
      <TopBar title="Event not found" back="/clubs" />
      <Screen className="bg-[#f2f2f7] p-6 text-center">
        <p className="mt-10 text-[15px] text-ink-2">This event link isn&apos;t valid, or the event was removed.</p>
        <Link href="/clubs" className="mt-4 inline-block rounded-xl bg-brand px-5 py-3 text-[14px] font-bold text-white">
          Back to your clubs
        </Link>
      </Screen>
    </>
  );
}
