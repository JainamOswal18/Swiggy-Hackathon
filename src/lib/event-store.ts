"use client";

import type { EventInput, Plan } from "./types";

const EVENT_KEY = "sfc:event";
const PLAN_KEY = "sfc:plan";

/** Blank form for a new event; Scenes import or the organiser fills it. */
export const NEW_EVENT: EventInput = {
  clubName: "Tech Club",
  name: "",
  date: "2026-12-22",
  time: "18:30",
  venue: "",
  headcount: 0,
  budgetPerHead: 80,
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
  budgetPerHead: 80,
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
