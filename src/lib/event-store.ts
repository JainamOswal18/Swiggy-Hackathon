"use client";

import type { IntakeState } from "./menu/intake";
import type { EventInput, MenuResult, MenuSpec, Plan, Suggestion } from "./types";

const EVENT_KEY = "sfc:event";
const PLAN_KEY = "sfc:plan";
const INTAKE_KEY = "sfc:intake";
const MENU_KEY = "sfc:menu";

/** Blank form for a new event; Scenes import or the organiser fills it. */
export const NEW_EVENT: EventInput = {
  clubName: "Tech Club",
  name: "",
  date: "2026-12-22",
  time: "18:30",
  venue: "",
  headcount: 0,
  budgetPerHead: 120,
  diet: { veg: 0, jain: 0, nonveg: 0 },
  note: "",
  supplies: true,
};

export const DEFAULT_EVENT: EventInput = {
  clubName: "Tech Club",
  name: "Hack Night 2.0",
  date: "2026-12-22",
  time: "18:30",
  venue: "Seminar Hall, Shivajinagar, Pune",
  headcount: 60,
  budgetPerHead: 120,
  diet: { veg: 35, jain: 10, nonveg: 15 },
  note: "",
  supplies: true,
};

function read<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked: the flow still works within the page */
  }
}

export const loadEvent = () => read<EventInput>(EVENT_KEY);
export const saveEvent = (e: EventInput) => write(EVENT_KEY, e);
export const loadPlan = () => read<Plan>(PLAN_KEY);
export const savePlan = (p: Plan) => write(PLAN_KEY, p);

export interface ChatMessage {
  role: "bot" | "me";
  text: string;
  /** Changes made, shown under a bot reply */
  changes?: string[];
  money?: string;
  /** Needs a yes first: it would replace dishes the organiser picked */
  ask?: Suggestion;
}

/** The intake chat, so going back to it doesn't start over */
export interface SavedIntake {
  state: IntakeState;
  messages: ChatMessage[];
  asked: string[];
}
export const loadIntake = () => read<SavedIntake>(INTAKE_KEY);
export const saveIntake = (i: SavedIntake) => write(INTAKE_KEY, i);

/** The menu being edited, and the Ask Swiggy conversation */
export interface SavedMenu {
  spec: MenuSpec;
  result: MenuResult;
  chat: ChatMessage[];
}
export const loadMenu = () => read<SavedMenu>(MENU_KEY);
export const saveMenu = (m: SavedMenu) => write(MENU_KEY, m);

/** A new event starts a new menu conversation. */
export function clearMenu() {
  try {
    sessionStorage.removeItem(INTAKE_KEY);
    sessionStorage.removeItem(MENU_KEY);
    sessionStorage.removeItem(PLAN_KEY);
  } catch {
    /* ignore */
  }
}
