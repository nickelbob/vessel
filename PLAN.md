# VESSEL — Making It Alive

Implementation plan for 7 features (A-G) that make the ship, ARIA, and REX
feel like living things instead of static machinery.

---

## A. REX Ambient Personality Loop

**Goal:** REX talks unprompted — worries, complains, observes, reacts.

**Where:** `droid.js`

**How:**
- Add `ambientTimer` to Droid. Every ~20-30s when idle (not working, not moving),
  fire a cheap Haiku call with REX's prompt + minimal context (current room,
  nearby system states, recent observations, mood).
- The prompt asks for a SHORT ambient line (1 sentence max) — a worry, a
  complaint, a physical observation, a comment on a sound, a memory.
- NOT every call produces output — the LLM can return `[SILENT]` to indicate
  REX has nothing to say right now. This prevents spam.
- Ambient lines go to chat as `droid` type messages.
- REX's mood affects his ambient tone:
  - `nervous`: worries about sounds, temperatures, the dark
  - `working`: mutters about the task ("Careful now... careful...")
  - `pleased`: brief pride or relief after finishing
  - `panicking`: urgent warnings, begging for help
- Ambient timer resets when REX speaks via any channel (ambient, task, or
  player-ordered).

**Changes:**
- `droid.js`: Add `ambientTimer`, `ambientInterval` (20-30s), `runAmbient()` method
- `agents.js`: Add `callRexAmbient()` with a short ambient-specific prompt variant
- `prompts.js`: Add `rexAmbient` prompt — shorter than main rex prompt, focused
  on generating atmosphere

**Cost:** ~50 tokens per call, Haiku tier, every 20-30s. Very cheap.

---

## B. ARIA Proactive Alerts

**Goal:** ARIA speaks up when something changes, without being asked.

**Where:** `agents.js`, `chat.js`

**How:**
- Add a `stateWatcher` system that tracks key thresholds and fires ARIA alerts
  on crossings:
  - Coolant drops below 60%, 40%, 20%
  - Reactor temp crosses 120, 150, 180
  - O2 drops below 80%, 60%, 40%
  - Drift distance below 700m, 400m, 200m
  - Hull breach (any room drops below 80%)
  - Power ratio below 0.5
  - REX posts a new observation (ARIA reacts to what REX sees)
  - A new condition is added by the Systems Engine
- Each threshold fires ONCE (track which thresholds have been crossed).
  Reset the flag if the value recovers past the threshold.
- On threshold crossing, make a Sonnet call to ARIA with the specific alert
  context: "Coolant just dropped below 40%. React briefly."
- Add a cooldown (minimum 15s between proactive ARIA messages) to prevent spam.
- ARIA proactive messages appear in chat as `ai` type, same as her regular
  messages. They should feel natural, not like system alerts.

**Changes:**
- `agents.js`: Add `stateWatcher` object with threshold definitions, `lastValues`,
  `checkThresholds(dt)` method called from game update loop
- `agents.js`: Add `callAriaProactive(alertContext)` — uses main ARIA prompt but
  with a short alert-specific user message
- `prompts.js`: No new prompt needed — reuse the main ARIA prompt. The user
  message just describes the alert trigger.

**Cost:** Sonnet call per threshold crossing. Infrequent — maybe 5-10 per game.

---

## C. REX-ARIA Ambient Exchanges

**Goal:** REX and ARIA occasionally react to each other in chat.

**Where:** `agents.js`, `chat.js`

**How:**
- When REX posts an observation that contradicts ARIA's sensor data (or touches
  on her secret), auto-trigger an ARIA response. The `recentLog` already captures
  all chat — ARIA's context includes recent comms, so she naturally sees what
  REX said.
- When ARIA posts a proactive alert, and REX is in the relevant room, auto-trigger
  a REX response ("Sir, I'm right here in Engineering and I can confirm — the
  coolant line is dripping badly.").
- Implementation:
  1. After REX ambient/observation message posts to chat, check if it's about
     a system state or room condition.
  2. If yes, queue an ARIA reaction (with 2-4s delay so it feels like she's
     reading the comms).
  3. After ARIA proactive alert, check if REX is in the relevant room. If yes,
     queue a REX reaction (3-5s delay).
  4. Cap at 1 exchange per event (no infinite ping-pong).
- This naturally feeds the mystery/trust system: if ARIA's secret involves
  reactor data and REX reports something different from the reactor room, the
  exchange happens organically.

**Changes:**
- `chat.js`: Add `onMessage(type, text)` hook that agents.js can subscribe to.
  After adding a droid message, check for ARIA reaction trigger. After adding
  an AI message, check for REX reaction trigger.
- `agents.js`: Add `maybeReactToRex(rexMessage)` and `maybeReactToAria(ariaMessage)`
  — lightweight checks before making API calls.

**Cost:** Extra Sonnet call (ARIA) or Haiku call (REX) per exchange. Maybe 3-5
exchanges per game. Very manageable.

---

## D. Dynamic Scenario Setup

**Goal:** Every game starts differently — different damage, items, lore hooks.

**Where:** `agents.js`, `ship.js`, `lore.js`

**How:**
- Expand the Director's `arcPlanner` to also output scenario setup:
  ```json
  {
    "title": "...",
    "theme": "...",
    "setup": {
      "initial_damage": [
        {"system": "coolant", "status": "degraded", "detail": "slow leak from corroded gasket"},
        {"system": "comms", "status": "offline", "detail": "antenna array misaligned"}
      ],
      "item_placement": [
        {"id": "sealant", "room": "engineering"},
        {"id": "fuse", "room": "cargo"},
        {"id": "coolant_canister", "room": "life_support"}
      ],
      "initial_conditions": [
        {"id": "corroded_gasket", "system": "coolant", "description": "...", "modifiers": [...]}
      ],
      "lore_hooks": {
        "recent_nav_entry": "ARIA detected unusual thermal signature near sector 7G...",
        "recent_comms_entry": {"from": "Unknown", "message": "..."},
        "maintenance_note": "REX flagged unusual wear on the coolant pump during last cycle..."
      },
      "diary_seed": "A short note about something the captain noticed before cryo that connects to the arc"
    },
    "acts": [...],
    "aria_secret": "..."
  }
  ```
- `Ship.initScenario()` becomes dynamic: instead of hardcoding coolant leak +
  degraded nav, it reads the Director's setup output and applies it.
- Items get placed in the rooms the Director chose.
- Lore entries get appended/modified based on `lore_hooks`.
- A new diary entry (from the seed) gets added to set up the mystery.
- The Director's existing structured output schema (`director_arc`) gets
  extended with the `setup` field.

**Changes:**
- `prompts.js`: Extend `arcPlanner` prompt to include setup generation rules
  and constraints (must be solvable, balanced, etc.)
- `server.js`: Update `director_arc` JSON schema to include `setup` field
- `ship.js`: Refactor `initScenario()` to accept a setup object. Keep the
  current hardcoded version as a fallback if the Director call fails.
- `lore.js`: Make records mutable — `ShipRecords` stays as the base template,
  but Director can append/modify entries.
- `agents.js`: In `initDirectorArc()`, apply the setup after parsing the arc.

**Constraint:** The setup must still produce a playable game. The prompt needs
guardrails:
- At least 1 system must be damaged (gives the player something to do)
- At most 2 systems damaged at start (not overwhelming)
- All 3 items must be placed (one per fix)
- No system should be "failed" at start — degraded/warning max
- Starting conditions must be mild (the Director escalates later)

---

## E. LLM-Driven Repairs

**Goal:** REX can handle ANY problem, not just the 3 hardcoded ones.

**Where:** `droid.js`, `agents.js`

**How:**
- Replace the giant `executeTask()` switch statement with an LLM call that
  describes the situation and lets REX narrate/decide the outcome.
- Context for the call:
  ```
  You are repairing [system name] in [room].
  System status: [status], health: [health]%
  Active conditions on this system: [list]
  You are carrying: [inventory]
  Item→system mapping: [mapping]

  Describe what you do and what happens. Output JSON:
  {
    "narration": "What REX says about the repair (in character)",
    "changes": [
      {"target": "system.coolant.leaking", "value": false},
      {"target": "state.coolantLevel", "op": "add", "value": 50}
    ],
    "consume_item": "coolant_canister" or null,
    "remove_conditions": true/false,
    "success": true/false
  }
  ```
- The repair agent sees the ACTUAL state (not sensor data), same as REX's
  normal context.
- Keep the item→system mapping as guidance, but let the LLM decide if
  the repair works, what it costs, and how REX narrates it.
- Jury-rig logic: if REX doesn't have the right item, the LLM naturally
  describes a workaround — partial fix, temporary patch, etc.
- Novel conditions (ones the Director invented that don't match any hardcoded
  system) just work — REX describes investigating and attempting a fix.
- Apply changes through `Ship.resolveTarget()` (already exists) so the
  LLM's changes integrate with the physics engine.

**Changes:**
- `droid.js`: Replace `executeTask()` body with a call to `Agents.callRexRepair(task)`.
  Keep the current code as inline comments or a fallback.
- `agents.js`: Add `callRexRepair(task)` — builds context, calls Haiku with
  structured output, applies the result.
- `prompts.js`: Add `rexRepair` prompt with repair-specific instructions.
- `server.js`: Add `rex_repair` JSON schema for structured output.

**Fallback:** If the API call fails, use a simplified generic repair:
clear conditions, bump health +30, set operational if health > 70. This is
essentially what the current generic handler does.

**Cost:** One Haiku call per repair. REX repairs maybe 5-10 times per game.

---

## F. Dynamic Diary Entries

**Goal:** The captain's diary grows during gameplay, reflecting what happened.

**Where:** `agents.js`, `game.js`

**How:**
- Track "significant events" — moments that deserve a diary entry:
  - First crisis (any system goes critical/failed)
  - First repair completed
  - Discovering ARIA's secret (player confronts ARIA with evidence)
  - A close call (health < 30%, O2 < 20%, drift < 100m)
  - Game over (win or lose)
- When a significant event fires, queue a diary generation:
  1. Build context: what just happened, recent action log, ship state, the
     captain's existing diary style (include 1-2 existing entries as examples).
  2. Call Sonnet (diary entries should have literary quality) with a prompt
     asking for a 2-4 sentence diary entry in the captain's voice.
  3. Add the entry to `Ship.records.captains_diary` with a generated timestamp.
  4. Flash a subtle "New diary entry" notification in the HUD (not chat).
- The prompt includes the captain's voice characteristics:
  - Dry humor, self-deprecating
  - References to Elena (his relationship)
  - Honest about fear but deflects with jokes
  - Short sentences, some fragments
  - Occasionally profound

**Changes:**
- `agents.js`: Add `diaryTriggers` object tracking which events have fired,
  `checkDiaryTrigger(event)` method, `generateDiaryEntry(event, context)`.
- `prompts.js`: Add `diaryWriter` prompt with style guide and examples.
- `game.js`: Add subtle HUD notification for new diary entries ("J — new entry").
- Wire triggers: in `processDirectorEvent` (after a crisis), in `Droid.completeTask`
  (after repair), in `callAria` (if player confronts about secret).

**Cost:** Sonnet call per entry. Maybe 3-5 entries per game.

---

## G. Ambient Ship Events

**Goal:** The ship has texture between crises — sounds, sensations, atmosphere.

**Where:** `agents.js`, `chat.js`

**How:**
- Add an `ambientShip` system that generates small atmospheric text events
  every 30-45 seconds.
- These are NOT crises. They're texture:
  - "A pipe groans somewhere behind the wall."
  - "The lights in Life Support dim for a moment, then recover."
  - "You feel a faint vibration through the deck plating."
  - "The air recycler clicks twice and falls silent."
  - "Something metallic shifts in Cargo Bay."
- Implementation options (in order of preference):
  1. **LLM-generated (best):** A cheap Haiku call with the current ship state,
     player location, and active conditions. "Generate one short ambient
     sensory detail. Or [NOTHING] if the moment doesn't call for it."
     This lets ambience reflect actual conditions — if the reactor is hot,
     you hear hissing. If hull is breached, you feel drafts.
  2. **Template with variation:** Pre-written templates with variables filled
     from ship state. Cheaper but less dynamic.
- Display as a new message type `ambient` — styled differently from system
  messages. Dimmer, more atmospheric. Maybe italic, gray text.
- Frequency adapts to tension:
  - Low tension: every 45-60s, calm/neutral events
  - Rising: every 30-40s, slightly unsettling
  - High/critical: every 20-30s, alarming sensory details
- Player location matters: ambience describes what's near them. If they're
  in Engineering, they hear the reactor. In the bridge, they see stars.

**Changes:**
- `agents.js`: Add `ambientTimer`, `ambientInterval`, `runAmbient()`.
- `prompts.js`: Add `shipAmbient` prompt — very short, focused on sensory
  detail.
- `chat.js`: Add `ambient` message type with appropriate styling.
- `index.html`: Add `.msg-ambient` CSS class (dim, italic).
- Tie ambient frequency to `directorState.tension`.

**Cost:** ~30 tokens per Haiku call every 30-45s. Very cheap.

---

## Implementation Order

```
Phase 1 — Alive (most impactful, independent of each other)
  A. REX ambient personality loop
  B. ARIA proactive alerts
  G. Ambient ship events

Phase 2 — Interactive (builds on Phase 1)
  C. REX-ARIA exchanges (needs A and B working first)
  F. Dynamic diary entries

Phase 3 — Replayability (larger refactors)
  D. Dynamic scenario setup
  E. LLM-driven repairs
```

Phase 1 items are independent — can be built in parallel.
Phase 2 items hook into Phase 1's new message flows.
Phase 3 items are bigger refactors that change data flow.

## Files Touched Per Feature

| Feature | droid.js | agents.js | prompts.js | chat.js | ship.js | lore.js | server.js | game.js | index.html |
|---------|----------|-----------|------------|---------|---------|---------|-----------|---------|------------|
| A       | X        | X         | X          |         |         |         |           |         |            |
| B       |          | X         |            |         |         |         |           | X       |            |
| C       |          | X         |            | X       |         |         |           |         |            |
| D       |          | X         | X          |         | X       | X       | X         |         |            |
| E       | X        | X         | X          |         |         |         | X         |         |            |
| F       |          | X         | X          |         |         |         |           | X       |            |
| G       |          | X         | X          | X       |         |         |           |         | X          |
