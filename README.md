# Swiggy for Clubs

A prototype for the **Swiggy Food for Thought Challenge 2.0**.

College clubs feed 40 to 100 people at events on a fixed budget, across several restaurants, with roughly half the room veg and half non-veg. Today that takes a spreadsheet, a few phones and a pile of bills. Swiggy for Clubs plans the food within the budget, places all the orders at once, produces one bill for reimbursement, and helps pay for it. The club earns Swiggy credit when attendees join Student Rewards through the event QR.

> **Sandbox only.** All orders go to a local stand-in for Swiggy's MCP servers. No real orders are placed and no payment is taken. The code refuses Swiggy's production host.

## Demo flow

1. **Swiggy home → Party tab → Swiggy for Clubs.**
2. **Plan event food.** Import RSVPs from Swiggy Scenes (simulated), or enter the headcount, budget per head (₹120 by default) and the veg / non-veg split by hand. Jain guests are an optional extra row.
3. **What should we serve?** The app asks one question at a time: the spread (snacks, a meal, a full spread or your own courses), cuisines, drinks (Instamart or restaurants, and which kinds), what non-veg guests get (chicken, egg, either, or keep it all veg), what matters most (taste, budget or fewer deliveries), and must-have dishes or things to avoid. A Jain question appears only when the event has Jain guests. Tap a chip or type a sentence: *"Chinese starters, a North Indian main and cold drinks from Instamart"* answers several questions at once. Follow-ups depend on what restaurants near the venue actually serve.
   - **Pick real dishes in the chat.** For each course, or as soon as you name a dish (*"thali and pav bhaji"*), the app lists 3 options with restaurant, rating, price a person and a Veg / Non-veg tag (Jain too, when there are Jain guests), plus *Show more*. Only dishes that fit the budget per head with the rest of the menu are listed; if none fit, it says so and shows the closest. The best match is already ticked.
   - If the ticked dishes leave out the non-veg guests (or the veg ones), it says so and offers a dish for them: *"Your 28 non-veg guests would get the veg main course. Add Chicken tikka roll for them?"*
   - Several dishes in one course share the guests evenly. Picked dishes are never replaced without asking, even when they need too many restaurants or you ask to save money.
4. **Build the menu.** One card per course, each from whichever restaurant suits it: the starter from a Chinese place, the main from a North Indian one, a chicken dish for the non-veg guests from a roll place, drinks from Instamart. Veg and non-veg dishes are sized separately from the split. For each course you can:
   - **Change item**: change the cuisine, or pick any dish nearby, with the exact price change shown;
   - change quantities, remove it, or **add a course**;
   - edit the Instamart order: change any drink or supply for another product (searched on Instamart), set the packs, remove it, or **add from Instamart** (ice, snacks, a cake, bin bags…);
   - set the priority (*Best taste*, *Stretch budget*, *Fewest deliveries*).
   The budget bar updates on every change. When the menu is over budget, the app lists ways to fit (*Make it fit · 2 changes*, *Skip the starter*, a cheaper dish). Dishes that are Jain only by inference need a tick from the organiser before checkout.
5. **Ask Swiggy.** A chat on the menu takes plain requests: *"make the starter South Indian"*, *"add gulab jamun for dessert"*, *"save ₹500"*, *"is the main Jain friendly?"*. It edits the menu and lists what changed, with the new total.
6. **Checkout.** Places one order per restaurant plus one Instamart order. Club credit can cover up to 30% of the bill.
7. **Event page.** Order tracking, and the event QR with live sign-ups and credit.
8. **Reimbursement bill.** One bill for all orders (in the app and as a PDF with sign-off lines). Send it to the faculty coordinator and follow it to *Reimbursed* (simulated).
9. **Attendee page** (opened by the QR). Joining Student Rewards earns the club ₹50 of credit, once per student per club per term.
10. **Club home.** Credit balance, past events and bills.

## Run it

Requires Node 20+ and pnpm.

```bash
pnpm install
cp .env.example .env.local   # add a Gemini key (optional)
pnpm dev                     # http://localhost:3100
```

On a laptop the app shows inside a phone frame; on a phone it fills the screen.

**Deploying on Vercel:** set `SWIGGY_MCP_BASE=inprocess` (the sandbox runs inside each server function) and connect a private Vercel Blob store (events, sign-ups and credit are kept there so every function instance sees the same data). Add `GEMINI_API_KEY` for the AI review.

## How it works

```
Phone UI (Next.js App Router, React, Tailwind)
        │
        ▼
/api/menu ── Swiggy MCP client ──► Food + Instamart MCP servers
   │          (@modelcontextprotocol/sdk)   (local sandbox stub · staging when allowlisted)
   │
   ├─ Gemini 2.5 Flash: reads menus, infers Jain dishes, applies allergy notes,
   │    sorts dishes the menu doesn't place into a course and cuisine
   │    (structured JSON output; keyword rules if Gemini is unavailable)
   │
   └─ Menu solver (plain TypeScript): a restaurant per course (and a second one for
        non-veg mains when it helps), at most 4 restaurants, portions per diet group,
        fees, GST, drinks and supplies, checked against the budget

/api/intake ── Gemini turns a typed answer into preferences (checked against fixed choices)
/api/menu/shortlist ── dishes to pick in the chat, within the budget per head, and which guests they miss
/api/menu/options ── every alternative for one course, with its exact price change
/api/menu/chat ── Gemini turns a request into menu edits; code applies and prices them

/api/orders ── MCP: update_food_cart → place_food_order (per restaurant), update_cart → checkout (Instamart)
/api/orders/track ── MCP: track_food_order / track_order (every 10 s)
/api/events/[id]/bill ── PDF (pdf-lib) · /qr ── QR (qrcode) · /signup ── credit ledger · /reimburse
```

- **The AI never does the maths.** Gemini labels dishes and turns words into a fixed set of edits (*pick this dish*, *change the cuisine*, *add a course*, *save ₹500*…). Code checks every edit against the menu data, then works out each total, fee and budget check, so the menu always adds up. The chat never states a price itself.
- **Veg and non-veg, sized separately.** In our survey, 47% of students are veg and 46% eat egg or non-veg, so both sides matter. Veg comes from Swiggy's menu tag, never from AI. The solver sizes each dish for the group it feeds (*Veg · 32*, *Non-veg · 28*), never gives a non-veg dish to veg guests, and lets veg dishes cover non-veg guests only when the organiser says so or the budget leaves no choice (the plan says so).
- **Jain and allergies, when asked.** Jain guests (7% in the survey) are an optional row. A dish counts as Jain when it's in a Jain category or named Jain (*tagged*), or *inferred* when Gemini finds it's made without onion and garlic; inferred dishes need the organiser's tick. Allergies typed in the chat keep matching dishes off the menu.
- **Swiggy data.** `src/lib/swiggy/swiggy-pune.json` is a one-time, read-only copy of `search_restaurants`, `get_restaurant_menu` and `search_products` results near a Pune address (no carts or orders were touched). Prices, menus and stock change, so it is a snapshot, not live data.
- **Swiggy MCP.** The sandbox stub (`src/lib/swiggy/stub.ts`) uses the same tool names and response shapes as Swiggy's Food and Instamart MCP servers. Pointing `SWIGGY_MCP_BASE` at Swiggy staging needs no code change; sign-in there uses Swiggy's OAuth (phone + OTP).

## What is simulated

| Part | In this prototype | In production |
| --- | --- | --- |
| Restaurants and menus | Local MCP sandbox serving 12 hand-written sample restaurants plus a read-only snapshot of real Swiggy results: 33 Pune restaurants (754 dishes) and 268 Instamart products, fetched 21 Dec 2026 | Swiggy Food and Instamart MCP, live |
| Orders, carts, tracking | Sandbox only (`STUB-` order ids, nothing is placed) | Swiggy Food and Instamart MCP |
| Swiggy Scenes RSVPs | Two sample events | Scenes MCP |
| Student Rewards sign-up | Name + college email form | Swiggy sign-up with college email check |
| Payment | None (cash on delivery in the sandbox) | Club account or Swiggy payments |
| Reimbursement approval | Status moves on a timer | College finance workflow or email |
| Data store | JSON file in `.data/` (Vercel Blob when deployed) | Postgres |

## Code map

```
src/app/                 screens (home, party, clubs/*, join/[id]) and API routes
src/lib/menu/solver.ts   menu solver: courses, restaurants, portions, budget, edits, ways to fit
src/lib/menu/intake.ts   the question-by-question intake
src/lib/menu/ai.ts       Gemini for typed answers and the Ask Swiggy chat (+ keyword fallback)
src/lib/planner.ts       fees, GST, portions and Instamart supplies
src/lib/gemini.ts        Gemini menu review (Jain, allergies, course and cuisine) + rule fallback
src/lib/swiggy/          MCP client, sandbox stub, config (production blocked), data loader
src/lib/store.ts         events, sign-ups and club credit
```

Built for the challenge; not affiliated with or endorsed by Swiggy.
