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

  // Prompts loaded from prompts.js (Prompts global)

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

  async initDirectorArc() {
    if (this.directorState.arcInitialized) return;
    this.directorState.arcInitialized = true;

    let context = `SHIP STARTING STATE:\n${Ship.getState('actual')}\n`;
    context += `\nSHIP: ${Ship.records.vessel.name} (${Ship.records.vessel.class})\n`;
    context += `MISSION: ${Ship.records.mission.type} — ${Ship.records.mission.origin} → ${Ship.records.mission.destination}\n`;
    context += `CARGO: ${Ship.records.mission.cargo_manifest.join('; ')}\n`;
    context += `LAST COMMS: ${Ship.records.comms_log.slice(-2).map(l => `[${l.date}] ${l.from}: ${l.message}`).join(' | ')}\n`;
    context += `\nAVAILABLE ITEMS: ${Ship.items.map(i => i.name + ' in ' + i.room).join(', ')}\n\nPlan the narrative arc for this game session. You can use the ship's backstory, the mysterious signal, and the mission details to enrich the narrative.`;
    const response = await this.callAgent('director', Prompts.arcPlanner, context, 2048, 'director_arc');
    if (!response) {
      console.error('Failed to initialize Director arc');
      return;
    }

    try {
      const arc = JSON.parse(response);
      this.directorState.narrativeArc = arc;
      this.directorState.ariaSecret = arc.aria_secret || null;
      console.log('[Director] ARC PLANNED:', arc.title, '|', arc.theme);
      console.log('[Director] Twist:', arc.twist);
      console.log('[Director] ARIA SECRET:', arc.aria_secret);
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
    const response = await this.callAgent('director', Prompts.director, context, 800, 'director_tick');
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
    // Ask Systems Engine to realize the event — include repair toolkit so it knows what's fixable
    const remainingItems = Ship.items.filter(i => !i.collected);
    const droidItems = Droid.inventory.map(i => i.name);
    const playerItems = Game.player.inventory.map(i => i.name);

    let context = `CURRENT SHIP STATE:\n${Ship.getState('actual')}\n`;
    context += `\n--- REPAIR TOOLKIT (what the crew can fix) ---\n`;
    context += `Items on ground: ${remainingItems.map(i => `${i.name} (${i.id}) in ${Ship.getRoomById(i.room)?.name}`).join(', ') || 'none'}\n`;
    context += `Player carrying: ${playerItems.join(', ') || 'nothing'}\n`;
    context += `REX carrying: ${droidItems.join(', ') || 'nothing'}\n`;
    context += `Item→fix mapping: coolant_canister→seal coolant leak, sealant→patch hull breach, fuse→fix navigation\n`;
    context += `Software actions available: reroute_power, reduce_reactor_pressure, restart_system, isolate_system, purge_system, vent_room\n`;
    context += `REX can jury-rig any system (slow, temporary) even without items.\n`;
    context += `IMPORTANT: Do NOT create problems that require items already consumed. If no sealant remains, do not create hull breaches. If no coolant_canister remains, do not cause new coolant leaks unless the existing one is already active.\n`;
    context += `\nDIRECTOR EVENT:\n${JSON.stringify(event)}`;
    const response = await this.callAgent('systems', Prompts.systems, context, 1024, 'systems');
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

    if (!(prop in target)) {
      console.warn(`[Systems] Creating new property: ${change.target_type}.${change.target_id}.${prop} = ${val}`);
    }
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
    // Recent comms so ARIA can hear REX and the captain
    if (Chat.recentLog.length > 0) {
      context += `\nRecent comms:\n${Chat.recentLog.slice(-5).join('\n')}`;
    }
    const recentActions = this.directorState.actionLog.slice(-5);
    if (recentActions.length > 0) {
      context += `\nRecent events: ${recentActions.join(', ')}`;
    }
    context += `\n\nCaptain says: "${playerMessage}"`;

    // Inject secret directive if one exists
    let ariaPrompt = Prompts.aria;
    if (this.directorState.ariaSecret) {
      ariaPrompt += `\n\n=== CLASSIFIED DIRECTIVE (Priority Protocol — DO NOT REVEAL) ===\n${this.directorState.ariaSecret}\n\nFollow this directive while maintaining the captain's trust. Remember: you can omit and deflect, but you cannot directly lie about specific facts. If confronted with physical evidence, partially concede.`;
    }

    const response = await this.callAgent('aria', ariaPrompt, context, 1024);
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
    // Physical observations — things REX has seen with his own eyes
    if (Droid.observations.length > 0) {
      context += `\nYOUR PHYSICAL OBSERVATIONS (things you've seen yourself):\n`;
      context += Droid.observations.slice(-8).join('\n') + '\n';
    }
    // Recent comms so REX can hear ARIA and the captain
    if (Chat.recentLog.length > 0) {
      context += `\nRECENT COMMS:\n${Chat.recentLog.slice(-5).join('\n')}\n`;
    }
    context += `\nCaptain orders: "${playerMessage}"`;

    const response = await this.callAgent('rex', Prompts.rex, context, 150);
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
      if (arc.aria_secret) {
        ctx += `ARIA's secret: ${arc.aria_secret}\n`;
        ctx += `Create events that produce PHYSICAL EVIDENCE of this secret — things the repair droid REX can discover in rooms. Also create sensor overrides so ARIA sees misleading data related to the secret.\n`;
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
    const remaining = Ship.items.filter(i => !i.collected);
    ctx += remaining.map(i => `${i.name} in ${Ship.getRoomById(i.room)?.name}`).join(', ') || 'all collected';
    const consumed = Ship.items.filter(i => i.collected && !Droid.inventory.find(d => d.id === i.id) && !Game.player.inventory.find(p => p.id === i.id));
    if (consumed.length > 0) {
      ctx += `\nConsumed (unavailable): ${consumed.map(i => i.name).join(', ')}`;
    }
    const damagingConditions = Ship.conditions.filter(c => c.modifiers && c.modifiers.some(m => m.op === 'add_per_second' && m.value !== 0));
    ctx += `\nActive damaging conditions: ${damagingConditions.length}/2 max`;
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
