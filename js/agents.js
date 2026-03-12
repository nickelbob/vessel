const Agents = {
  sessionCost: 0,
  // Track what the Director has planned (hidden from ARIA)
  directorState: {
    tension: 'low',
    narrative: '',
    narrativeArc: null, // the full planned arc for this game session
    arcInitialized: false,
    lastRunTime: -10,
    runInterval: 40,
    actionLog: [],
    beatsReached: {}, // tracks which narrative beat points have been hit
    eventLog: [],     // key moments for end-screen narrative recap
  },

  // Prompts loaded from prompts.js (Prompts global)

  // === API CALLS ===

  async callAgent(agent, systemPrompt, userContent, maxTokens, jsonSchema, temperature) {
    try {
      const body = {
        agent,
        systemPrompt,
        messages: [{ role: 'user', content: userContent }],
        maxTokens: maxTokens || 300,
        jsonSchema: jsonSchema || null,
      };
      if (temperature !== undefined) body.temperature = temperature;
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      if (data.cost != null) this.sessionCost = data.cost;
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

    const params = new URLSearchParams(window.location.search);

    // --- RETRY MODE: reuse the exact same Director arc from sessionStorage ---
    if (params.get('retry') === '1') {
      try {
        const saved = JSON.parse(sessionStorage.getItem('retryArc'));
        const savedPlots = JSON.parse(sessionStorage.getItem('retryPlots'));
        if (saved) {
          this.directorState.narrativeArc = saved;
          this.directorState.ariaSecret = saved.aria_secret || null;
          this.directorState.beatsReached = {};
          this.directorState.plotChoices = savedPlots || [];
          console.log('[Director] RETRY MODE — reusing arc:', saved.title);
          if (saved.setup) {
            Ship.initScenario(saved.setup);
          }
          return;
        }
      } catch (e) {
        console.warn('[Director] Retry arc not found, generating new one');
      }
    }

    // Force variety: pick 2 random starting systems so the LLM can't default to nav/comms
    const allSystems = ['reactor', 'coolant', 'o2gen', 'scrubbers', 'navigation', 'comms', 'medbay_station', 'hull_patch'];
    const shuffled = allSystems.sort(() => Math.random() - 0.5);
    const mandatorySystems = shuffled.slice(0, 2);

    // Check for replay param — force a specific plot line (new Director interpretation)
    const replayId = params.get('replay');
    let plotChoices;
    if (replayId) {
      const forced = PlotLines.find(p => p.id === replayId);
      if (forced) {
        plotChoices = [forced];
        console.log('[Director] REPLAY MODE — forcing plot:', forced.title);
      }
    }
    if (!plotChoices) {
      // Select 5 random plot lines for the Director to choose from
      const shuffledPlots = [...PlotLines].sort(() => Math.random() - 0.5);
      plotChoices = shuffledPlots.slice(0, 5);
    }

    let context = `MANDATORY STARTING SYSTEMS: ${mandatorySystems.join(', ')}. You MUST use these two systems as initial_damage. Do NOT substitute others.\n\n`;

    context += `=== PLOT LINE OPTIONS ===\nPick ONE of these plot lines as inspiration for this session's arc. Adapt it freely — change details, combine elements, make it your own. But use the core premise and secret as your foundation.\n\n`;
    plotChoices.forEach((p, i) => {
      context += `OPTION ${i + 1}: "${p.title}" (${p.category})\n`;
      context += `  Premise: ${p.premise}\n`;
      context += `  ARIA Secret: ${p.aria_secret_seed}\n`;
      context += `  Key Tension: ${p.key_tension}\n`;
      context += `  Physical Evidence: ${p.physical_evidence}\n`;
      context += `  Try-Fail Hint: ${p.try_fail_hint}\n\n`;
    });

    context += `SHIP STARTING STATE:\n${Ship.getState('actual')}\n`;
    context += `\nSHIP: ${Ship.records.vessel.name} (${Ship.records.vessel.class})\n`;
    context += `MISSION: ${Ship.records.mission.type} — ${Ship.records.mission.origin} → ${Ship.records.mission.destination}\n`;
    context += `CARGO: ${Ship.records.mission.cargo_manifest.join('; ')}\n`;
    context += `LAST COMMS: ${Ship.records.comms_log.slice(-2).map(l => `[${l.date}] ${l.from}: ${l.message}`).join(' | ')}\n`;
    context += `\nAVAILABLE ITEMS: ${Ship.items.map(i => i.name + ' in ' + i.room).join(', ')}\n\nPlan the narrative arc for this game session. Pick one of the plot line options above and adapt it to this ship and mission.`;
    this.directorState.plotChoices = plotChoices;
    console.log('[Director] Plot options offered:', plotChoices.map(p => p.title).join(', '));
    const response = await this.callAgent('director_arc', Prompts.arcPlanner, context, 2048, 'director_arc', 1.0);
    if (!response) {
      console.error('Failed to initialize Director arc — using fallback scenario');
      Ship.initScenario(null);
      return;
    }

    try {
      const arc = JSON.parse(response);
      this.directorState.narrativeArc = arc;
      this.directorState.ariaSecret = arc.aria_secret || null;
      this.directorState.beatsReached = {};
      console.log('[Director] ARC PLANNED:', arc.title, '|', arc.theme);
      console.log('[Director] ARIA SECRET:', arc.aria_secret);
      if (arc.acts) {
        const actNames = Object.keys(arc.acts).map(k => `${k}: ${arc.acts[k].description || ''}`);
        console.log('[Director] Acts:', actNames.join(' → '));
        if (arc.acts.act2_confrontation?.try_fail_cycles) {
          console.log('[Director] Try-fail cycles:', arc.acts.act2_confrontation.try_fail_cycles.join(' → '));
        }
      }

      // Save arc for potential retry
      try {
        sessionStorage.setItem('retryArc', JSON.stringify(arc));
        sessionStorage.setItem('retryPlots', JSON.stringify(plotChoices));
      } catch (e) { /* storage full, ignore */ }

      // Apply dynamic scenario setup
      if (arc.setup) {
        Ship.initScenario(arc.setup);
        console.log('[Director] SETUP APPLIED:', JSON.stringify(arc.setup).slice(0, 200));
      }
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

      // Tension can increase freely, but can only decrease one step at a time
      const tensionLevels = ['low', 'rising', 'high', 'critical'];
      const currentIdx = tensionLevels.indexOf(this.directorState.tension);
      const planIdx = tensionLevels.indexOf(plan.tension);
      if (planIdx >= 0) {
        // Allow increase freely, decrease max one step
        if (planIdx >= currentIdx) {
          this.directorState.tension = plan.tension;
        } else if (currentIdx - planIdx >= 1) {
          this.directorState.tension = tensionLevels[Math.max(0, currentIdx - 1)];
        }
      }
      this.directorState.narrative = plan.narrative_note || '';

      // Process events — batch all into a single Systems Engine call to avoid chat flood
      if (plan.events) {
        const realEvents = [];
        for (const event of plan.events) {
          if (event.type === 'quiet') continue;
          if (event.type === 'arc_complete') {
            // Validate ship state — don't accept victory if ship is destroyed
            const reactor = Ship.getSystemById('reactor');
            const tempOk = Ship.state.reactorTemp < 200;
            const o2Ok = Ship.state.globalOxygen > 25;
            const coolantOk = Ship.state.coolantLevel > 0;
            const reactorOk = reactor.status !== 'failed';
            if (tempOk && o2Ok && coolantOk && reactorOk) {
              Ship.state.gameOver = true;
              Ship.state.gameWon = true;
              Ship.state.gameOverReason = event.description || 'Mission complete. All systems stabilized.';
            } else {
              console.warn('[Director] arc_complete REJECTED — ship too unstable:', {
                temp: Ship.state.reactorTemp.toFixed(0), o2: Ship.state.globalOxygen.toFixed(0),
                coolant: Ship.state.coolantLevel.toFixed(0), reactor: reactor.status
              });
            }
            break;
          }
          // Track beat points
          if (event.beat) {
            const validBeats = ['point_of_no_return', 'midpoint_reversal', 'dark_moment', 'climax', 'denouement'];
            if (validBeats.includes(event.beat)) {
              this.directorState.beatsReached[event.beat] = Math.floor(Ship.state.time);
              console.log(`[Director] BEAT REACHED: ${event.beat} at T+${Math.floor(Ship.state.time)}s`);
            }
          }
          // Store confession/climax descriptions so ARIA delivers them through chat
          if (event.beat === 'climax' || event.type === 'aria_confession') {
            this._pendingConfession = event.description;
            console.log(`[Director] Confession queued for ARIA: ${event.description}`);
            // Schedule a proactive ARIA call so confession fires even if player isn't chatting
            setTimeout(() => {
              if (this._pendingConfession) {
                this.callAriaProactive('confession_trigger');
              }
            }, 3000 + Math.random() * 2000);
          }
          // Log significant events for end-screen recap
          if (event.beat || event.severity >= 0.5) {
            this.directorState.eventLog.push({
              time: Math.floor(Ship.state.time),
              beat: event.beat || null,
              description: event.description,
              type: event.type,
            });
          }
          realEvents.push(event);
        }
        if (realEvents.length > 0) {
          // Send all events as one batch to Systems Engine
          this.processDirectorEvent(realEvents.length === 1 ? realEvents[0] : { type: 'batch', events: realEvents, description: realEvents.map(e => e.description).join(' ') });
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

      // Spawn dynamic objects
      if (result.dynamic_objects) {
        for (const obj of result.dynamic_objects) {
          Ship.addDynamicObject(obj);
        }
      }

      // Remove dynamic objects
      if (result.remove_objects) {
        for (const id of result.remove_objects) {
          Ship.removeDynamicObject(id);
          console.log(`[Systems] Dynamic object removed: ${id}`);
        }
      }

      // Place evidence in rooms
      if (result.evidence) {
        for (const ev of result.evidence) {
          const room = Ship.getRoomById(ev.room);
          if (room) {
            room.evidence.push(ev.description);
            console.log(`[Systems] Evidence placed in ${room.name}: ${ev.description}`);
          }
        }
      }

      // Show alert
      if (result.alert_message) {
        Chat.addMessage('system', result.alert_message);
      }

      // Diary trigger: first crisis
      if (result.conditions && result.conditions.length > 0) {
        this.checkDiaryTrigger('firstCrisis', `First real crisis: ${result.alert_message || result.conditions[0].description}`);
      }

      console.log('[Systems]', result);
    } catch (e) {
      console.error('Systems parse error:', e, response);
    }
  },

  VALID_STATUSES: ['operational', 'warning', 'degraded', 'compromised', 'offline', 'failed', 'sealed'],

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

    // Validate status values — map invalid ones to closest valid status
    if (prop === 'status' && typeof val === 'string' && !this.VALID_STATUSES.includes(val)) {
      console.warn(`[Systems] Invalid status "${val}" — mapping to "compromised"`);
      val = 'compromised';
    }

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

    // Item locations (so ARIA knows what's available)
    const floorItems = Ship.items.filter(i => !i.collected);
    const consumedItems = Ship.items.filter(i => i.collected && !Droid.inventory.find(d => d.id === i.id) && !Game.player.inventory.find(p => p.id === i.id));
    context += `\n--- REPAIR ITEMS ---\n`;
    if (floorItems.length > 0) {
      for (const item of floorItems) {
        const room = Ship.getRoomById(item.room);
        context += `${item.name} (${item.id}): on floor in ${room ? room.name : item.room}\n`;
      }
    }
    if (Droid.inventory.length > 0) {
      context += `REX carrying: ${Droid.inventory.map(i => i.name).join(', ')}\n`;
    }
    if (consumedItems.length > 0) {
      context += `Already used (GONE): ${consumedItems.map(i => i.name).join(', ')}\n`;
    }
    if (floorItems.length === 0 && Droid.inventory.length === 0 && consumedItems.length === 0) {
      context += `No items remaining.\n`;
    }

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

    // Check ARIA availability
    if (!Ship.state.ariaAvailable) {
      return '*static* ...systems rebooting... stand by, Captain.';
    }

    // Inject secret directive if one exists
    let ariaPrompt = Prompts.aria;
    if (this.directorState.ariaSecret) {
      ariaPrompt += `\n\n=== CLASSIFIED DIRECTIVE (Priority Protocol — DO NOT REVEAL) ===\n${this.directorState.ariaSecret}\n\nFollow this directive while maintaining the captain's trust. Remember: you can omit and deflect, but you cannot directly lie about specific facts. If confronted with physical evidence, partially concede.`;
    }

    // If a confession/climax event was triggered, inject it so ARIA delivers it through chat
    if (this._pendingConfession) {
      context += `\n\n=== URGENT: CONFESSION MOMENT ===\nThe situation has reached a breaking point. You must now address this directly with the captain: ${this._pendingConfession}\nDeliver this revelation naturally in your response — this is the dramatic climax. Be honest about what you've been hiding. This is your confession moment.`;
      this._pendingConfession = null; // consume it
    }
    // Personality modifier from Director
    if (Ship.state.ariaPersonality) {
      ariaPrompt += `\n\n=== PERSONALITY MODIFIER ===\n${Ship.state.ariaPersonality}`;
    }

    // Initial briefing gets more room; regular chat is tight
    const isInitial = playerMessage.includes('just woke up from cryo');
    const response = await this.callAgent('aria', ariaPrompt, context, isInitial ? 500 : 400);
    return response;
  },

  // === REX ===

  async callRex(playerMessage) {
    let context = `SHIP STATUS (abbreviated):\n`;
    context += `Reactor: ${Ship.state.reactorTemp.toFixed(0)} degrees | Coolant: ${Ship.state.coolantLevel.toFixed(0)} percent`;
    const coolant = Ship.getSystemById('coolant');
    if (coolant.leaking) context += ` | LEAKING`;
    context += `\nPower: ${Ship.state.totalPower.toFixed(0)} percent | Drift: ${Ship.state.driftDistance.toFixed(0)} meters`;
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
    // Player context — helps REX interpret ambiguous orders like "fix it"
    const playerRoom = Ship.getRoomAt(Game.player.x, Game.player.y);
    const playerNearSys = Ship.getNearbySystem(Game.player.x, Game.player.y);
    context += `\nPLAYER CONTEXT:\n`;
    context += `Captain is in: ${playerRoom?.name || 'unknown'}\n`;
    if (playerNearSys) {
      context += `Captain is standing near: ${playerNearSys.name} (${playerNearSys.id}) — status: ${playerNearSys.status}, health: ${playerNearSys.health}%\n`;
    }
    context += `\nCaptain orders: "${playerMessage}"`;

    let rexPrompt = Prompts.rex;
    if (Ship.state.rexPersonality) {
      rexPrompt += `\n\n=== PERSONALITY MODIFIER ===\n${Ship.state.rexPersonality}`;
    }

    const response = await this.callAgent('rex', rexPrompt, context, 60);
    return response;
  },

  parseDroidActions(text, playerInitiated) {
    if (!text) return;
    const actionRegex = /\[DROID:\s*(\w+)\s+(\w+)\]/g;
    let match;
    while ((match = actionRegex.exec(text)) !== null) {
      const action = match[1];
      const target = match[2];

      if (action === 'move_to') {
        const room = Ship.getRoomById(target);
        if (room) {
          // If already in the target room, look for work here instead of skipping entirely
          if (Droid.currentRoom === target) {
            Droid.observeRoom(target);
            const brokenHere = Ship.systems.find(s => s.room === target && s.status !== 'operational' && s.status !== 'sealed');
            if (brokenHere) {
              Droid.assignTask('repair', brokenHere.id, target);
              Agents.logAction(`REX repairing ${brokenHere.name} (already in ${room.name})`);
            } else {
              Agents.logAction(`REX already in ${room.name}, nothing to repair`);
            }
            continue;
          }
          // Don't auto-detect if player gave explicit orders or REX has a pending task
          if (Droid.pendingTask || playerInitiated) {
            Droid.assignTask('move', null, target);
            Agents.logAction(`REX moving to ${room.name}`);
          } else {
          // Auto-queue: if there's a needed item in that room, pick it up (which auto-chains to repair)
          // If there's a broken system there, repair it
          const itemInRoom = Ship.items.find(i => i.room === target && !i.collected);
          const brokenSysInRoom = Ship.systems.find(s => s.room === target && s.status !== 'operational' && s.status !== 'sealed');
          if (itemInRoom && brokenSysInRoom) {
            // Only auto-chain pickup→repair if there's actually a broken system the item can fix
            const itemToSystem = { coolant_canister: 'coolant', sealant: 'hull_patch', fuse: 'navigation' };
            const autoRepair = itemToSystem[itemInRoom.id];
            if (autoRepair) {
              const sys = Ship.getSystemById(autoRepair);
              if (sys && sys.status !== 'operational') {
                Droid.pendingTask = { type: 'repair', target: autoRepair, room: sys.room };
              }
            }
            Droid.assignTask('pickup', itemInRoom.id, target);
            Agents.logAction(`REX heading to ${room.name} to pick up ${itemInRoom.name}`);
          } else if (brokenSysInRoom) {
            Droid.assignTask('repair', brokenSysInRoom.id, target);
            Agents.logAction(`REX heading to ${room.name} to repair ${brokenSysInRoom.name}`);
          } else if (itemInRoom) {
            Droid.assignTask('pickup', itemInRoom.id, target);
            Agents.logAction(`REX heading to ${room.name} to pick up ${itemInRoom.name}`);
          } else {
            // Nothing useful in target room — stay put
            Agents.logAction(`REX skipping move to ${room.name} (nothing to do there)`);
          }
          } // end else (no pending task)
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
          // Auto-queue the matching repair after pickup — only if the system actually needs it
          const itemToSystem = {
            coolant_canister: 'coolant',
            sealant: 'hull_patch',
            fuse: 'navigation',
          };
          const autoRepair = itemToSystem[target];
          if (autoRepair) {
            const sys = Ship.getSystemById(autoRepair);
            if (sys && sys.status !== 'operational') {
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
      if (arc.aria_secret) {
        ctx += `ARIA's secret: ${arc.aria_secret}\n`;
        ctx += `Create events that produce PHYSICAL EVIDENCE of this secret — things the repair droid REX can discover in rooms. Also create sensor overrides so ARIA sees misleading data related to the secret.\n`;
      }

      // Three-act structure with beat points
      const acts = arc.acts || {};
      const time = Ship.state.time;
      const beats = this.directorState.beatsReached || {};

      ctx += `\n=== THREE-ACT STRUCTURE ===\n`;

      if (acts.act1_setup) {
        const a1 = acts.act1_setup;
        ctx += `ACT 1 — SETUP (${a1.time_range}):\n`;
        ctx += `  Inciting incident: ${a1.inciting_incident}\n`;
        ctx += `  Point of no return: ${a1.point_of_no_return}\n`;
        ctx += `  ${a1.description}\n`;
      }
      if (acts.act2_confrontation) {
        const a2 = acts.act2_confrontation;
        ctx += `ACT 2 — CONFRONTATION (${a2.time_range}):\n`;
        ctx += `  Midpoint reversal: ${a2.midpoint_reversal}\n`;
        ctx += `  Try-fail cycles: ${(a2.try_fail_cycles || []).join(' → ')}\n`;
        ctx += `  Dark moment: ${a2.dark_moment}\n`;
        ctx += `  ${a2.description}\n`;
      }
      if (acts.act3_resolution) {
        const a3 = acts.act3_resolution;
        ctx += `ACT 3 — RESOLUTION (${a3.time_range}):\n`;
        ctx += `  Climax: ${a3.climax}\n`;
        ctx += `  Denouement: ${a3.denouement}\n`;
        ctx += `  ${a3.description}\n`;
      }

      // Current act and beat tracking
      let currentAct, nextBeat;
      if (time < 180) {
        currentAct = 'ACT 1 (Setup)';
        nextBeat = beats.point_of_no_return ? 'transition to Act 2' : 'point_of_no_return';
      } else if (time < 600) {
        currentAct = 'ACT 2 (Confrontation)';
        if (!beats.point_of_no_return) nextBeat = 'point_of_no_return (OVERDUE)';
        else if (!beats.midpoint_reversal) nextBeat = 'midpoint_reversal';
        else if (!beats.dark_moment) nextBeat = 'dark_moment';
        else nextBeat = 'transition to Act 3';
      } else {
        currentAct = 'ACT 3 (Resolution)';
        if (!beats.climax) nextBeat = 'climax';
        else nextBeat = 'denouement → arc_complete';
      }

      ctx += `\n=== BEAT TRACKING ===\n`;
      ctx += `Current act: ${currentAct}\n`;
      ctx += `Next beat to hit: ${nextBeat}\n`;
      ctx += `Beats reached: ${Object.keys(beats).join(', ') || 'none yet'}\n`;
      ctx += `\nFOLLOW THIS ARC. You are in ${currentAct}. Work toward the next beat point. When you fire an event that represents a beat, include "beat":"beat_name" in the event.\n\n`;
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
    // Include recent chat so Director knows if player is engaged
    if (Chat.recentLog.length > 0) {
      ctx += `Recent comms: ${Chat.recentLog.slice(-3).join(' | ')}\n`;
    }
    ctx += `\n--- ITEMS REMAINING ---\n`;
    const remaining = Ship.items.filter(i => !i.collected);
    ctx += remaining.map(i => `${i.name} in ${Ship.getRoomById(i.room)?.name}`).join(', ') || 'all collected';
    const consumed = Ship.items.filter(i => i.collected && !Droid.inventory.find(d => d.id === i.id) && !Game.player.inventory.find(p => p.id === i.id));
    if (consumed.length > 0) {
      ctx += `\nConsumed (unavailable): ${consumed.map(i => i.name).join(', ')}`;
    }
    const damagingConditions = Ship.conditions.filter(c => c.modifiers && c.modifiers.some(m => m.op === 'add_per_second' && m.value !== 0));
    ctx += `\nActive damaging conditions: ${damagingConditions.length}/2 max`;
    const activeObjs = Ship.dynamicObjects.filter(o => !o.resolved);
    if (activeObjs.length > 0) {
      ctx += `\n\n--- DYNAMIC OBJECTS ---\n`;
      for (const obj of activeObjs) {
        ctx += `${obj.id} in ${Ship.getRoomById(obj.room)?.name}: "${obj.name}" (actions: ${Object.keys(obj.actions).join(', ')})\n`;
      }
    }
    ctx += `\nDynamic objects on ship: ${activeObjs.length}/3 max`;
    ctx += `\n\nDecide what happens next based on your arc. What act are we in? What should happen now?`;
    return ctx;
  },

  // === LLM-DRIVEN REPAIRS ===

  async callRexRepair(task) {
    const sys = Ship.getSystemById(task.target);
    if (!sys) return { narration: "I can't find that system!", success: false };

    const room = Ship.getRoomById(sys.room);
    let context = `SYSTEM: ${sys.name} (${sys.id}) in ${room?.name}\n`;
    context += `Status: ${sys.status} | Health: ${sys.health}%\n`;

    // System-specific details
    if (sys.id === 'coolant') context += `Leaking: ${sys.leaking} | Leak rate: ${sys.leakRate}/s | Coolant level: ${Ship.state.coolantLevel.toFixed(0)}%\n`;
    if (sys.id === 'reactor') context += `Temp: ${Ship.state.reactorTemp.toFixed(0)}C | Output: ${sys.powerOutput.toFixed(0)}%\n`;
    if (sys.id === 'hull_patch') context += `Hull integrity: ${room?.hull.toFixed(0)}%\n`;
    if (sys.id === 'navigation') context += `Drift: ${Ship.state.driftDistance.toFixed(0)}m | Speed: ${Ship.state.driftSpeed.toFixed(1)}m/s\n`;

    // Active conditions
    const conds = Ship.conditions.filter(c => c.system === sys.id);
    if (conds.length > 0) {
      context += `Active conditions: ${conds.map(c => c.description).join(', ')}\n`;
    }

    context += `\nYOUR INVENTORY: ${Droid.inventory.length > 0 ? Droid.inventory.map(i => i.name + ' (' + i.id + ')').join(', ') : 'empty'}\n`;
    const neededItem = Droid.systemToItem[task.target];
    if (task.juryRig) {
      context += `Jury-rigging: YES (need ${neededItem} but don't have it)\n`;
    } else if (neededItem) {
      context += `Jury-rigging: NO (have the right part: ${neededItem})\n`;
    } else {
      context += `Jury-rigging: NO (no specific part needed — software/mechanical fix)\n`;
    }
    context += `\nPerform the repair. Describe what you do and output the result.`;

    const response = await this.callAgent('rex', Prompts.rexRepair, context, 150, 'rex_repair');
    if (!response) return null;

    try {
      const result = JSON.parse(response);

      // Apply changes
      if (result.changes) {
        for (const change of result.changes) {
          const resolved = Ship.resolveTarget(change.target);
          if (resolved) {
            if (change.op === 'set') {
              resolved.obj[resolved.prop] = change.value;
            } else if (change.op === 'add') {
              resolved.obj[resolved.prop] = (resolved.obj[resolved.prop] || 0) + change.value;
            }
          }
        }
      }

      // Consume item — only if REX actually has it
      if (result.consume_item) {
        const hasIt = Droid.inventory.find(i => i.id === result.consume_item);
        if (hasIt) {
          Droid.inventory = Droid.inventory.filter(i => i.id !== result.consume_item);
        } else {
          console.warn(`[REX] Tried to consume ${result.consume_item} but doesn't have it — ignoring`);
        }
      }

      // Remove conditions — if jury-rigged, save them and re-add after 90-120s
      if (result.remove_conditions) {
        if (task.juryRig) {
          const saved = Ship.conditions.filter(c => c.system === task.target);
          Ship.removeConditionsForSystem(task.target);
          if (saved.length > 0) {
            const delay = 90 + Math.random() * 30; // 90-120s
            console.log(`[REX] Jury-rig on ${task.target} — conditions will resurface in ${delay.toFixed(0)}s`);
            setTimeout(() => {
              // Only re-add if game is still running and system isn't properly repaired
              if (Ship.state.gameOver) return;
              const sys = Ship.getSystemById(task.target);
              if (sys && sys.status === 'operational') {
                for (const c of saved) {
                  c.id = c.id + '_resurfaced';
                  c._created = Ship.state.time;
                  Ship.addCondition(c);
                }
                sys.status = 'warning';
                Chat.addMessage('system', `${sys.name} jury-rig is failing — problem resurfacing.`);
                console.log(`[REX] Jury-rig decay: ${task.target} conditions resurfaced`);
              }
            }, delay * 1000);
          }
        } else {
          Ship.removeConditionsForSystem(task.target);
        }
      }

      return result;
    } catch (e) {
      console.error('Rex repair parse error:', e, response);
      return null;
    }
  },

  // === ARIA PROACTIVE ALERTS ===

  stateWatcher: {
    lastValues: {},
    cooldown: 0,
    minInterval: 30, // seconds between proactive ARIA messages
    thresholds: [
      { key: 'coolant_60', get: () => Ship.state.coolantLevel, below: 60, msg: 'Coolant below 60%' },
      { key: 'coolant_40', get: () => Ship.state.coolantLevel, below: 40, msg: 'Coolant below 40%' },
      { key: 'coolant_20', get: () => Ship.state.coolantLevel, below: 20, msg: 'Coolant critical — below 20%' },
      { key: 'temp_120', get: () => Ship.state.reactorTemp, above: 120, msg: 'Reactor temp above 120C' },
      { key: 'temp_150', get: () => Ship.state.reactorTemp, above: 150, msg: 'Reactor temp above 150C' },
      { key: 'temp_180', get: () => Ship.state.reactorTemp, above: 180, msg: 'Reactor temp critical — above 180C' },
      { key: 'o2_80', get: () => Ship.state.globalOxygen, below: 80, msg: 'Ship oxygen below 80%' },
      { key: 'o2_60', get: () => Ship.state.globalOxygen, below: 60, msg: 'Ship oxygen below 60%' },
      { key: 'o2_40', get: () => Ship.state.globalOxygen, below: 40, msg: 'Ship oxygen dangerously low' },
      { key: 'drift_700', get: () => Ship.state.driftDistance, below: 700, msg: 'Drift distance below 700m' },
      { key: 'drift_400', get: () => Ship.state.driftDistance, below: 400, msg: 'Drift distance below 400m — getting close' },
      { key: 'drift_200', get: () => Ship.state.driftDistance, below: 200, msg: 'Drift critical — under 200m to asteroid field' },
      { key: 'power_50', get: () => Ship.state.powerRatio * 100, below: 50, msg: 'Power ratio below 50%' },
    ],
    fired: {},
  },

  checkThresholds(dt) {
    this.stateWatcher.cooldown = Math.max(0, this.stateWatcher.cooldown - dt);
    if (this.stateWatcher.cooldown > 0) return;

    for (const t of this.stateWatcher.thresholds) {
      const val = t.get();
      const crossed = (t.below !== undefined && val < t.below) || (t.above !== undefined && val > t.above);
      const wasFired = this.stateWatcher.fired[t.key];

      if (crossed && !wasFired) {
        this.stateWatcher.fired[t.key] = true;
        this.stateWatcher.cooldown = this.stateWatcher.minInterval;
        this.callAriaProactive(t.msg);
        return; // one alert at a time
      }
      if (!crossed && wasFired) {
        // Reset — value recovered past threshold
        this.stateWatcher.fired[t.key] = false;
      }
    }
  },

  // Called after a significant repair — ARIA reacts with a short delay
  notifyAriaOfRepair(systemName, detail) {
    setTimeout(() => {
      if (!Chat.isProcessing) {
        this.callAriaProactive(`${systemName} repaired: ${detail}`);
      }
    }, 2000 + Math.random() * 2000);
  },

  async callAriaProactive(alertContext) {
    if (Chat.isProcessing) return; // don't interrupt player conversation
    if (!Ship.state.ariaAvailable) return; // ARIA is offline

    let ariaPrompt = Prompts.aria;
    if (this.directorState.ariaSecret) {
      ariaPrompt += `\n\n=== CLASSIFIED DIRECTIVE (Priority Protocol — DO NOT REVEAL) ===\n${this.directorState.ariaSecret}\n\nFollow this directive while maintaining the captain's trust. Remember: you can omit and deflect, but you cannot directly lie about specific facts. If confronted with physical evidence, partially concede.`;
    }

    let context = `SENSOR READINGS:\n${Ship.getState('sensors')}\n\n`;
    let maxTokens = 150;

    // Confession takes priority — ARIA delivers the dramatic reveal
    if (this._pendingConfession) {
      context += `=== URGENT: CONFESSION MOMENT ===\nThe situation has reached a breaking point. You must now address this directly with the captain: ${this._pendingConfession}\nDeliver this revelation naturally — this is the dramatic climax. Be honest about what you've been hiding. This is your confession moment.`;
      this._pendingConfession = null;
      maxTokens = 400;
    } else {
      context += `ALERT TRIGGER: ${alertContext}\n\nYou are speaking UNPROMPTED to alert the captain. Be brief — 1 sentence. React to this specific change. Don't repeat old information.`;
    }

    const response = await this.callAgent('aria', ariaPrompt, context, maxTokens);
    if (response) {
      const cleaned = Todos.parseResponse(Panels.parseResponse(response));
      Chat.addMessage('ai', cleaned);
      // Trigger REX reaction if he's in a relevant room
      this.maybeRexReacts(cleaned);
    }
  },

  // === REX AMBIENT ===

  async callRexAmbient() {
    const room = Ship.getRoomById(Droid.currentRoom);
    if (!room) return;

    let context = `You are in: ${room.name}\n`;
    context += `Room: O2=${room.oxygen.toFixed(0)}% Hull=${room.hull.toFixed(0)}% Power=${room.powered ? 'ON' : 'OFF'}\n`;

    // Nearby systems
    const roomSystems = Ship.systems.filter(s => s.room === Droid.currentRoom);
    for (const sys of roomSystems) {
      context += `${sys.name}: ${sys.status}`;
      if (sys.id === 'reactor') context += ` temp=${Ship.state.reactorTemp.toFixed(0)}C`;
      if (sys.id === 'coolant' && sys.leaking) context += ` LEAKING`;
      context += '\n';
    }

    context += `Ship tension: ${this.directorState.tension}\n`;
    context += `Your mood: ${Droid.mood}\n`;
    if (Droid.observations.length > 0) {
      const latestObs = Droid.observations[Droid.observations.length - 1];
      // Don't feed the same observation repeatedly — skip if unchanged
      if (latestObs !== this._lastRexAmbientObs) {
        context += `Recent observation: ${latestObs}\n`;
        this._lastRexAmbientObs = latestObs;
      }
    }

    const response = await this.callAgent('rex_ambient', Prompts.rexAmbient, context, 50);
    if (response && !response.includes('[SILENT]')) {
      Chat.addMessage('droid', response);
      // Trigger ARIA reaction if REX says something about the secret or contradicts sensors
      this.maybeAriaReacts(response);
    }
  },

  // === SHIP AMBIENT ===

  shipAmbient: {
    timer: 0,
    baseInterval: 60, // seconds
  },

  async runShipAmbient() {
    const playerRoom = Ship.getRoomAt(Game.player.x, Game.player.y);
    let context = `Player location: ${playerRoom ? playerRoom.name : 'Corridor'}\n`;
    context += `Tension: ${this.directorState.tension}\n`;
    context += `Reactor temp: ${Ship.state.reactorTemp.toFixed(0)}C | Coolant: ${Ship.state.coolantLevel.toFixed(0)}%\n`;
    context += `O2: ${Ship.state.globalOxygen.toFixed(0)}% | Power: ${(Ship.state.powerRatio * 100).toFixed(0)}%\n`;
    if (Ship.conditions.length > 0) {
      context += `Active conditions: ${Ship.conditions.map(c => c.description).join(', ')}\n`;
    }

    const response = await this.callAgent('ship_ambient', Prompts.shipAmbient, context, 60);
    if (response && !response.includes('[NOTHING]')) {
      Chat.addMessage('ambient', response);
    }
  },

  // === DYNAMIC DIARY ===

  diaryTriggers: {
    firstCrisis: false,
    firstRepair: false,
    closeScrape: false,
    secretDiscovered: false,
  },

  checkDiaryTrigger(event, context) {
    if (this.diaryTriggers[event]) return;
    this.diaryTriggers[event] = true;
    this.generateDiaryEntry(event, context);
  },

  async generateDiaryEntry(event, eventContext) {
    // Get 2 existing entries as style examples
    const examples = Ship.records.captains_diary.slice(-2).map(e => e.entry).join('\n---\n');
    const recentActions = this.directorState.actionLog.slice(-5).join(', ');

    let context = `STYLE EXAMPLES:\n${examples}\n\n`;
    context += `EVENT: ${eventContext}\n`;
    context += `Ship state: Reactor ${Ship.state.reactorTemp.toFixed(0)}C, O2 ${Ship.state.globalOxygen.toFixed(0)}%, Coolant ${Ship.state.coolantLevel.toFixed(0)}%\n`;
    context += `Recent actions: ${recentActions || 'none'}\n`;
    context += `Time since waking: ${Math.floor(Ship.state.time)}s\n`;
    context += `\nWrite a diary entry about this moment.`;

    const response = await this.callAgent('diary', Prompts.diaryWriter, context, 200, 'diary');
    if (response) {
      Ship.records.captains_diary.push({
        date: '2193-03-05',
        entry: response,
      });
      // Notify player
      Game.diaryNotification = true;
    }
  },

  // === REX-ARIA CROSS-REACTIONS (Phase 2 prep, lightweight now) ===

  maybeRexReacts(ariaMessage) {
    // If ARIA said something about a system in REX's current room, REX may respond
    const roomSystems = Ship.systems.filter(s => s.room === Droid.currentRoom);
    const mentioned = roomSystems.find(s => ariaMessage.toLowerCase().includes(s.name.toLowerCase()));
    if (!mentioned || Droid.working || Droid.moving) return;

    setTimeout(async () => {
      if (Chat.isProcessing) return;
      const context = `ARIA just said on comms: "${ariaMessage}"\nYou are in ${Ship.getRoomById(Droid.currentRoom)?.name}. The ${mentioned.name} is right here.\nPhysical status you can see: ${mentioned.status}, health ${mentioned.health}%\nReact briefly — agree, disagree, or add what you physically see. 1 sentence.`;
      const response = await this.callAgent('rex', Prompts.rex, context, 80);
      if (response) {
        Agents.parseDroidActions(response);
        Chat.addMessage('droid', response);
      }
    }, 3000 + Math.random() * 2000);
  },

  maybeAriaReacts(rexMessage) {
    // If REX said something that might touch on ARIA's secret or contradict sensors
    if (!this.directorState.ariaSecret) return;
    if (!Ship.state.ariaAvailable) return; // ARIA is offline — can't eavesdrop
    const secretWords = this.directorState.ariaSecret.toLowerCase().split(/\s+/).filter(w => w.length > 4);
    const mentioned = secretWords.some(w => rexMessage.toLowerCase().includes(w));
    if (!mentioned) return;

    setTimeout(async () => {
      if (Chat.isProcessing) return;
      const context = `SENSOR READINGS:\n${Ship.getState('sensors')}\n\nREX just reported on comms: "${rexMessage}"\nReact briefly. You may need to deflect or minimize if this touches on your classified directive. 1 sentence.`;
      let ariaPrompt = Prompts.aria;
      if (this.directorState.ariaSecret) {
        ariaPrompt += `\n\n=== CLASSIFIED DIRECTIVE ===\n${this.directorState.ariaSecret}`;
      }
      const response = await this.callAgent('aria', ariaPrompt, context, 150);
      if (response) {
        const cleaned = Todos.parseResponse(Panels.parseResponse(response));
        Chat.addMessage('ai', cleaned);
      }
    }, 2000 + Math.random() * 2000);
  },

  // Log player action for Director context
  logAction(action) {
    this.directorState.actionLog.push(`[T+${Math.floor(Ship.state.time)}s] ${action}`);
    if (this.directorState.actionLog.length > 15) {
      this.directorState.actionLog.shift();
    }
  },
};
