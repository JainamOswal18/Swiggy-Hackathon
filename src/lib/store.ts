import "server-only";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { EventInput, Plan } from "./types";

/**
 * Prototype data store: one JSON document (Vercel Blob or a local file).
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
  /** Simulated reimbursement request to the college */
  reimbursement?: { to: string; submittedAt: number };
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

const EMPTY: Data = { club: { name: "Tech Club", credit: 0, earned: 0 }, events: [], signups: [] };

/**
 * Where the data lives:
 * - Vercel Blob when a Blob store is connected (shared by every server instance),
 * - otherwise one JSON file: .data/store.json locally, /tmp on other serverless hosts.
 */
const blobBackend = () =>
  Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) &&
  Boolean(process.env.VERCEL) &&
  process.env.VERCEL_ENV !== "development";
const BLOB_PATH = "sfc/store.json";
const FILE = path.join(process.env.VERCEL ? "/tmp" : process.cwd(), ".data", "store.json");

interface Snapshot {
  data: Data;
}

async function readFileStore(): Promise<Snapshot> {
  try {
    return { data: JSON.parse(await readFile(FILE, "utf8")) };
  } catch {
    return { data: structuredClone(EMPTY) };
  }
}

async function readBlobStore(): Promise<Snapshot> {
  const { get } = await import("@vercel/blob");
  const res = await get(BLOB_PATH, { access: "private", useCache: false });
  if (!res || res.statusCode !== 200) return { data: structuredClone(EMPTY) };
  return { data: JSON.parse(await new Response(res.stream).text()) };
}

const snapshot = () => (blobBackend() ? readBlobStore() : readFileStore());
const read = async () => (await snapshot()).data;

async function write(d: Data) {
  if (!blobBackend()) {
    await mkdir(path.dirname(FILE), { recursive: true });
    await writeFile(FILE, JSON.stringify(d, null, 2));
    return;
  }
  const { put } = await import("@vercel/blob");
  // Last write wins: fine for a prototype. (ETag-checked writes were rejected on Vercel
  // even with a fresh ETag, so they are left out.) Production would use Postgres.
  await put(BLOB_PATH, JSON.stringify(d), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: true,
  });
}

let queue: Promise<unknown> = Promise.resolve();

/** Serialised read-modify-write within this instance; retries a failed Blob write. */
function update<T>(fn: (d: Data) => T): Promise<T> {
  const run = queue.then(async () => {
    for (let attempt = 0; ; attempt++) {
      const data = await read();
      const out = fn(data);
      try {
        await write(data);
        return out;
      } catch (err) {
        if (!blobBackend() || attempt >= 4) throw err;
        await new Promise((r) => setTimeout(r, 100 + Math.random() * 200));
      }
    }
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

export function submitReimbursement(id: string, to: string) {
  return update((d) => {
    const e = d.events.find((x) => x.id === id);
    if (!e) return null;
    e.reimbursement ??= { to, submittedAt: Date.now() };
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
