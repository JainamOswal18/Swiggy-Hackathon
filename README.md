# Swiggy for Clubs

A prototype for the **Swiggy Food for Thought Challenge 2.0**.

College clubs feed 40 to 100 people at events on a fixed budget, across several restaurants, with veg, Jain and non-veg guests. Today that takes a spreadsheet, a few phones and a pile of bills. Swiggy for Clubs plans the food within the budget, places all the orders at once, produces one bill for reimbursement, and helps pay for it. The club earns Swiggy credit when attendees join Student Rewards through the event QR.

> **Sandbox only.** All orders go to a local stand-in for Swiggy's MCP servers. No real orders are placed and no payment is taken. The code refuses Swiggy's production host.

## Demo flow

1. **Swiggy home → Party tab → Swiggy for Clubs.**
2. **Plan event food.** Import RSVPs from Swiggy Scenes (simulated), or enter the headcount, budget per head and diet split (veg / Jain / non-veg) by hand.
3. **Pick a plan.** You get up to three plans: *Fewest restaurants*, *Top rated* and *Best value*. Each one splits orders across restaurants and adds Instamart supplies (plates, cups, spoons, napkins, water). Lower the budget and the plans change. If no plan fits, the app says how much you're short and suggests a budget or headcount that works.
4. **Confirm Jain dishes.** Dishes that are Jain only by inference need a tick from the organiser before checkout.
5. **Checkout.** Places one order per restaurant plus one Instamart order. Club credit can cover up to 30% of the bill.
6. **Event page.** Order tracking, the event QR with live sign-ups and credit, and the reimbursement bill as a PDF.
7. **Attendee page** (opened by the QR). Joining Student Rewards earns the club ₹50 of credit, once per student per club per term.
8. **Club home.** Credit balance, past events and bills.

## Run it

Requires Node 20+ and pnpm.

```bash
pnpm install
cp .env.example .env.local   # add a Gemini key (optional)
pnpm dev                     # http://localhost:3100
```

On a laptop the app shows inside a phone frame; on a phone it fills the screen.

## How it works

```
Phone UI (Next.js App Router, React, Tailwind)
        │
        ▼
/api/plan ── Swiggy MCP client ──► Food + Instamart MCP servers
   │          (@modelcontextprotocol/sdk)   (local sandbox stub · staging when allowlisted)
   │
   ├─ Gemini 2.5 Flash: reads menus, infers Jain dishes, applies allergy notes, flags non-meal items
   │    (structured JSON output; keyword rules if Gemini is unavailable)
   │
   └─ Planner (plain TypeScript): every combination of up to 4 restaurants,
        portions per diet group, fees, GST and supplies, checked against the budget

/api/orders ── MCP: update_food_cart → place_food_order (per restaurant), update_cart → checkout (Instamart)
/api/orders/track ── MCP: track_food_order / track_order (every 10 s)
/api/events/[id]/bill ── PDF (pdf-lib) · /qr ── QR (qrcode) · /signup ── credit ledger
```

- **The AI never does the maths.** Gemini only labels dishes. Every total, fee and budget check is plain code, so plans always add up.
- **Jain, the hard part.** Swiggy menus only say veg or non-veg. A dish counts as Jain when it's in a Jain category or named Jain (*tagged*). It's *inferred* when Gemini finds its name or description says it's made without onion and garlic. Jain food also avoids root vegetables, which a menu rarely states, so inferred dishes are marked in the plan and need the organiser's tick. The planner prefers tagged dishes.
- **Swiggy MCP.** The sandbox stub (`src/lib/swiggy/stub.ts`) uses the same tool names and response shapes as Swiggy's Food and Instamart MCP servers. Pointing `SWIGGY_MCP_BASE` at Swiggy staging needs no code change; sign-in there uses Swiggy's OAuth (phone + OTP).

## What is simulated

| Part | In this prototype | In production |
| --- | --- | --- |
| Restaurants, menus, orders | Local MCP sandbox with sample Pune restaurants | Swiggy Food and Instamart MCP |
| Swiggy Scenes RSVPs | Two sample events | Scenes MCP |
| Student Rewards sign-up | Name + college email form | Swiggy sign-up with college email check |
| Payment | None (cash on delivery in the sandbox) | Club account or Swiggy payments |
| Data store | JSON file in `.data/` | Postgres |

## Code map

```
src/app/                 screens (home, party, clubs/*, join/[id]) and API routes
src/lib/planner.ts       budget planner
src/lib/gemini.ts        Gemini review (Jain, allergies, non-meal items) + rule fallback
src/lib/swiggy/          MCP client, sandbox stub, config (production blocked), data loader
src/lib/store.ts         events, sign-ups and club credit
```

Built for the challenge; not affiliated with or endorsed by Swiggy.
