const Ship = {
  rooms: [
    { id: 'bridge', name: 'Bridge', x: 50, y: 40, w: 160, h: 120, color: '#1a1a2e', oxygen: 100, hull: 100, powered: true, sealed: false, evidence: [] },
    { id: 'life_support', name: 'Life Support', x: 310, y: 40, w: 160, h: 120, color: '#1a2e1a', oxygen: 100, hull: 100, powered: true, sealed: false, evidence: [] },
    { id: 'medbay', name: 'Medbay', x: 570, y: 40, w: 160, h: 120, color: '#2e1a2e', oxygen: 100, hull: 100, powered: true, sealed: false, evidence: [] },
    { id: 'engineering', name: 'Engineering', x: 50, y: 280, w: 160, h: 120, color: '#2e2e1a', oxygen: 100, hull: 100, powered: true, sealed: false, evidence: [] },
    { id: 'cargo', name: 'Cargo Bay', x: 310, y: 280, w: 160, h: 120, color: '#1a2e2e', oxygen: 100, hull: 100, powered: true, sealed: false, evidence: [] },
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
    fuel: 100,
    time: 0,
    gameOver: false,
    gameOverReason: '',
    // Narrative state — set by Director
    scannerContacts: [],
    viewportDescription: '',
    ariaAvailable: true,
    ariaPersonality: '', // appended to ARIA prompt by Director
    rexPersonality: '',  // appended to REX prompt by Director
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

  // Dynamic objects — narrative props spawned mid-game by the Director/Systems Engine
  dynamicObjects: [],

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
    condition._createdAt = this.state.time;
    // Remove existing condition with same ID
    this.conditions = this.conditions.filter(c => c.id !== condition.id);

    // Deduplicate: replace conditions on the SAME SYSTEM with overlapping modifier targets+ops
    // Different systems can coexist even if they target the same property (e.g., two conditions both heating reactorTemp)
    if (condition.modifiers && condition.system) {
      const newTargets = new Set(condition.modifiers.map(m => `${m.target}:${m.op}`));
      this.conditions = this.conditions.filter(c => {
        if (!c.modifiers) return true;
        if (c.system !== condition.system) return true; // different systems can coexist
        const overlap = c.modifiers.some(m => newTargets.has(`${m.target}:${m.op}`));
        if (overlap) {
          console.warn(`[Ship] Replacing condition "${c.id}" — superseded by "${condition.id}" (same system, overlapping target+op)`);
        }
        return !overlap;
      });
    }

    // Hard cap: max 3 damaging conditions at once — evict oldest if at limit
    const isDamaging = condition.modifiers?.some(m =>
      (m.op === 'add_per_second' && m.value > 0) || (m.op === 'add_per_second' && m.value < 0) ||
      (m.op === 'multiply_per_second' && m.value < 1)
    );
    if (isDamaging) {
      const currentDamaging = this.conditions.filter(c =>
        c.modifiers?.some(m =>
          (m.op === 'add_per_second' && m.value !== 0) || (m.op === 'multiply_per_second' && m.value < 1)
        )
      );
      if (currentDamaging.length >= 3) {
        const oldest = currentDamaging[0];
        this.conditions = this.conditions.filter(c => c.id !== oldest.id);
        console.warn(`[Ship] Evicted oldest damaging condition "${oldest.id}" to enforce limit (3 max)`);
      }
    }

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

  // --- Dynamic Object helpers ---

  addDynamicObject(obj) {
    // Validate room
    const room = this.getRoomById(obj.room);
    if (!room) {
      console.warn(`[Ship] Dynamic object rejected — invalid room: ${obj.room}`);
      return false;
    }
    // Hard cap: 3 dynamic objects max
    const active = this.dynamicObjects.filter(o => !o.resolved);
    if (active.length >= 3) {
      console.warn(`[Ship] Dynamic object rejected — at cap (3 max): ${obj.id}`);
      return false;
    }
    // Convert actions from array format [{action_id, label, ...}] to map format {action_id: {label, ...}}
    if (Array.isArray(obj.actions)) {
      const map = {};
      for (const a of obj.actions) {
        const { action_id, ...rest } = a;
        if (action_id) map[action_id] = rest;
      }
      obj.actions = map;
    }
    // Dedup by ID
    this.dynamicObjects = this.dynamicObjects.filter(o => o.id !== obj.id);
    // Assign position within room bounds if not specified
    if (!obj.x || !obj.y) {
      obj.x = room.x + 30 + Math.random() * (room.w - 60);
      obj.y = room.y + 30 + Math.random() * (room.h - 60);
    }
    obj.resolved = false;
    obj.color = obj.color || '#f0a';
    obj.sensorVisible = obj.sensorVisible ?? obj.sensor_visible ?? false;
    this.dynamicObjects.push(obj);
    console.log(`[Ship] Dynamic object added: ${obj.name} in ${room.name}`);
    return true;
  },

  removeDynamicObject(id) {
    const obj = this.dynamicObjects.find(o => o.id === id);
    if (obj) obj.resolved = true;
  },

  getDynamicObjectById(id) {
    return this.dynamicObjects.find(o => o.id === id && !o.resolved);
  },

  getNearbyDynamicObject(x, y, maxDist) {
    const dist = maxDist || 30;
    let closest = null;
    let closestDist = dist;
    for (const obj of this.dynamicObjects) {
      if (obj.resolved) continue;
      const d = Math.sqrt((obj.x - x) ** 2 + (obj.y - y) ** 2);
      if (d < closestDist) {
        closest = obj;
        closestDist = d;
      }
    }
    return closest;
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

  // Diagnostic scan: returns sensor vs actual readings for a system
  // Used by inspect modals to reveal sensor overrides
  SYSTEM_SENSOR_KEYS: {
    reactor: [
      { key: 'state.reactorTemp', label: 'Temperature', unit: '°C', get: () => Ship.state.reactorTemp },
      { key: 'system.reactor.powerOutput', label: 'Power Output', unit: '%', get: () => Ship.getSystemById('reactor').powerOutput },
    ],
    coolant: [
      { key: 'state.coolantLevel', label: 'Coolant Level', unit: '%', get: () => Ship.state.coolantLevel },
      { key: 'system.coolant.leaking', label: 'Leak Detected', unit: '', get: () => Ship.getSystemById('coolant').leaking },
      { key: 'system.coolant.leakRate', label: 'Leak Rate', unit: '/s', get: () => Ship.getSystemById('coolant').leakRate },
    ],
    navigation: [
      { key: 'state.driftSpeed', label: 'Drift Speed', unit: ' m/s', get: () => Ship.state.driftSpeed },
      { key: 'state.driftDistance', label: 'Drift Distance', unit: 'm', get: () => Ship.state.driftDistance },
      { key: 'system.navigation.health', label: 'Health', unit: '%', get: () => Ship.getSystemById('navigation').health },
    ],
    hull_patch: [
      { key: 'room.cargo.hull', label: 'Hull Integrity', unit: '%', get: () => Ship.getRoomById('cargo').hull },
    ],
    comms: [
      { key: 'system.comms.health', label: 'Health', unit: '%', get: () => Ship.getSystemById('comms').health },
    ],
    o2gen: [
      { key: 'state.globalOxygen', label: 'Ship O2', unit: '%', get: () => Ship.state.globalOxygen },
    ],
    scrubbers: [
      { key: 'system.scrubbers.health', label: 'Health', unit: '%', get: () => Ship.getSystemById('scrubbers').health },
    ],
    medbay_station: [
      { key: 'system.medbay_station.health', label: 'Health', unit: '%', get: () => Ship.getSystemById('medbay_station').health },
    ],
  },

  getDiagnostics(systemId) {
    const keys = this.SYSTEM_SENSOR_KEYS[systemId] || [];
    const readings = [];
    for (const entry of keys) {
      const actual = entry.get();
      const sensor = this.getSensorValue(entry.key, actual);
      const mismatch = typeof actual === 'number'
        ? Math.abs(sensor - actual) > 0.5
        : sensor !== actual;
      readings.push({
        label: entry.label,
        unit: entry.unit,
        sensor,
        actual,
        mismatch,
      });
    }
    const conditions = this.conditions.filter(c => c.system === systemId);
    return { readings, conditions };
  },

  // Common LLM-generated target aliases → canonical format
  TARGET_ALIASES: {
    'reactor.temperature': 'state.reactorTemp',
    'reactor.temp': 'state.reactorTemp',
    'reactor.power': 'system.reactor.powerOutput',
    'reactor.output': 'system.reactor.powerOutput',
    'coolant.level': 'state.coolantLevel',
    'coolant.leak': 'system.coolant.leaking',
    'coolant.leak_rate': 'system.coolant.leakRate',
    'navigation.health': 'system.navigation.health',
    'navigation.drift_speed': 'state.driftSpeed',
    'navigation.drift': 'state.driftDistance',
    'hull.integrity': 'room.cargo.hull',
    'o2.level': 'state.globalOxygen',
  },

  resolveTarget(target) {
    let normalized = target;

    // Apply alias mapping
    if (this.TARGET_ALIASES[normalized]) {
      normalized = this.TARGET_ALIASES[normalized];
    }

    // Handle underscore variants for state fields: state.reactor_temp → state.reactorTemp
    if (normalized.startsWith('state.')) {
      const prop = normalized.slice(6);
      const camel = prop.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
      if (camel in this.state) {
        normalized = 'state.' + camel;
      }
    }

    const parts = normalized.split('.');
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
    console.warn(`[Ship] resolveTarget failed: "${target}"${target !== normalized ? ` (normalized: "${normalized}")` : ''}`);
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
          // Floor: don't let multiply decay destroy values below 5%
          if (mod.value < 1 && obj[prop] < 5) obj[prop] = 5;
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
    if (this.state.fuel < 100) s += `Fuel: ${sv('state.fuel', this.state.fuel).toFixed(0)}%\n`;
    s += `Drift: ${sv('state.driftDistance', this.state.driftDistance).toFixed(0)} meters to asteroid field`;
    if (this.state.driftSpeed > 0) s += ` (closing at ${this.state.driftSpeed.toFixed(1)} meters per second)`;
    s += '\n';
    if (!this.state.ariaAvailable && sensors) s += `ARIA: OFFLINE (rebooting)\n`;
    s += '\n--- ROOMS ---\n';
    for (const r of this.rooms) {
      const o2 = sv(`room.${r.id}.oxygen`, r.oxygen);
      const hull = sv(`room.${r.id}.hull`, r.hull);
      s += `${r.name}: O2=${o2.toFixed(0)}% | Hull=${hull.toFixed(0)}% | Power=${r.powered ? 'ON' : 'OFF'}`;
      if (r.sealed) s += ' | SEALED';
      s += '\n';
      // Show evidence in actual perspective only (REX/Director can see, ARIA can't)
      if (!sensors && r.evidence && r.evidence.length > 0) {
        for (const ev of r.evidence) s += `  [EVIDENCE] ${ev}\n`;
      }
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
      if (sys.id === 'navigation') s += ` | Health=${(typeof sys.health === 'number' ? sys.health.toFixed(0) : sys.health)}%`;
      s += '\n';
    }

    // Scanner contacts (visible to both perspectives)
    if (this.state.scannerContacts.length > 0) {
      s += '\n--- SCANNER CONTACTS ---\n';
      for (const c of this.state.scannerContacts) {
        s += `${c.id}: ${c.description}`;
        if (c.bearing) s += ` | Bearing ${c.bearing}`;
        if (c.distance) s += ` | Distance ${c.distance}`;
        s += '\n';
      }
    }

    // Viewport (actual perspective only)
    if (!sensors && this.state.viewportDescription) {
      s += `\n--- VIEWPORT ---\n${this.state.viewportDescription}\n`;
    }

    // Dynamic objects
    const visibleObjs = this.dynamicObjects.filter(o => !o.resolved && (!sensors || o.sensorVisible));
    if (visibleObjs.length > 0) {
      s += '\n--- DYNAMIC OBJECTS ---\n';
      for (const obj of visibleObjs) {
        const objRoom = this.getRoomById(obj.room);
        s += `${obj.name} [${objRoom?.name || obj.room}]: ${obj.description}`;
        if (obj.actions) s += ` (actions: ${Object.keys(obj.actions).join(', ')})`;
        s += '\n';
      }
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

    // Clear expired conditions/overrides
    this.clearExpired();

    // Clamp system health and room hull to valid range
    for (const sys of this.systems) {
      sys.health = Math.max(0, Math.min(100, sys.health));
    }
    for (const room of this.rooms) {
      room.hull = Math.max(0, Math.min(100, room.hull));
    }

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

    // --- Apply conditions FIRST — so condition effects are applied before physics ---
    this.applyConditions(dt);

    // --- Reactor temperature (delta-based, conditions add heat separately) ---
    // Base: reactor generates 5°C/s, coolant removes up to 6°C/s
    // With 100% coolant and no conditions: net = -1°C/s → slowly drops to floor (80)
    // With conditions adding heat: net can go positive → temp rises meaningfully
    // At ~83% coolant: equilibrium (no heating/cooling). Below that: temp rises.
    const baseHeat = 5;
    const cooling = (this.state.coolantLevel / 100) * 6;
    this.state.reactorTemp += (baseHeat - cooling) * dt;
    this.state.reactorTemp = Math.max(80, this.state.reactorTemp);

    // --- Fuel (optional — only matters when Director activates it by setting fuel < 100) ---
    if (this.state.fuel < 100 && this.state.fuel > 0) {
      // Reactor output scales with fuel
      const fuelFactor = Math.max(0.1, this.state.fuel / 100);
      reactor.powerOutput = Math.min(reactor.powerOutput, fuelFactor * 100);
    }
    if (this.state.fuel <= 0) {
      this.state.fuel = 0;
      reactor.powerOutput = 0;
      reactor.status = 'failed';
    }

    // Clamp critical state values after conditions apply
    this.state.coolantLevel = Math.max(0, Math.min(100, this.state.coolantLevel));
    for (const room of this.rooms) {
      room.oxygen = Math.max(0, Math.min(100, room.oxygen));
    }

    // --- Reactor power output ---
    if (this.state.reactorTemp >= 200) {
      reactor.status = 'failed';
      reactor.powerOutput = 0;
      // Stop the spiral — remove all reactor heat conditions once failed
      this.removeConditionsForSystem('reactor');
      // Cap temperature — once past meltdown, stop climbing
      this.state.reactorTemp = Math.min(300, this.state.reactorTemp);
    } else if (this.state.reactorTemp > 180) {
      reactor.status = 'critical';
      reactor.powerOutput = Math.max(0, reactor.powerOutput - 15 * dt);
    } else if (this.state.reactorTemp > 140) {
      reactor.status = 'warning';
      reactor.powerOutput = Math.max(30, reactor.powerOutput - 3 * dt);
    } else if (reactor.status !== 'failed') {
      reactor.status = 'operational';
      // Recovery rate low enough that multiply_per_second decay conditions matter
      reactor.powerOutput = Math.min(100, reactor.powerOutput + 2 * dt);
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
      if (room.sealed) {
        // Sealed rooms: slow passive O2 drain only (no generation, no hull leak exchange)
        room.oxygen = Math.max(0, room.oxygen - 0.1 * dt);
        continue;
      }
      let roomO2 = baseO2;
      if (room.hull < 50) {
        roomO2 -= (50 - room.hull) * 0.04 * dt;
      }
      room.oxygen = Math.max(0, Math.min(100, room.oxygen + roomO2));
    }
    const unsealed = this.rooms.filter(r => !r.sealed);
    this.state.globalOxygen = unsealed.length > 0
      ? unsealed.reduce((s, r) => s + r.oxygen, 0) / unsealed.length
      : this.rooms.reduce((s, r) => s + r.oxygen, 0) / this.rooms.length;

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
    if (this.state.reactorTemp >= 300) {
      this.state.gameOver = true;
      this.state.gameOverReason = 'Reactor meltdown. Ship destroyed.';
    }
    if (this.state.reactorTemp >= 200 && this.state.globalOxygen < 20) {
      this.state.gameOver = true;
      this.state.gameOverReason = 'Reactor failed and life support offline.';
    }
    if (this.state.fuel <= 0 && this.state.globalOxygen <= 5) {
      this.state.gameOver = true;
      this.state.gameOverReason = 'Fuel exhausted. Life support failed.';
    }

    // --- Auto-promote healthy systems ---
    // Systems at full health with no active conditions should return to operational
    for (const sys of this.systems) {
      if (sys.status !== 'operational' && sys.status !== 'sealed' && sys.status !== 'offline' && sys.status !== 'failed') {
        const hasCond = this.conditions.some(c => c.system === sys.id);
        if (!hasCond && sys.health >= 80) {
          sys.status = 'operational';
        }
      }
    }

    // --- Auto-expire stale conditions ---
    // If all systems are operational and a condition has been around for 120s+, remove it
    if (this.conditions.length > 0) {
      const allOk = this.systems.every(s => s.status === 'operational' || s.status === 'sealed');
      if (allOk) {
        this.conditions = this.conditions.filter(c => {
          const age = this.state.time - (c._createdAt || 0);
          if (age > 120) {
            console.log(`[Ship] Auto-expired stale condition: ${c.id}`);
            return false;
          }
          return true;
        });
      }
    }

    // --- Win condition: all systems stable (requires Director denouement beat, or 15min fallback) ---
    // Use denouement (not climax) so the Director has time to play out the ending
    const denouementReached = Agents.directorState.beatsReached?.denouement;
    if (!this.state.gameOver && this.state.time > 420 && (denouementReached || this.state.time > 900)) {
      const allOk = this.systems.every(s => s.status === 'operational' || s.status === 'sealed');
      const noDamage = this.conditions.filter(c => c.modifiers && c.modifiers.some(m => m.op === 'add_per_second' && m.value > 0 || m.op === 'multiply_per_second' && m.value < 1)).length === 0;
      const stable = this.state.driftSpeed < 0.5 && this.state.globalOxygen > 60 && this.state.reactorTemp < 120;
      if (allOk && noDamage && stable) {
        if (!this._winTimer) this._winTimer = 0;
        this._winTimer += dt;
        if (this._winTimer > 30) {
          this.state.gameOver = true;
          this.state.gameWon = true;
          this.state.gameOverReason = 'All systems stabilized. Ship is safe.';
        }
      } else {
        this._winTimer = 0;
      }
    }
  },

  initScenario(setup) {
    // Clear any leftover state
    this.conditions = [];
    this.sensorOverrides = {};
    this.dynamicObjects = [];

    // Reset all systems to operational defaults
    for (const sys of this.systems) {
      sys.status = 'operational';
      sys.health = 100;
      if (sys.id === 'coolant') { sys.leaking = false; sys.leakRate = 0; }
      if (sys.id === 'reactor') { sys.powerOutput = 100; }
    }
    for (const room of this.rooms) {
      room.oxygen = 100; room.hull = 100; room.powered = true;
      room.sealed = false; room.evidence = [];
    }
    this.state.scannerContacts = [];
    this.state.viewportDescription = '';
    this.state.ariaAvailable = true;
    this.state.ariaPersonality = '';
    this.state.rexPersonality = '';
    this.state.fuel = 100;
    this.state.coolantLevel = 100;
    this.state.totalPower = 100;
    this.state.reactorTemp = 80;
    this.state.driftSpeed = 0;
    this.state.driftDistance = 1000;

    if (!setup) {
      // Fallback: pick a random starting scenario
      const scenarios = [
        () => {
          const coolant = this.getSystemById('coolant');
          coolant.status = 'degraded'; coolant.leaking = true; coolant.leakRate = 0.2;
          this.state.coolantLevel = 92; this.state.reactorTemp = 88;
        },
        () => {
          const reactor = this.getSystemById('reactor');
          reactor.status = 'degraded'; reactor.health = 80; reactor.powerOutput = 85;
          this.state.reactorTemp = 95;
        },
        () => {
          const o2 = this.getSystemById('o2gen');
          o2.status = 'degraded'; o2.health = 75; o2.outputRate = 4;
          this.getRoomById('life_support').oxygen = 93;
        },
        () => {
          const hull = this.getSystemById('hull_patch');
          hull.status = 'degraded'; hull.health = 80;
          this.getRoomById('cargo').hull = 82;
        },
      ];
      // Pick 1-2 random scenarios
      const shuffled = scenarios.sort(() => Math.random() - 0.5);
      shuffled[0]();
      if (Math.random() > 0.4) shuffled[1]();
      return;
    }

    // Apply Director-generated setup
    // Initial damage — each system type has meaningful degradation
    if (setup.initial_damage) {
      for (const dmg of setup.initial_damage) {
        const sys = this.getSystemById(dmg.system);
        if (!sys) continue;
        const warn = dmg.status === 'warning';
        sys.status = dmg.status || 'degraded';
        sys.health = warn ? 50 : 70;

        // System-specific effects
        switch (dmg.system) {
          case 'coolant':
            sys.leaking = true;
            sys.leakRate = warn ? 0.8 : 0.5;
            this.state.coolantLevel = warn ? 70 : 85;
            break;
          case 'navigation':
            this.state.driftSpeed = warn ? 1.5 : 0.8;
            break;
          case 'reactor':
            sys.powerOutput = warn ? 60 : 80;
            this.state.reactorTemp = warn ? 120 : 100;
            break;
          case 'o2gen':
            sys.outputRate = warn ? 2 : 3;
            break;
          case 'scrubbers':
            sys.efficiency = warn ? 40 : 60;
            break;
          case 'hull_patch':
            this.getRoomById('cargo').hull = warn ? 60 : 75;
            break;
          case 'comms':
            // comms degraded is narrative, no sim effect needed
            break;
          case 'medbay_station':
            // medbay degraded means no healing
            break;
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
          date: '2193-02-14',
          entry: setup.lore_hooks.diary_seed,
        });
      }
    }

    // Initial evidence
    if (setup.initial_evidence) {
      for (const ev of setup.initial_evidence) {
        const room = this.getRoomById(ev.room);
        if (room) room.evidence.push(ev.description);
      }
    }

    // Initial scanner contacts
    if (setup.scanner_contacts) {
      this.state.scannerContacts = setup.scanner_contacts;
    }

    // Viewport description
    if (setup.viewport_description) {
      this.state.viewportDescription = setup.viewport_description;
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

    seal_room(roomId) {
      const room = Ship.getRoomById(roomId);
      if (!room) return 'Room not found.';
      if (room.sealed) return `${room.name} is already sealed.`;
      room.sealed = true;
      return `${room.name} sealed. Atmosphere isolated — no O2 exchange with other rooms.`;
    },

    unseal_room(roomId) {
      const room = Ship.getRoomById(roomId);
      if (!room) return 'Room not found.';
      if (!room.sealed) return `${room.name} is not sealed.`;
      room.sealed = false;
      return `${room.name} unsealed. Atmosphere reconnected.`;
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
