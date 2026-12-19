import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { EventInput, Plan } from "./types";

/**
 * Prototype data store: one JSON file on this machine (.data/store.json).
 * Production would use a hosted Postgres with the same records.
 */

/** Credit Swiggy gives the club per new verified Student Rewards sign-up (pitch assumption). */
export const CREDIT_PER_SIGNUP = 50;
/** Credit can cover at most this share of one event's bill. */
export const CREDIT_CAP_SHARE = 0.3;
export const TERM = "2026-T2";

export interface PlacedOrder {
  orderId: string;
  domain: "food" | "im";
  name: string;
  total: number;
}

export interface ClubEvent {
  id: string;
  createdAt: number;
  event: EventInput;
  plan: Plan;
  orders: PlacedOrder[];
  creditUsed: number;
  paid: number;
}

export interface Signup {
  studentKey: string;
  name: string;
  eventId: string;
  term: string;
  at: number;
}

interface Data {
  club: { name: string; credit: number; earned: number };
  events: ClubEvent[];
  signups: Signup[];
}

const FILE = path.join(process.cwd(), ".data", "store.json");
const EMPTY: Data = { club: { name: "Tech Club", credit: 0, earned: 0 }, events: [], signups: [] };

let queue: Promise<unknown> = Promise.resolve();

async function read(): Promise<Data> {
  try {
    return JSON.parse(await readFile(FILE, "utf8"));
  } catch {
    return structuredClone(EMPTY);
  }
}

/** Serialised read-modify-write so concurrent requests don't clobber each other. */
function update<T>(fn: (d: Data) => T): Promise<T> {
  const run = queue.then(async () => {
    const d = await read();
    const out = fn(d);
    await mkdir(path.dirname(FILE), { recursive: true });
    await writeFile(FILE, JSON.stringify(d, null, 2));
    return out;
  });
  queue = run.catch(() => undefined);
  return run;
}

export const getData = () => read();

export async function getEvent(id: string) {
  return (await read()).events.find((e) => e.id === id) ?? null;
}

export function maxCreditFor(total: number, credit: number) {
  return Math.min(credit, Math.floor(total * CREDIT_CAP_SHARE));
}

export function saveEvent(event: EventInput, plan: Plan, orders: PlacedOrder[], useCredit: boolean) {
  return update((d) => {
    const creditUsed = useCredit ? maxCreditFor(plan.total, d.club.credit) : 0;
    d.club.credit -= creditUsed;
    d.club.name = event.clubName || d.club.name;
    const e: ClubEvent = {
      id: randomUUID().slice(0, 8),
      createdAt: Date.now(),
      event,
      plan,
      orders,
      creditUsed,
      paid: plan.total - creditUsed,
    };
    d.events.unshift(e);
    return e;
  });
}

/** Once per student per club per term. Returns whether credit was added. */
export function addSignup(eventId: string, studentKey: string, name: string) {
  return update((d) => {
    const key = studentKey.trim().toLowerCase();
    if (d.signups.some((s) => s.studentKey === key && s.term === TERM)) return { added: false, credit: d.club.credit };
    d.signups.push({ studentKey: key, name, eventId, term: TERM, at: Date.now() });
    d.club.credit += CREDIT_PER_SIGNUP;
    d.club.earned += CREDIT_PER_SIGNUP;
    return { added: true, credit: d.club.credit };
  });
}

export async function eventSignups(eventId: string) {
  const d = await read();
  const list = d.signups.filter((s) => s.eventId === eventId);
  return { count: list.length, earned: list.length * CREDIT_PER_SIGNUP, credit: d.club.credit, recent: list.slice(-5).reverse() };
}

export function resetDemo() {
  return update((d) => {
    Object.assign(d, structuredClone(EMPTY));
  });
}
