const Ship = {
  rooms: [
    { id: 'bridge', name: 'Bridge', x: 50, y: 40, w: 160, h: 120, color: '#1a1a2e', oxygen: 100, hull: 100, powered: true },
    { id: 'life_support', name: 'Life Support', x: 310, y: 40, w: 160, h: 120, color: '#1a2e1a', oxygen: 100, hull: 100, powered: true },
    { id: 'medbay', name: 'Medbay', x: 570, y: 40, w: 160, h: 120, color: '#2e1a2e', oxygen: 100, hull: 100, powered: true },
    { id: 'engineering', name: 'Engineering', x: 50, y: 280, w: 160, h: 120, color: '#2e2e1a', oxygen: 100, hull: 100, powered: true },
    { id: 'cargo', name: 'Cargo Bay', x: 310, y: 280, w: 160, h: 120, color: '#1a2e2e', oxygen: 100, hull: 100, powered: true },
  ],

  corridors: [
    { x: 210, y: 80, w: 100, h: 40 },   // Bridge <-> Life Support
    { x: 470, y: 80, w: 100, h: 40 },   // Life Support <-> Medbay
    { x: 110, y: 160, w: 40, h: 120 },  // Bridge <-> Engineering
    { x: 370, y: 160, w: 40, h: 120 },  // Life Support <-> Cargo
    { x: 210, y: 320, w: 100, h: 40 },  // Engineering <-> Cargo
  ],

  systems: [
    {
      id: 'reactor', name: 'Reactor', room: 'engineering', x: 100, y: 310,
      status: 'operational', health: 100, powerOutput: 100, powerDraw: 0,
      description: 'Main power reactor. Needs coolant to stay cool.'
    },
    {
      id: 'coolant', name: 'Coolant Pump', room: 'engineering', x: 160, y: 370,
      status: 'operational', health: 100, powerDraw: 10, coolantLevel: 100,
      leaking: false, leakRate: 0, description: 'Reactor coolant circulation system.'
    },
    {
      id: 'o2gen', name: 'O2 Generator', room: 'life_support', x: 360, y: 70,
      status: 'operational', health: 100, powerDraw: 15, outputRate: 5,
      description: 'Generates breathable oxygen.'
    },
    {
      id: 'scrubbers', name: 'CO2 Scrubbers', room: 'life_support', x: 420, y: 130,
      status: 'operational', health: 100, powerDraw: 10, efficiency: 100,
      description: 'Filters carbon dioxide from the air.'
    },
    {
      id: 'navigation', name: 'Navigation', room: 'bridge', x: 100, y: 70,
      status: 'operational', health: 100, powerDraw: 15,
      description: 'Autopilot and course correction.'
    },
    {
      id: 'comms', name: 'Comms Array', room: 'bridge', x: 170, y: 130,
      status: 'operational', health: 100, powerDraw: 10,
      description: 'Long-range communications.'
    },
    {
      id: 'medbay_station', name: 'Med Station', room: 'medbay', x: 650, y: 100,
      status: 'operational', health: 100, powerDraw: 5,
      description: 'Emergency medical equipment.'
    },
    {
      id: 'hull_patch', name: 'Hull Panel', room: 'cargo', x: 420, y: 350,
      status: 'operational', health: 100, powerDraw: 0,
      description: 'Cargo bay hull panel. Can be sealed with sealant if breached.'
    },
  ],

  state: {
    totalPower: 100,
    powerDemand: 0,
    powerRatio: 1,
    reactorTemp: 80,
    coolantLevel: 100,
    driftSpeed: 0,
    driftDistance: 1000,
    globalOxygen: 100,
    time: 0,
    gameOver: false,
    gameOverReason: '',
  },

  items: [
    { id: 'sealant', name: 'Hull Sealant', room: 'cargo', x: 350, y: 310, collected: false },
    { id: 'fuse', name: '30-Amp Fuse', room: 'medbay', x: 610, y: 70, collected: false },
    { id: 'coolant_canister', name: 'Coolant Canister', room: 'engineering', x: 80, y: 370, collected: false },
  ],

  // Ship records loaded from lore.js (ShipRecords global)
  records: ShipRecords,

  // Active conditions — ongoing effects from narrative events
  conditions: [],

  // Sensor overrides — what ARIA sees vs reality
  sensorOverrides: {},

  getRoomAt(x, y) {
    return this.rooms.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  },

  getRoomById(id) {
    return this.rooms.find(r => r.id === id);
  },

  getSystemById(id) {
    return this.systems.find(s => s.id === id);
  },

  isWalkable(x, y, radius) {
    const r = radius || 8;
    const points = [[x - r, y - r], [x + r, y - r], [x - r, y + r], [x + r, y + r]];
    return points.every(([px, py]) => {
      return this.rooms.some(rm => px >= rm.x && px <= rm.x + rm.w && py >= rm.y && py <= rm.y + rm.h) ||
             this.corridors.some(c => px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h);
    });
  },

  getNearbySystem(x, y, maxDist) {
    const dist = maxDist || 35;
    let closest = null;
    let closestDist = dist;
    for (const s of this.systems) {
      const d = Math.sqrt((s.x - x) ** 2 + (s.y - y) ** 2);
      if (d < closestDist) {
        closest = s;
        closestDist = d;
      }
    }
    return closest;
  },

  getNearbyItem(x, y, maxDist) {
    const dist = maxDist || 30;
    return this.items.find(item => {
      if (item.collected) return false;
      return Math.sqrt((item.x - x) ** 2 + (item.y - y) ** 2) < dist;
    });
  },

  // --- Condition & Sensor Override helpers ---

  addCondition(condition) {
    this.conditions = this.conditions.filter(c => c.id !== condition.id);
    if (condition.duration != null) {
      condition.expires = this.state.time + condition.duration;
    }
    this.conditions.push(condition);
  },

  removeCondition(id) {
    this.conditions = this.conditions.filter(c => c.id !== id);
  },

  removeConditionsForSystem(systemId) {
    this.conditions = this.conditions.filter(c => c.system !== systemId);
  },

  setSensorOverride(target, value, duration) {
    this.sensorOverrides[target] = {
      value,
      expires: this.state.time + (duration || 60),
    };
  },

  clearExpired() {
    const t = this.state.time;
    for (const key of Object.keys(this.sensorOverrides)) {
      if (this.sensorOverrides[key].expires <= t) delete this.sensorOverrides[key];
    }
    this.conditions = this.conditions.filter(c => !c.expires || c.expires > t);
  },

  getSensorValue(key, actual) {
    const ov = this.sensorOverrides[key];
    if (ov && ov.expires > this.state.time) return ov.value;
    return actual;
  },

  resolveTarget(target) {
    const parts = target.split('.');
    if (parts[0] === 'state' && parts[1] in this.state) {
      return { obj: this.state, prop: parts[1] };
    }
    if (parts[0] === 'system') {
      const sys = this.getSystemById(parts[1]);
      if (sys) return { obj: sys, prop: parts[2] };
    }
    if (parts[0] === 'room') {
      const room = this.getRoomById(parts[1]);
      if (room) return { obj: room, prop: parts[2] };
    }
    return null;
  },

  applyConditions(dt) {
    for (const cond of this.conditions) {
      if (!cond.modifiers) continue;
      for (const mod of cond.modifiers) {
        const resolved = this.resolveTarget(mod.target);
        if (!resolved) continue;
        const { obj, prop } = resolved;
        if (mod.op === 'add_per_second') {
          obj[prop] = (obj[prop] || 0) + mod.value * dt;
        } else if (mod.op === 'set') {
          obj[prop] = mod.value;
        } else if (mod.op === 'multiply_per_second') {
          obj[prop] = (obj[prop] || 1) * Math.pow(mod.value, dt);
        }
      }
    }
  },

  // --- State serialization ---
  // perspective: 'actual' (truth, for Director/REX) or 'sensors' (for ARIA, applies overrides)

  getState(perspective) {
    const sensors = perspective === 'sensors';
    const sv = (key, actual) => {
      const v = sensors ? this.getSensorValue(key, actual) : actual;
      return typeof v === 'number' ? v : Number(v) || 0;
    };

    let s = `=== SHIP STATUS (T+${Math.floor(this.state.time)}s) ===\n`;
    s += `Power: ${sv('state.totalPower', this.state.totalPower).toFixed(0)}% output | ${this.state.powerDemand.toFixed(0)}% demand\n`;
    s += `Reactor Temp: ${sv('state.reactorTemp', this.state.reactorTemp).toFixed(0)}C (critical at 200C)\n`;
    s += `Coolant: ${sv('state.coolantLevel', this.state.coolantLevel).toFixed(0)}%\n`;
    s += `Drift: ${sv('state.driftDistance', this.state.driftDistance).toFixed(0)}m to asteroid field`;
    if (this.state.driftSpeed > 0) s += ` (closing at ${this.state.driftSpeed.toFixed(1)}m/s)`;
    s += '\n\n--- ROOMS ---\n';
    for (const r of this.rooms) {
      const o2 = sv(`room.${r.id}.oxygen`, r.oxygen);
      const hull = sv(`room.${r.id}.hull`, r.hull);
      s += `${r.name}: O2=${o2.toFixed(0)}% | Hull=${hull.toFixed(0)}% | Power=${r.powered ? 'ON' : 'OFF'}\n`;
    }
    s += '\n--- SYSTEMS ---\n';
    for (const sys of this.systems) {
      const room = this.getRoomById(sys.room);
      s += `${sys.name} [${room.name}]: ${sys.status}`;
      if (sys.id === 'reactor') s += ` | Output=${sys.powerOutput.toFixed(0)}% | Temp=${sv('state.reactorTemp', this.state.reactorTemp).toFixed(0)}C`;
      if (sys.id === 'coolant') {
        s += ` | Level=${sv('state.coolantLevel', this.state.coolantLevel).toFixed(0)}%`;
        if (sys.leaking) s += ` | LEAKING (${sys.leakRate.toFixed(1)}/s)`;
      }
      if (sys.id === 'navigation') s += ` | Health=${sys.health}%`;
      s += '\n';
    }

    // Show active conditions (actual perspective only — ARIA can't see these)
    if (!sensors && this.conditions.length > 0) {
      s += '\n--- ACTIVE CONDITIONS ---\n';
      for (const cond of this.conditions) {
        s += `${cond.id}: ${cond.description}`;
        if (cond.expires) s += ` (expires T+${Math.floor(cond.expires)}s)`;
        s += '\n';
      }
    }

    return s;
  },

  tick(dt) {
    if (this.state.gameOver) return;
    this.state.time += dt;

    // Apply active conditions first — they modify state before physics
    this.applyConditions(dt);
    this.clearExpired();

    const reactor = this.getSystemById('reactor');
    const coolant = this.getSystemById('coolant');
    const o2gen = this.getSystemById('o2gen');
    const scrubbers = this.getSystemById('scrubbers');
    const nav = this.getSystemById('navigation');

    // --- Coolant ---
    if (coolant.leaking) {
      this.state.coolantLevel = Math.max(0, this.state.coolantLevel - coolant.leakRate * dt);
    }
    if (coolant.status === 'operational' && this.state.powerRatio > 0.3 && !coolant.leaking) {
      this.state.coolantLevel = Math.min(100, this.state.coolantLevel + 2 * dt);
    }
    coolant.coolantLevel = this.state.coolantLevel;

    // --- Reactor temperature (delta-based, conditions can add heat) ---
    // Base: reactor generates 5°C/s, coolant removes up to 30°C/s
    // Conditions add extra heat via applyConditions above (directly to reactorTemp)
    const baseHeat = 5;
    const cooling = (this.state.coolantLevel / 100) * 30;
    this.state.reactorTemp += (baseHeat - cooling) * dt;
    this.state.reactorTemp = Math.max(80, this.state.reactorTemp);

    // --- Reactor power output ---
    if (this.state.reactorTemp >= 200) {
      reactor.status = 'failed';
      reactor.powerOutput = 0;
    } else if (this.state.reactorTemp > 180) {
      reactor.status = 'critical';
      reactor.powerOutput = Math.max(0, reactor.powerOutput - 15 * dt);
    } else if (this.state.reactorTemp > 140) {
      reactor.status = 'warning';
      reactor.powerOutput = Math.max(30, reactor.powerOutput - 3 * dt);
    } else if (reactor.status !== 'failed') {
      reactor.status = 'operational';
      reactor.powerOutput = Math.min(100, reactor.powerOutput + 8 * dt);
    }

    // --- Power balance ---
    this.state.totalPower = reactor.powerOutput;
    this.state.powerDemand = this.systems.reduce((sum, s) => sum + (s.powerDraw || 0), 0);
    this.state.powerRatio = this.state.powerDemand > 0
      ? Math.min(1, this.state.totalPower / this.state.powerDemand)
      : 1;
    for (const room of this.rooms) {
      room.powered = this.state.powerRatio > 0.2;
    }

    // --- Oxygen ---
    let baseO2 = -0.3 * dt; // crew consumption
    if (o2gen.status === 'operational' && this.state.powerRatio > 0.3) {
      baseO2 += o2gen.outputRate * this.state.powerRatio * dt;
    }
    if (scrubbers.status === 'operational' && this.state.powerRatio > 0.3) {
      baseO2 += 1.5 * this.state.powerRatio * dt;
    }
    for (const room of this.rooms) {
      let roomO2 = baseO2;
      if (room.hull < 50) {
        roomO2 -= (50 - room.hull) * 0.04 * dt;
      }
      room.oxygen = Math.max(0, Math.min(100, room.oxygen + roomO2));
    }
    this.state.globalOxygen = this.rooms.reduce((s, r) => s + r.oxygen, 0) / this.rooms.length;

    // --- Navigation / drift ---
    if (nav.status !== 'operational' || this.state.powerRatio < 0.5) {
      this.state.driftSpeed = Math.min(5, this.state.driftSpeed + 0.08 * dt);
    } else {
      // Nav online: actively decelerate and then recover distance
      this.state.driftSpeed = Math.max(0, this.state.driftSpeed - 1.5 * dt);
      if (this.state.driftSpeed === 0 && this.state.driftDistance < 1000) {
        this.state.driftDistance = Math.min(1000, this.state.driftDistance + 3 * dt);
      }
    }
    this.state.driftDistance = Math.max(0, this.state.driftDistance - this.state.driftSpeed * dt);

    // --- Game over checks ---
    if (this.state.driftDistance <= 0) {
      this.state.gameOver = true;
      this.state.gameOverReason = 'Ship collided with asteroid field.';
    }
    if (this.state.globalOxygen <= 0) {
      this.state.gameOver = true;
      this.state.gameOverReason = 'Oxygen depleted.';
    }
    if (this.state.reactorTemp >= 200 && this.state.globalOxygen < 20) {
      this.state.gameOver = true;
      this.state.gameOverReason = 'Reactor failed and life support offline.';
    }
  },

  initScenario(setup) {
    // Clear any leftover state
    this.conditions = [];
    this.sensorOverrides = {};

    // Reset all systems to operational defaults
    for (const sys of this.systems) {
      sys.status = 'operational';
      sys.health = 100;
      if (sys.id === 'coolant') { sys.leaking = false; sys.leakRate = 0; }
      if (sys.id === 'reactor') { sys.powerOutput = 100; }
    }
    for (const room of this.rooms) {
      room.oxygen = 100; room.hull = 100; room.powered = true;
    }
    this.state.coolantLevel = 100;
    this.state.totalPower = 100;
    this.state.reactorTemp = 80;
    this.state.driftSpeed = 0;
    this.state.driftDistance = 1000;

    if (!setup) {
      // Fallback: hardcoded start
      const coolant = this.getSystemById('coolant');
      coolant.leaking = true;
      coolant.leakRate = 0.5;
      this.state.coolantLevel = 90;
      const nav = this.getSystemById('navigation');
      nav.status = 'degraded';
      nav.health = 70;
      this.state.driftSpeed = 0;
      this.state.reactorTemp = 85;
      return;
    }

    // Apply Director-generated setup
    // Initial damage
    if (setup.initial_damage) {
      for (const dmg of setup.initial_damage) {
        const sys = this.getSystemById(dmg.system);
        if (sys) {
          sys.status = dmg.status || 'degraded';
          if (dmg.system === 'coolant' && (dmg.status === 'degraded' || dmg.status === 'warning')) {
            sys.leaking = true;
            sys.leakRate = dmg.status === 'warning' ? 0.8 : 0.5;
            this.state.coolantLevel = 85;
          }
          if (dmg.system === 'navigation') {
            sys.health = dmg.status === 'warning' ? 50 : 70;
          }
        }
      }
    }

    // Item placement
    if (setup.item_placement) {
      for (const placement of setup.item_placement) {
        const item = this.items.find(i => i.id === placement.id);
        const room = this.getRoomById(placement.room);
        if (item && room) {
          item.room = placement.room;
          // Place within room bounds
          item.x = room.x + 20 + Math.random() * (room.w - 40);
          item.y = room.y + 20 + Math.random() * (room.h - 40);
        }
      }
    }

    // Initial conditions
    if (setup.initial_conditions) {
      for (const cond of setup.initial_conditions) {
        this.addCondition(cond);
      }
    }

    // Lore hooks
    if (setup.lore_hooks) {
      if (setup.lore_hooks.nav_entry) {
        this.records.navigation_log.push({
          date: '2193-03-04',
          entry: setup.lore_hooks.nav_entry,
        });
      }
      if (setup.lore_hooks.comms_entry) {
        this.records.comms_log.push({
          date: '2193-03-04',
          from: setup.lore_hooks.comms_entry.from,
          message: setup.lore_hooks.comms_entry.message,
        });
      }
      if (setup.lore_hooks.diary_seed) {
        this.records.captains_diary.push({
          date: '2193-02-13',
          entry: setup.lore_hooks.diary_seed,
        });
      }
    }

    this.state.driftSpeed = 0;
    this.state.reactorTemp = 85;
  },

  // Actions the AI or player can trigger
  actions: {
    reroute_power(from, to) {
      const fromSys = Ship.getSystemById(from);
      const toSys = Ship.getSystemById(to);
      if (!fromSys || !toSys) return 'System not found.';
      if (fromSys.powerDraw <= 0) return `${fromSys.name} isn't drawing power.`;
      const transferred = fromSys.powerDraw;
      fromSys.status = 'offline';
      fromSys.powerDraw = 0;
      return `Rerouted power from ${fromSys.name} (now offline). Available power increased.`;
    },

    reduce_reactor_pressure() {
      const reactor = Ship.getSystemById('reactor');
      reactor.powerOutput = Math.max(0, reactor.powerOutput * 0.7);
      Ship.state.reactorTemp = Math.max(80, Ship.state.reactorTemp - 20);
      return 'Reduced reactor pressure. Power output dropped to ' + reactor.powerOutput.toFixed(0) + '% but temperature decreased.';
    },

    restart_system(sysId) {
      const sys = Ship.getSystemById(sysId);
      if (!sys) return 'System not found.';
      if (sys.status === 'failed' && sys.health <= 0) return `${sys.name} is too damaged to restart.`;
      sys.status = 'operational';
      return `${sys.name} restarted.`;
    },

    isolate_system(sysId) {
      const sys = Ship.getSystemById(sysId);
      if (!sys) return 'System not found.';
      Ship.removeConditionsForSystem(sysId);
      sys.status = 'offline';
      sys.powerDraw = 0;
      return `${sys.name} isolated. All conditions cleared but system is now offline. Use restart_system to bring it back.`;
    },

    purge_system(sysId) {
      const sys = Ship.getSystemById(sysId);
      if (!sys) return 'System not found.';
      Ship.removeConditionsForSystem(sysId);
      // Risky: 30% chance of degrading health
      const risk = Math.random();
      if (risk < 0.3) {
        sys.health = Math.max(10, sys.health - 20);
        sys.status = 'degraded';
        return `${sys.name} purged — conditions cleared but the hard reboot damaged it. Health: ${sys.health}%.`;
      }
      sys.status = 'operational';
      sys.health = Math.min(100, sys.health + 10);
      return `${sys.name} purged and rebooted successfully. Conditions cleared.`;
    },

    vent_room(roomId) {
      const room = Ship.getRoomById(roomId);
      if (!room) return 'Room not found.';
      // Clear all conditions tied to systems in this room
      const systemsInRoom = Ship.systems.filter(s => s.room === roomId);
      for (const sys of systemsInRoom) {
        Ship.removeConditionsForSystem(sys.id);
      }
      // Cost: drops room O2 significantly
      room.oxygen = Math.max(5, room.oxygen - 40);
      return `${room.name} vented. Atmosphere purged — conditions cleared but O2 dropped to ${room.oxygen.toFixed(0)}%.`;
    },
  }
};
