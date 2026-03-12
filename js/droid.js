// REX — Repair EXpert droid
// A physical companion that moves through the ship and performs hardware repairs

const Droid = {
  x: 130,
  y: 340, // starts in Engineering
  radius: 8,
  speed: 70, // slower than player
  currentRoom: 'engineering',

  // Movement
  waypoints: [],
  moving: false,

  // Task
  task: null,        // { type: 'repair'|'pickup'|'move', target: id, room: id }
  pendingTask: null,  // queued task to run after current one completes
  taskProgress: 0,
  taskDuration: 0,
  working: false,
  completing: false,
  idle: true,

  // Inventory
  inventory: [],

  // Personality state
  lastSpoke: 0,
  lastThink: 0,
  thinkInterval: 30, // seconds between proactive checks when idle
  startupDelay: 90, // don't auto-repair until player has explored
  recentRepairs: {}, // systemId → { time, status } of last repair (loop prevention)
  mood: 'nervous', // nervous, working, pleased, panicking

  // Ambient chatter
  ambientTimer: 0,
  ambientInterval: 60, // seconds between ambient comments — starts slow
  ambientRunning: false,

  // Physical observations — things REX has seen with his own eyes
  observations: [],
  observedRooms: {}, // roomId → last observation time

  // Room graph for pathfinding
  roomCenters: {
    bridge: { x: 130, y: 100 },
    life_support: { x: 390, y: 100 },
    medbay: { x: 650, y: 100 },
    engineering: { x: 130, y: 340 },
    cargo: { x: 390, y: 340 },
  },

  connections: [
    { rooms: ['bridge', 'life_support'], mid: { x: 260, y: 100 } },
    { rooms: ['life_support', 'medbay'], mid: { x: 520, y: 100 } },
    { rooms: ['bridge', 'engineering'], mid: { x: 130, y: 220 } },
    { rooms: ['life_support', 'cargo'], mid: { x: 390, y: 220 } },
    { rooms: ['engineering', 'cargo'], mid: { x: 260, y: 340 } },
  ],

  adjacency: {
    bridge: ['life_support', 'engineering'],
    life_support: ['bridge', 'medbay', 'cargo'],
    medbay: ['life_support'],
    engineering: ['bridge', 'cargo'],
    cargo: ['life_support', 'engineering'],
  },

  // Find shortest room path via BFS
  findPath(from, to) {
    if (from === to) return [from];
    const queue = [[from]];
    const visited = new Set([from]);
    while (queue.length > 0) {
      const path = queue.shift();
      const current = path[path.length - 1];
      for (const neighbor of this.adjacency[current] || []) {
        if (neighbor === to) return [...path, neighbor];
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push([...path, neighbor]);
        }
      }
    }
    return null;
  },

  // Get corridor midpoint between two adjacent rooms
  getCorridorMid(roomA, roomB) {
    const conn = this.connections.find(c =>
      c.rooms.includes(roomA) && c.rooms.includes(roomB)
    );
    return conn ? conn.mid : null;
  },

  // Build waypoint list from current position to target room
  buildWaypoints(targetRoom) {
    // Reject moves to sealed rooms
    const targetRoomObj = Ship.getRoomById(targetRoom);
    if (targetRoomObj && targetRoomObj.sealed) {
      console.warn(`[REX] Target room ${targetRoom} is sealed — cannot enter`);
      Chat.addMessage('droid', `${targetRoomObj.name} is sealed, sir. Can't get in.`);
      this.task = null;
      this.idle = true;
      return [];
    }

    const fromRoom = this.currentRoom || this.getNearestRoom();
    const roomPath = this.findPath(fromRoom, targetRoom);
    if (!roomPath || roomPath.length < 2) return [];

    const wps = [];
    for (let i = 0; i < roomPath.length - 1; i++) {
      const mid = this.getCorridorMid(roomPath[i], roomPath[i + 1]);
      if (mid) wps.push({ ...mid });
      wps.push({ ...this.roomCenters[roomPath[i + 1]] });
    }
    return wps;
  },

  getNearestRoom() {
    let closest = 'engineering';
    let closestDist = Infinity;
    for (const [id, center] of Object.entries(this.roomCenters)) {
      const d = Math.sqrt((this.x - center.x) ** 2 + (this.y - center.y) ** 2);
      if (d < closestDist) {
        closestDist = d;
        closest = id;
      }
    }
    return closest;
  },

  // Give the droid an order
  assignTask(type, targetId, targetRoom) {
    this.task = { type, target: targetId, room: targetRoom };
    this.working = false;
    this.taskProgress = 0;
    this.idle = false;

    // Set task duration based on type
    if (type === 'repair') {
      // Check if we have the right item — if not, jury-rig takes longer
      const neededItem = this.systemToItem[targetId];
      const hasItem = neededItem && this.inventory.find(i => i.id === neededItem);
      this.task.juryRig = neededItem && !hasItem;
      this.taskDuration = this.task.juryRig ? 15 : 5; // jury-rig: 15s, normal: 5s
    } else if (type === 'pickup') this.taskDuration = 1;
    else this.taskDuration = 0;

    // Build path to target room
    const room = targetRoom || this.findSystemRoom(targetId);
    if (room && room !== this.currentRoom) {
      this.waypoints = this.buildWaypoints(room);
      this.moving = true;
    } else {
      this.waypoints = [];
      this.moving = false;
      this.startWork();
    }
  },

  findSystemRoom(sysId) {
    const sys = Ship.getSystemById(sysId);
    if (sys) return sys.room;
    const item = Ship.items.find(i => i.id === sysId);
    if (item) return item.room;
    return null;
  },

  startWork() {
    if (!this.task) return;
    this.working = true;
    this.taskProgress = 0;
    this.mood = 'working';
  },

  async completeTask() {
    if (!this.task) { this.completing = false; return; }

    let resultText = null;

    if (this.task.type === 'repair') {
      // LLM-driven repair
      const llmResult = await Agents.callRexRepair(this.task);
      if (llmResult) {
        resultText = llmResult.narration;
        Chat.addMessage('droid', llmResult.narration);
      } else {
        // Fallback: generic repair
        const sys = Ship.getSystemById(this.task.target);
        if (sys && sys.status !== 'operational') {
          sys.health = Math.min(100, sys.health + 30);
          if (sys.health > 70) sys.status = 'operational';
          Ship.removeConditionsForSystem(this.task.target);
          resultText = `Repaired ${sys.name}. Health: ${sys.health}%.`;
        } else {
          resultText = `${sys?.name || 'System'} doesn't seem to need repairs.`;
        }
        Chat.addMessage('droid', resultText);
      }
    } else {
      resultText = this.executeTask(this.task);
      if (resultText) {
        Chat.addMessage('system', `REX: ${resultText}`);
      }
    }

    // Track what we just repaired + notify ARIA of significant repairs
    if (this.task.type === 'repair' && this.task.target) {
      const sys = Ship.getSystemById(this.task.target);
      this.recentRepairs[this.task.target] = {
        time: Ship.state.time,
        status: sys ? sys.status : null,
      };
      if (sys && sys.status === 'operational') {
        Agents.notifyAriaOfRepair(sys.name, resultText || 'system restored');
      }
    }
    this.task = null;
    this.working = false;
    this.completing = false;
    this.taskProgress = 0;
    this.updateMood();

    // Auto-continue with pending task
    if (this.pendingTask) {
      const next = this.pendingTask;
      this.pendingTask = null;
      this.assignTask(next.type, next.target, next.room);
      return;
    }

    this.idle = true;
    Agents.logAction(`REX completed task`);
    Agents.checkDiaryTrigger('firstRepair', `First repair completed: ${resultText || 'system fixed'}`);

    // Proactively look for next problem to fix
    setTimeout(() => this.thinkAboutNextTask(), 2000);
  },

  // Item → system mapping
  itemToSystem: { coolant_canister: 'coolant', sealant: 'hull_patch', fuse: 'navigation' },
  systemToItem: { coolant: 'coolant_canister', hull_patch: 'sealant', navigation: 'fuse' },

  // REX proactively reports broken things — only auto-repairs in emergencies
  thinkAboutNextTask() {
    if (!this.idle || this.task || this.moving || this.working) return;
    // Don't auto-act during startup — let the player orient first
    if (Ship.state.time < this.startupDelay) return;

    // Find systems that need attention (skip ones the player is near or recently reported)
    const playerNearSys = Ship.getNearbySystem(Game.player.x, Game.player.y);
    const now = Ship.state.time;
    const broken = Ship.systems.filter(s => {
      if (s === playerNearSys) return false;
      const prev = this.recentRepairs[s.id];
      if (prev && s.status === prev.status) return false;
      if (s.status !== 'operational' && s.status !== 'sealed') return true;
      if (s.id === 'coolant' && s.leaking) return true;
      if (s.id === 'hull_patch' && Ship.getRoomById('cargo').hull < 100) return true;
      return false;
    });
    if (broken.length === 0) return;

    // Emergency auto-repair: only if reactor > 160C, O2 < 40%, or hull < 30%
    const emergency = Ship.state.reactorTemp > 160 || Ship.state.globalOxygen < 40
      || Ship.rooms.some(r => r.hull < 30);
    if (emergency) {
      const sys = broken[0];
      const neededItem = this.systemToItem[sys.id];
      if (neededItem && this.inventory.find(i => i.id === neededItem)) {
        Chat.addMessage('droid', `Emergency! Fixing ${sys.name} NOW.`);
        this.assignTask('repair', sys.id, sys.room);
        Agents.logAction(`REX emergency repairing ${sys.name}`);
        return;
      }
    }

    // Non-emergency: just report what's broken — wait for player orders
    const sys = broken[0];
    const room = Ship.getRoomById(sys.room);
    // Only report each system once
    if (!this._reported) this._reported = {};
    if (this._reported[sys.id] && now - this._reported[sys.id] < 120) return;
    this._reported[sys.id] = now;

    Chat.addMessage('droid', `Sir, ${sys.name} in ${room?.name} looks ${sys.status}. Orders?`);
    Agents.logAction(`REX reported ${sys.name} needs attention`);
  },

  executeTask(task) {
    if (task.type === 'pickup') {
      const item = Ship.items.find(i => i.id === task.target && !i.collected);
      if (item) {
        item.collected = true;
        this.inventory.push(item);
        return `Picked up ${item.name}. Carrying it for you, sir.`;
      }
      return 'I couldn\'t find that item. Perhaps someone already took it?';
    }

    if (task.type === 'move') {
      return `Arrived at ${Ship.getRoomById(this.currentRoom)?.name || 'destination'}. Awaiting orders, sir.`;
    }

    return null;
  },

  update(dt) {
    if (Ship.state.gameOver) return;
    this.updateMood();

    // Emergency: if stuck in sealed room with low O2, force escape
    if (!this.moving) {
      const currentRoomObj = Ship.getRoomById(this.currentRoom);
      if (currentRoomObj && currentRoomObj.sealed && currentRoomObj.oxygen < 30) {
        console.warn(`[REX] Trapped in sealed ${currentRoomObj.name} with ${currentRoomObj.oxygen.toFixed(0)}% O2 — forcing unseal`);
        currentRoomObj.sealed = false;
        Chat.addMessage('droid', `*forces ${currentRoomObj.name} door open* Can't breathe in here, sir!`);
        const safeRoom = Ship.rooms.find(r => !r.sealed && r.oxygen > 50 && r.id !== this.currentRoom);
        if (safeRoom) {
          this.task = null;
          this.working = false;
          this.pendingTask = null;
          this.assignTask('move', null, safeRoom.id);
        }
      }
    }

    // Movement along waypoints
    if (this.moving && this.waypoints.length > 0) {
      const target = this.waypoints[0];
      const dx = target.x - this.x;
      const dy = target.y - this.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < 3) {
        this.x = target.x;
        this.y = target.y;
        this.waypoints.shift();
        if (this.waypoints.length === 0) {
          this.moving = false;
          this.currentRoom = this.getNearestRoom();
          this.observeRoom(this.currentRoom);
          if (this.task && !this.working) {
            this.startWork();
          }
        }
      } else {
        const speed = this.speed * dt;
        this.x += (dx / dist) * speed;
        this.y += (dy / dist) * speed;
      }
    }

    // Working on task
    if (this.working && this.task && !this.completing) {
      this.taskProgress += dt;
      if (this.taskProgress >= this.taskDuration) {
        this.completing = true; // synchronous guard against re-entry
        this.completeTask();
      }
    }

    // Periodic proactive check when idle (wait for game to be ready)
    if (Game.gameReady && this.idle && !this.task && !this.moving) {
      this.lastThink += dt;
      if (this.lastThink >= this.thinkInterval) {
        this.lastThink = 0;
        this.thinkAboutNextTask();
      }
    } else {
      this.lastThink = 0;
    }

    // Ambient chatter when idle (wait for game to be ready)
    if (Game.gameReady) {
      this.ambientTimer += dt;
      if (this.ambientTimer >= this.ambientInterval && !this.ambientRunning) {
        this.ambientTimer = 0;
        this.ambientInterval = 20 + Math.random() * 20; // 20-40s, varies
        if (this.idle || this.working) {
          this.ambientRunning = true;
          Agents.callRexAmbient().finally(() => { this.ambientRunning = false; });
        }
      }
    }

    // Update current room
    const room = Ship.getRoomAt(this.x, this.y);
    if (room) this.currentRoom = room.id;
  },

  // Observe the current room — note anything unusual
  observeRoom(roomId) {
    const now = Ship.state.time;
    // Don't re-observe the same room within 60 seconds
    if (this.observedRooms[roomId] && now - this.observedRooms[roomId] < 60) return;
    this.observedRooms[roomId] = now;

    const room = Ship.getRoomById(roomId);
    if (!room) return;
    const notes = [];

    // Check systems in this room for anything unusual
    const roomSystems = Ship.systems.filter(s => s.room === roomId);
    for (const sys of roomSystems) {
      if (sys.status !== 'operational' && sys.status !== 'sealed') {
        notes.push(`${sys.name} looks ${sys.status} — physical damage visible`);
      }
      // Check for properties that shouldn't be there (LLM-created weirdness)
      for (const key of Object.keys(sys)) {
        if (!['id', 'name', 'room', 'x', 'y', 'status', 'health', 'powerOutput', 'powerDraw',
              'description', 'coolantLevel', 'leaking', 'leakRate', 'outputRate', 'efficiency'].includes(key)) {
          notes.push(`${sys.name} has unusual property: ${key} = ${sys[key]}`);
        }
      }
    }

    // Check room conditions
    const roomConds = Ship.conditions.filter(c => {
      if (!c.modifiers) return false;
      return c.modifiers.some(m => m.target.startsWith(`room.${roomId}`)) ||
             roomSystems.some(s => c.system === s.id);
    });
    for (const cond of roomConds) {
      notes.push(`Detected: ${cond.description}`);
    }

    // Check room state
    if (room.hull < 80) notes.push(`Hull damage visible — integrity at ${room.hull.toFixed(0)}%`);
    if (room.oxygen < 85) notes.push(`Air feels thin — O2 at ${room.oxygen.toFixed(0)}%`);
    if (!room.powered) notes.push(`Room is dark — no power`);

    // Room evidence (placed by Director/Systems Engine)
    if (room.evidence && room.evidence.length > 0) {
      for (const ev of room.evidence) {
        notes.push(ev);
      }
    }

    // Check for unusual room properties (LLM-created narrative objects)
    const knownRoomProps = ['id', 'name', 'x', 'y', 'w', 'h', 'color', 'oxygen', 'hull', 'powered', 'sealed', 'evidence'];
    for (const key of Object.keys(room)) {
      if (!knownRoomProps.includes(key)) {
        notes.push(`Unusual finding: ${key} — ${room[key]}`);
      }
    }

    // Dynamic objects in room
    const roomObjs = Ship.dynamicObjects.filter(o => o.room === roomId && !o.resolved);
    for (const obj of roomObjs) {
      notes.push(`Unusual object: ${obj.name} — ${obj.description}`);
    }

    // Items on floor
    const items = Ship.items.filter(i => i.room === roomId && !i.collected);
    for (const item of items) {
      notes.push(`Found ${item.name} on the floor`);
    }

    // Prune observations older than 120s
    this.observations = this.observations.filter(o => {
      const match = o.match(/\[T\+(\d+)s\]/);
      return match ? (now - parseInt(match[1])) < 120 : true;
    });

    if (notes.length > 0) {
      const obs = `[T+${Math.floor(now)}s] ${room.name}: ${notes.join('; ')}`;
      this.observations.push(obs);
      // Keep observations manageable
      if (this.observations.length > 15) this.observations.shift();

      // Proactively report significant findings immediately
      const hasEvidence = room.evidence && room.evidence.length > 0;
      const significant = hasEvidence || notes.some(n =>
        n.includes('damage visible') || n.includes('Detected:') ||
        n.includes('Hull damage') || n.includes('Unusual') ||
        n.includes('no power')
      );
      if (significant && !this.ambientRunning && Ship.state.time > 30) {
        this.ambientRunning = true;
        Agents.callRexAmbient().finally(() => { this.ambientRunning = false; });
      }
    }
  },

  // Derive mood from actual ship state, not narrative tension
  updateMood() {
    if (this.working) { this.mood = 'working'; return; }
    const temp = Ship.state.reactorTemp;
    const o2 = Ship.state.globalOxygen;
    const broken = Ship.systems.filter(s => s.status !== 'operational' && s.status !== 'sealed').length;
    if (temp > 160 || o2 < 40) { this.mood = 'panicking'; return; }
    if (temp > 120 || o2 < 70 || broken >= 3) { this.mood = 'nervous'; return; }
    if (broken === 0) { this.mood = 'pleased'; return; }
    this.mood = 'nervous';
  },

  // Get status for agent context
  getStatus() {
    let s = `Location: ${Ship.getRoomById(this.currentRoom)?.name || 'unknown'}`;
    s += ` | State: ${this.working ? 'WORKING' : this.moving ? 'MOVING' : 'IDLE'}`;
    if (this.task) {
      s += ` | Task: ${this.task.type} ${this.task.target}`;
      if (this.working) s += ` (${((this.taskProgress / this.taskDuration) * 100).toFixed(0)}%)`;
    }
    s += ` | Carrying: ${this.inventory.length > 0 ? this.inventory.map(i => i.name).join(', ') : 'nothing'}`;
    return s;
  },
};
