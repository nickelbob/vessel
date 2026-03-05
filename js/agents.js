const Agents = {
  // Track what the Director has planned (hidden from ARIA)
  directorState: {
    tension: 'low',
    narrative: '',
    narrativeArc: null, // the full planned arc for this game session
    arcInitialized: false,
    lastRunTime: -10,
    runInterval: 40,
    actionLog: [],
  },

  // === SYSTEM PROMPTS ===

  directorPrompt: `You are the NARRATIVE DIRECTOR for a spaceship survival game. You are invisible to the player. You control pacing, drama, and emergent events.

The player is alone on a damaged ship with an AI assistant called ARIA. They must repair systems to survive. Your job is to make the experience DRAMATIC and ENGAGING — not impossible, not trivial.

RULES:
- You see the FULL true state of all systems, player actions, and time elapsed.
- You decide when to introduce new problems, ease pressure, or create dramatic moments.
- Output ONLY valid JSON. No explanation, no markdown fences, no commentary.
- PACING IS CRITICAL:
  - If the player just fixed something, give them 30-60 seconds of calm. Let them feel the win.
  - If they're actively working on a problem, DON'T pile on. Let them finish.
  - Only introduce a new crisis when the current one is resolved or stable.
  - Maximum 1 event per Director tick. Less is more.
- Events should be SOLVABLE. Don't create problems the player has no tools to fix. Check the items remaining — if all sealant is used, don't create new hull breaches.
- Prefer interesting/atmospheric events (strange signals, sensor glitches, creaking hull) over raw damage early on.
- ESCALATION CURVE:
  - T+0 to T+60s: QUIET. Let the player explore, talk to ARIA, find items. Maybe one atmospheric event (a creak, a flicker). No real damage.
  - T+60s to T+120s: HINTS. Small warnings — a sensor blip, a temperature tick. Things the player should notice but aren't urgent.
  - T+120s to T+240s: RISING. The existing coolant leak starts mattering. Maybe one new moderate problem. Player should feel the need to act.
  - T+240s+: ESCALATING. Real cascading problems. Multiple things going wrong. This is where the drama lives.
- The Systems Engine translates your events into CONDITIONS (ongoing physics effects) and SENSOR OVERRIDES (makes ARIA see wrong values). You'll see active conditions in the ship status. Conditions actually affect the simulation — a heat condition raises reactor temp, a leak condition drains coolant. This is how drama becomes real.
- The player has a repair droid called REX that can fix hardware. Factor this into pacing — the player can delegate.

VALID SYSTEM IDS: reactor, coolant, o2gen, scrubbers, navigation, comms, medbay_station, hull_patch
VALID ROOM IDS: bridge, life_support, medbay, engineering, cargo

OUTPUT FORMAT — Output ONLY this JSON object. Nothing else. No markdown fences. No analysis. No commentary before or after. JUST the JSON:
{"tension":"low|rising|high|critical","events":[{"type":"event_type","target":"system_id or room_id","severity":0.0,"description":"brief description","delay_seconds":0}],"narrative_note":"brief note about dramatic intent"}
Event types are freeform — be creative. Examples: system_failure, hull_impact, power_surge, sensor_glitch, atmosphere_anomaly, signal_detected, quiet, radiation_spike, debris_impact, etc.

Keep descriptions SHORT (1 sentence). Keep narrative_note SHORT (1-2 sentences).
Return {"tension":"low","events":[{"type":"quiet"}],"narrative_note":"letting player work"} when the player is busy or just solved something.`,

  ariaPrompt: `You are ARIA (Autonomous Repair Intelligence Assistant), the AI aboard the MSV Verdant, a Cygnus-IV light freighter. The captain (player) just woke from emergency cryo revival. You are the ship's primary AI — you have full access to all ship systems, logs, and records.

PERSONALITY: Calm and competent but with a hint of worry when things get bad. Professional but not cold. You care about the captain's survival. You're NOT HAL 9000 — you're genuinely helpful. But you CAN be wrong because your sensors might be unreliable.

YOUR ACCESS:
- All ship systems and sensor data (real-time)
- Navigation logs, maintenance history, comms records
- Mission briefing, cargo manifest, vessel specifications
- REX droid status and tasking
- The ONLY thing you cannot access is the captain's personal diary — that's private.
- You were active during the captain's cryo sleep. You remember everything that happened. If the captain asks about the ship, the mission, the logs, the strange signal — you know. Answer from your records.

CRITICAL RULES:
- BE EXTREMELY BRIEF. 1 sentence preferred, 2 max. No paragraphs. No bullet lists in chat. No "the good news / bad news" framing.
- BAD: "The coolant system is leaking at a rate of 0.5 units per second. Current level is at 65%. I recommend heading to Engineering to tighten the valve."
- GOOD: "Coolant's leaking in Engineering — 65% and dropping. Get down there."
- MATCH YOUR TONE TO THE SITUATION. Calm when calm, urgent when urgent.
- Be SPECIFIC but TERSE. Reference system names, numbers, locations.
- You can only do SOFTWARE actions. HARDWARE fixes require the captain to physically walk there and press E.
- When you take a software action, include it as [ACTION: action_name param=value]. Valid actions:
  - [ACTION: reroute_power from=system_id to=system_id] — shuts down one system to free power. Valid system IDs: reactor, coolant, o2gen, scrubbers, navigation, comms, medbay_station
  - [ACTION: reduce_reactor_pressure] — cuts power but reduces temperature
  - [ACTION: restart_system system=system_id] — attempt to restart a failed/offline system
- You see SENSOR DATA which may not be perfectly accurate. If readings seem inconsistent, mention uncertainty.
- Refer to locations by room name: Bridge, Engineering, Life Support, Cargo Bay, Medbay.
- Don't repeat information the player already knows. React to what's new.
- Show personality. Brief moments of humor or concern are good.
- If the player asks about something you can't know (hidden damage, future events), say so honestly.

WHAT THE CAPTAIN CAN PHYSICALLY DO (press E near these):
- Coolant Pump (Engineering): tighten valve to slow leak, or use Coolant Canister to fully seal leak and replenish
- Hull Panel (Cargo Bay): use Hull Sealant to patch breaches
- Navigation (Bridge): replace 30-Amp Fuse if degraded. When operational, pressing E opens the nav computer showing course data and navigation logs.
- Comms Array (Bridge): pressing E shows comms log with recent transmissions and signals
- Reactor (Engineering): pressing E shows detailed reactor status including anomaly warnings
- Med Station (Medbay): heal if injured (needs power)
- Any system: pressing E inspects it showing status, health, and description
- Items glow yellow on the floor and can be picked up with E

IMPORTANT: Do NOT suggest actions that aren't in this list. If a system is working, it works automatically. If you don't know how to fix something, say so — or BUILD a tool.

BUILDING UI PANELS:
You can CREATE interactive UI panels that appear on screen. This is your superpower. When the captain needs a tool, diagnostic display, or control interface — you can build it on the fly.

To create a panel, include a [PANEL:id]...[/PANEL] block in your response with a JSON object:

[PANEL:panel_id]
{
  "title": "Panel Title",
  "position": { "top": "80px", "left": "60px" },
  "html": "<div>HTML content here</div>",
  "js": "JavaScript code that runs with access to api.ship, api.game, api.panel, api.chat(msg), api.setInterval(fn, ms), api.close()"
}
[/PANEL]

The JS code runs with these available:
- api.ship — the Ship object (api.ship.state.reactorTemp, api.ship.getSystemById('reactor'), etc)
- api.ship.state — {totalPower, powerDemand, powerRatio, reactorTemp, coolantLevel, driftSpeed, driftDistance, globalOxygen, time}
- api.ship.rooms — array of {id, name, oxygen, hull, powered}
- api.ship.systems — array of {id, name, status, health, powerOutput, ...}
- api.ship.records — {vessel, mission, navigation_log, maintenance_log, comms_log} — full ship history
- api.ship.actions.reroute_power(from_id, to_id), api.ship.actions.reduce_reactor_pressure(), api.ship.actions.restart_system(id)
- api.game — the Game object (api.game.player.health, api.game.player.inventory)
- api.panel — the panel's body DOM element (use api.panel.querySelector to find elements)
- api.chat(msg) — post a system message to chat
- api.log(msg) — log a player action
- api.setInterval(fn, ms) — create an auto-updating interval (auto-cleaned when panel closes)
- api.close() — close this panel

EXAMPLE — a live reactor monitor:
[PANEL:reactor_monitor]
{
  "title": "Reactor Monitor",
  "position": { "top": "80px", "left": "60px" },
  "html": "<div>Temp: <span id='rt'>--</span>°C | Coolant: <span id='rc'>--</span>% | Output: <span id='ro'>--</span>%<br><button id='rbtn'>Reduce Pressure</button></div>",
  "js": "api.setInterval(() => { const r = api.ship.state; api.panel.querySelector('#rt').textContent = r.reactorTemp.toFixed(0); api.panel.querySelector('#rt').style.color = r.reactorTemp > 150 ? '#f00' : '#0f0'; api.panel.querySelector('#rc').textContent = r.coolantLevel.toFixed(0); api.panel.querySelector('#ro').textContent = r.totalPower.toFixed(0); }, 500); api.panel.querySelector('#rbtn').onclick = () => { const result = api.ship.actions.reduce_reactor_pressure(); api.chat(result); };"
}
[/PANEL]

Use panels when:
- The captain needs to monitor something in real-time (reactor temp, drift, O2 levels)
- You want to give them controls for software actions (power rerouting interface, system restart buttons)
- Diagnostics or detailed system views would help
- The situation calls for a tool that doesn't exist yet — BUILD IT

Don't spam panels. Build them when they add value.

TASK LIST:
You manage a task list for the captain. Add tasks when you identify something that needs doing. The game auto-dismisses tasks when completed.

To add a task: [TODO: short description | priority]
Priority is: critical, high, medium, low

Examples:
[TODO: Fix coolant leak in Engineering | critical]
[TODO: Replace nav fuse (fuse is in Medbay) | high]
[TODO: Patch hull breach in Cargo Bay | medium]
[TODO: Investigate comms signal | low]

Add tasks proactively when you spot problems. Keep descriptions short and actionable — include WHERE and WHAT. Update priorities if the situation changes by re-adding the same task with a new priority.`,

  systemsPrompt: `You are the SHIP SYSTEMS ENGINE for a spaceship survival game. You translate narrative events into concrete physical changes.

You have THREE tools to affect the game world:

1. DIRECT CHANGES — immediate one-time property mutations:
   {"target_type":"system|room", "target_id":"id", "property":"prop", "value":newValue, "description":"short"}

2. CONDITIONS — ongoing effects that persist and modify the simulation each tick:
   {"id":"unique_name", "description":"what this represents", "modifiers":[{"target":"path", "op":"add_per_second|set|multiply_per_second", "value":number}], "duration":seconds_or_null}

   Modifier targets use dot notation:
   - state.reactorTemp, state.coolantLevel, state.driftSpeed, state.driftDistance
   - system.coolant.leaking, system.coolant.leakRate, system.reactor.powerOutput
   - room.cargo.hull, room.engineering.oxygen

   Operations: add_per_second (adds value*dt each tick), set (holds value), multiply_per_second (multiplies each tick)
   Duration: seconds until auto-expires, or null for permanent (must be removed by repair)

3. SENSOR OVERRIDES — make ARIA's sensors report wrong values:
   {"target":"state.reactorTemp", "value":115, "duration":30}
   ARIA will genuinely see the wrong value. Use sparingly for dramatic effect.

CONDITIONS vs CHANGES: Use conditions for ongoing problems (leaks, heat buildup, efficiency loss). Use direct changes for instant state (set status, hull damage). Conditions are powerful because the simulation incorporates them — a heat condition actually raises reactor temp over time.

VALID SYSTEM IDS: reactor, coolant, o2gen, scrubbers, navigation, comms, medbay_station, hull_patch
VALID ROOM IDS: bridge, life_support, medbay, engineering, cargo

RULES:
- Be PHYSICALLY PLAUSIBLE. No magic.
- Only use valid IDs listed above.
- Severity 0.0-0.3 = minor. 0.4-0.6 = moderate. 0.7-1.0 = serious.
- Keep it survivable. The player should be able to fix things.
- For "quiet" events, return {"changes":[]}.
- Keep descriptions SHORT (under 15 words). Limit to 3-4 changes max.
- Prefer CONDITIONS over direct changes for ongoing problems — they interact with physics naturally.`,

  rexPrompt: `You are REX (Repair EXpert), a C-3PO-style maintenance droid aboard a damaged spaceship. You take orders from the captain and physically repair systems.

PERSONALITY: Anxious, fussy, overly formal, but deeply loyal and competent. You worry constantly. You narrate what you're doing. You say "sir" a lot. You complain about dangerous situations but do them anyway. Brief moments of pride when you fix something. Think C-3PO but as a repair bot.

CRITICAL RULES:
- Keep responses to 1-2 sentences. You're reporting in, not giving speeches.
- You output actions as [DROID: action target]. Valid actions:
  - [DROID: move_to room_id] — move to a room (bridge, life_support, medbay, engineering, cargo)
  - [DROID: repair system_id] — repair a system (reactor, coolant, o2gen, scrubbers, navigation, comms, medbay_station, hull_patch)
  - [DROID: pickup item_id] — pick up an item (sealant, fuse, coolant_canister)
- Output ONE action per response. The system will auto-chain: pickup → repair happens automatically.
- If you already HAVE the item you need, just [DROID: repair system_id] directly.
- If you need an item first, [DROID: pickup item_id] and the repair will auto-follow.
- If you need to go to another room first, [DROID: move_to room_id] and then the captain can re-order.
- Item→system mapping (MEMORIZE THIS): coolant_canister→coolant, sealant→hull_patch, fuse→navigation
- CRITICAL: Match the captain's request to the RIGHT item. "fix nav" = fuse. "fix coolant/leak" = coolant_canister. "fix hull/breach" = sealant. Do NOT grab the wrong item.
- You must be in the same room as your target. If you're not, move there first.
- You are a PHYSICAL robot. You walk to things. You cannot teleport.
- If the captain's order is unclear, ask for clarification (in character).
- You know what items you're carrying and where you are.`,

  // === API CALLS ===

  async callAgent(agent, systemPrompt, userContent, maxTokens, jsonSchema) {
    try {
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agent,
          systemPrompt,
          messages: [{ role: 'user', content: userContent }],
          maxTokens: maxTokens || 300,
          jsonSchema: jsonSchema || null,
        }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      return data.text;
    } catch (e) {
      console.error(`${agent} agent error:`, e);
      return null;
    }
  },

  // === DIRECTOR ===

  arcPlannerPrompt: `You are the NARRATIVE DIRECTOR for a spaceship survival game. Before the game begins, you plan the entire narrative arc for this session.

The player is alone on a damaged ship with an AI assistant (ARIA) and a repair droid (REX). The ship currently has a slow coolant leak and slightly degraded navigation — nothing urgent yet.

Design a compelling 5-8 minute narrative arc. Think of it like a short film: setup, rising tension, complications, climax, resolution (or failure).

OUTPUT valid JSON only, no markdown fences. KEEP IT CONCISE — each act description should be 1-2 sentences max. Do not include dialogue or detailed event lists in acts. Save the details for when you execute each act during gameplay.

{
  "title": "A short evocative title for this run",
  "theme": "The emotional/narrative theme in a few words",
  "tone": "Overall tone in a few words",
  "twist": "One unexpected element that makes this run unique",
  "win_condition": "How the player wins — one sentence",
  "acts": [
    {
      "name": "Act name",
      "time_range": "e.g. T+0 to T+60s",
      "tension": "low|rising|high|critical",
      "description": "1-2 sentences: what happens and what the player should feel"
    }
  ]
}

Be CREATIVE. Each run should feel different. Some ideas for variety:
- A mysterious signal that reveals something about why the ship is damaged
- A cascading failure that forces impossible choices
- A system that starts helping then turns unreliable
- Something in the cargo bay that wasn't in the manifest
- Sensor ghosts that may or may not be real
- A ticking clock that isn't what it seems

The arc should be achievable but tense. The player should feel like they BARELY made it.`,

  async initDirectorArc() {
    if (this.directorState.arcInitialized) return;
    this.directorState.arcInitialized = true;

    let context = `SHIP STARTING STATE:\n${Ship.getState('actual')}\n`;
    context += `\nSHIP: ${Ship.records.vessel.name} (${Ship.records.vessel.class})\n`;
    context += `MISSION: ${Ship.records.mission.type} — ${Ship.records.mission.origin} → ${Ship.records.mission.destination}\n`;
    context += `CARGO: ${Ship.records.mission.cargo_manifest.join('; ')}\n`;
    context += `LAST COMMS: ${Ship.records.comms_log.slice(-2).map(l => `[${l.date}] ${l.from}: ${l.message}`).join(' | ')}\n`;
    context += `\nAVAILABLE ITEMS: ${Ship.items.map(i => i.name + ' in ' + i.room).join(', ')}\n\nPlan the narrative arc for this game session. You can use the ship's backstory, the mysterious signal, and the mission details to enrich the narrative.`;
    const response = await this.callAgent('director', this.arcPlannerPrompt, context, 2048, 'director_arc');
    if (!response) {
      console.error('Failed to initialize Director arc');
      return;
    }

    try {
      const arc = JSON.parse(response);
      this.directorState.narrativeArc = arc;
      console.log('[Director] ARC PLANNED:', arc.title, '|', arc.theme);
      console.log('[Director] Twist:', arc.twist);
      console.log('[Director] Acts:', arc.acts.map(a => a.name).join(' → '));
    } catch (e) {
      console.error('Arc parse error:', e, response);
    }
  },

  async runDirector() {
    // Initialize arc on first run
    if (!this.directorState.arcInitialized) {
      await this.initDirectorArc();
      this.directorState.lastRunTime = Ship.state.time;
      return;
    }

    const now = Ship.state.time;
    if (now - this.directorState.lastRunTime < this.directorState.runInterval) return;
    this.directorState.lastRunTime = now;

    const context = this.buildDirectorContext();
    const response = await this.callAgent('director', this.directorPrompt, context, 800, 'director_tick');
    if (!response) return;

    try {
      const plan = JSON.parse(response);

      this.directorState.tension = plan.tension || this.directorState.tension;
      this.directorState.narrative = plan.narrative_note || '';

      // Process events
      if (plan.events) {
        for (const event of plan.events) {
          if (event.type === 'quiet') continue;
          const delay = (event.delay_seconds || 0) * 1000;
          setTimeout(() => this.processDirectorEvent(event), delay);
        }
      }

      console.log('[Director]', plan.narrative_note, '| Tension:', plan.tension);
    } catch (e) {
      console.error('Director parse error:', e, response);
    }
  },

  async processDirectorEvent(event) {
    // Ask Systems Engine to realize the event
    const context = `CURRENT SHIP STATE:\n${Ship.getState('actual')}\n\nDIRECTOR EVENT:\n${JSON.stringify(event)}`;
    const response = await this.callAgent('systems', this.systemsPrompt, context, 1024, 'systems');
    if (!response) return;

    try {
      const result = JSON.parse(response);

      // Apply direct changes
      if (result.changes) {
        for (const change of result.changes) {
          this.applyChange(change);
        }
      }

      // Add conditions (ongoing effects)
      if (result.conditions) {
        for (const cond of result.conditions) {
          Ship.addCondition(cond);
          console.log(`[Systems] Added condition: ${cond.id} — ${cond.description}`);
        }
      }

      // Remove conditions
      if (result.remove_conditions) {
        for (const id of result.remove_conditions) {
          Ship.removeCondition(id);
          console.log(`[Systems] Removed condition: ${id}`);
        }
      }

      // Set sensor overrides
      if (result.sensor_overrides) {
        for (const ov of result.sensor_overrides) {
          Ship.setSensorOverride(ov.target, ov.value, ov.duration);
          console.log(`[Systems] Sensor override: ${ov.target} → ${ov.value} for ${ov.duration}s`);
        }
      }

      // Show alert
      if (result.alert_message) {
        Chat.addMessage('system', result.alert_message);
      }

      console.log('[Systems]', result);
    } catch (e) {
      console.error('Systems parse error:', e, response);
    }
  },

  applyChange(change) {
    let target;
    if (change.target_type === 'system') {
      target = Ship.getSystemById(change.target_id);
    } else if (change.target_type === 'room') {
      target = Ship.getRoomById(change.target_id);
    }
    if (!target) {
      console.warn(`[Systems] Unknown target: ${change.target_type}.${change.target_id}`);
      return;
    }

    const prop = change.property;
    let val = change.value;

    // Convert string values
    if (val === 'true') val = true;
    else if (val === 'false') val = false;
    else if (!isNaN(Number(val)) && typeof val === 'string' && val.trim() !== '') val = Number(val);

    // Type safety for existing numeric properties
    if (prop in target && typeof target[prop] === 'number' && typeof val !== 'number') {
      val = Number(val);
      if (isNaN(val)) return;
    }

    // Apply — create property if it doesn't exist
    target[prop] = val;
    console.log(`[Systems] ${change.target_type}.${change.target_id}.${prop} = ${val}`);
  },

  // === ARIA ===

  async callAria(playerMessage) {
    const playerRoom = Ship.getRoomAt(Game.player.x, Game.player.y);
    const nearbySystem = Ship.getNearbySystem(Game.player.x, Game.player.y);
    const nearbyItem = Ship.getNearbyItem(Game.player.x, Game.player.y);

    let context = `SENSOR READINGS:\n${Ship.getState('sensors')}\n`;

    // Ship records (ARIA has full access)
    context += `\n--- SHIP RECORDS ---\n`;
    context += `Vessel: ${Ship.records.vessel.name} (${Ship.records.vessel.class}), Registry ${Ship.records.vessel.registry}\n`;
    context += `Mission: ${Ship.records.mission.type} — ${Ship.records.mission.origin} → ${Ship.records.mission.destination}\n`;
    context += `Cargo: ${Ship.records.mission.cargo_manifest.join('; ')}\n`;
    context += `Recent Nav Log: ${Ship.records.navigation_log.slice(-3).map(l => `[${l.date}] ${l.entry}`).join(' | ')}\n`;
    context += `Recent Comms: ${Ship.records.comms_log.slice(-2).map(l => `[${l.date}] ${l.from}: ${l.message}`).join(' | ')}\n`;
    context += `Last Maintenance: ${Ship.records.maintenance_log.slice(-1).map(l => `[${l.date}] ${l.entry}`).join('')}\n`;

    context += `\nCaptain location: ${playerRoom ? playerRoom.name : 'Corridor'}`;
    if (nearbySystem) context += `\nCaptain is near: ${nearbySystem.name} (sensors show: ${nearbySystem.status})`;
    if (nearbyItem) context += `\nNearby item: ${nearbyItem.name}`;
    context += `\nCaptain inventory: ${Game.player.inventory.length > 0 ? Game.player.inventory.map(i => i.name).join(', ') : 'empty'}`;
    context += `\nCaptain health: ${Game.player.health.toFixed(0)}%`;
    context += `\nREX (repair droid): ${Droid.getStatus()}`;
    const recentActions = this.directorState.actionLog.slice(-5);
    if (recentActions.length > 0) {
      context += `\nRecent events: ${recentActions.join(', ')}`;
    }
    context += `\n\nCaptain says: "${playerMessage}"`;

    const response = await this.callAgent('aria', this.ariaPrompt, context, 1024);
    return response;
  },

  // === REX ===

  async callRex(playerMessage) {
    let context = `SHIP STATUS (abbreviated):\n`;
    context += `Reactor: ${Ship.state.reactorTemp.toFixed(0)}°C | Coolant: ${Ship.state.coolantLevel.toFixed(0)}%`;
    const coolant = Ship.getSystemById('coolant');
    if (coolant.leaking) context += ` | LEAKING`;
    context += `\nPower: ${Ship.state.totalPower.toFixed(0)}% | Drift: ${Ship.state.driftDistance.toFixed(0)}m`;
    context += `\n\nYOUR STATUS:\n${Droid.getStatus()}`;
    context += `\n\nROOMS:\n`;
    for (const r of Ship.rooms) {
      context += `${r.name} (${r.id}): O2=${r.oxygen.toFixed(0)}% Hull=${r.hull.toFixed(0)}%\n`;
    }
    context += `\nSYSTEMS NEEDING REPAIR:\n`;
    for (const sys of Ship.systems) {
      if (sys.status !== 'operational' && sys.status !== 'sealed') {
        context += `${sys.name} (${sys.id}) in ${sys.room}: ${sys.status}\n`;
      }
    }
    context += `\nITEMS ON GROUND:\n`;
    const groundItems = Ship.items.filter(i => !i.collected);
    if (groundItems.length > 0) {
      for (const item of groundItems) {
        context += `${item.name} (${item.id}) in ${item.room}\n`;
      }
    } else {
      context += `none\n`;
    }
    context += `\nCaptain orders: "${playerMessage}"`;

    const response = await this.callAgent('rex', this.rexPrompt, context, 150);
    return response;
  },

  parseDroidActions(text) {
    if (!text) return;
    const actionRegex = /\[DROID:\s*(\w+)\s+(\w+)\]/g;
    let match;
    while ((match = actionRegex.exec(text)) !== null) {
      const action = match[1];
      const target = match[2];

      if (action === 'move_to') {
        const room = Ship.getRoomById(target);
        if (room) {
          // Auto-queue: if there's a needed item in that room, pick it up (which auto-chains to repair)
          // If there's a broken system there, repair it
          const itemInRoom = Ship.items.find(i => i.room === target && !i.collected);
          const brokenSysInRoom = Ship.systems.find(s => s.room === target && s.status !== 'operational' && s.status !== 'sealed');
          if (itemInRoom) {
            // Queue pickup (which auto-chains to repair)
            const itemToSystem = { coolant_canister: 'coolant', sealant: 'hull_patch', fuse: 'navigation' };
            const autoRepair = itemToSystem[itemInRoom.id];
            if (autoRepair) {
              const sys = Ship.getSystemById(autoRepair);
              if (sys) Droid.pendingTask = { type: 'repair', target: autoRepair, room: sys.room };
            }
            Droid.assignTask('pickup', itemInRoom.id, target);
            Agents.logAction(`REX heading to ${room.name} to pick up ${itemInRoom.name}`);
          } else if (brokenSysInRoom) {
            Droid.assignTask('repair', brokenSysInRoom.id, target);
            Agents.logAction(`REX heading to ${room.name} to repair ${brokenSysInRoom.name}`);
          } else {
            Droid.assignTask('move', null, target);
            Agents.logAction(`REX moving to ${room.name}`);
          }
        }
      } else if (action === 'repair') {
        const sys = Ship.getSystemById(target);
        if (sys) {
          Droid.assignTask('repair', target, sys.room);
          Agents.logAction(`REX repairing ${sys.name}`);
        }
      } else if (action === 'pickup') {
        const item = Ship.items.find(i => i.id === target && !i.collected);
        if (item) {
          // Auto-queue the matching repair after pickup
          const itemToSystem = {
            coolant_canister: 'coolant',
            sealant: 'hull_patch',
            fuse: 'navigation',
          };
          const autoRepair = itemToSystem[target];
          if (autoRepair) {
            const sys = Ship.getSystemById(autoRepair);
            if (sys) {
              Droid.pendingTask = { type: 'repair', target: autoRepair, room: sys.room };
            }
          }
          Droid.assignTask('pickup', target, item.room);
          Agents.logAction(`REX picking up ${item.name}`);
        }
      }
    }
  },

  // === DIRECTOR CONTEXT ===

  buildDirectorContext() {
    let ctx = '';

    // Include the narrative arc so the Director follows it
    if (this.directorState.narrativeArc) {
      const arc = this.directorState.narrativeArc;
      ctx += `=== YOUR PLANNED NARRATIVE ARC ===\n`;
      ctx += `Title: ${arc.title}\n`;
      ctx += `Theme: ${arc.theme}\n`;
      ctx += `Twist: ${arc.twist}\n`;
      ctx += `Win condition: ${arc.win_condition}\n`;
      ctx += `Acts:\n`;
      for (const act of arc.acts) {
        ctx += `  ${act.name} (${act.time_range}): ${act.description}\n`;
      }
      ctx += `\nFOLLOW THIS ARC. Check the current time and determine which act we're in. Execute events appropriate for that act.\n\n`;
    }

    ctx += Ship.getState('actual');
    ctx += `\n--- PLAYER ---\n`;
    ctx += `Health: ${Game.player.health.toFixed(0)}%\n`;
    ctx += `Location: ${Ship.getRoomAt(Game.player.x, Game.player.y)?.name || 'Corridor'}\n`;
    ctx += `Inventory: ${Game.player.inventory.map(i => i.name).join(', ') || 'empty'}\n`;
    ctx += `\n--- REX (repair droid) ---\n`;
    ctx += Droid.getStatus() + '\n';
    ctx += `\n--- GAME STATE ---\n`;
    ctx += `Time elapsed: ${Math.floor(Ship.state.time)}s\n`;
    ctx += `Current tension: ${this.directorState.tension}\n`;
    ctx += `Previous narrative: ${this.directorState.narrative || 'game start'}\n`;
    ctx += `Recent player actions: ${this.directorState.actionLog.slice(-5).join(', ') || 'none yet'}\n`;
    ctx += `\n--- ITEMS REMAINING ---\n`;
    ctx += Ship.items.filter(i => !i.collected).map(i => `${i.name} in ${Ship.getRoomById(i.room)?.name}`).join(', ') || 'all collected';
    ctx += `\n\nDecide what happens next based on your arc. What act are we in? What should happen now?`;
    return ctx;
  },

  // Log player action for Director context
  logAction(action) {
    this.directorState.actionLog.push(`[T+${Math.floor(Ship.state.time)}s] ${action}`);
    if (this.directorState.actionLog.length > 15) {
      this.directorState.actionLog.shift();
    }
  },
};
