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
  idle: true,

  // Inventory
  inventory: [],

  // Personality state
  lastSpoke: 0,
  lastThink: 0,
  thinkInterval: 15, // seconds between proactive checks when idle
  recentRepairs: {}, // systemId → { time, status } of last repair (loop prevention)
  mood: 'nervous', // nervous, working, pleased, panicking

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

  completeTask() {
    if (!this.task) return;

    const result = this.executeTask(this.task);
    if (result) {
      Chat.addMessage('system', `REX: ${result}`);
    }

    // Track what we just repaired — store the status it had so we can detect new breaks
    if (this.task.type === 'repair' && this.task.target) {
      const sys = Ship.getSystemById(this.task.target);
      this.recentRepairs[this.task.target] = {
        time: Ship.state.time,
        status: sys ? sys.status : null,
      };
    }
    this.task = null;
    this.working = false;
    this.taskProgress = 0;
    this.mood = 'pleased';

    // Auto-continue with pending task (e.g., pickup → repair chain)
    if (this.pendingTask) {
      const next = this.pendingTask;
      this.pendingTask = null;
      this.assignTask(next.type, next.target, next.room);
      return;
    }

    this.idle = true;
    Agents.logAction(`REX completed task`);

    // Proactively look for next problem to fix
    setTimeout(() => this.thinkAboutNextTask(), 2000);
  },

  // Item → system mapping
  itemToSystem: { coolant_canister: 'coolant', sealant: 'hull_patch', fuse: 'navigation' },
  systemToItem: { coolant: 'coolant_canister', hull_patch: 'sealant', navigation: 'fuse' },

  // REX proactively finds broken things to fix
  thinkAboutNextTask() {
    if (!this.idle || this.task || this.moving || this.working) return;

    // Find systems that need attention (skip ones the player is near or recently repaired)
    const playerNearSys = Ship.getNearbySystem(Game.player.x, Game.player.y);
    const now = Ship.state.time;
    const broken = Ship.systems.filter(s => {
      if (s === playerNearSys) return false;
      // Don't retry if system is in the same broken state we just left it in
      const prev = this.recentRepairs[s.id];
      if (prev && s.status === prev.status) return false;
      if (s.status !== 'operational' && s.status !== 'sealed') return true;
      if (s.id === 'coolant' && s.leaking) return true;
      if (s.id === 'hull_patch' && Ship.getRoomById('cargo').hull < 100) return true;
      return false;
    });
    if (broken.length === 0) return;

    // Priority 1: something I already have the item for
    for (const sys of broken) {
      const neededItem = this.systemToItem[sys.id];
      if (neededItem && this.inventory.find(i => i.id === neededItem)) {
        Chat.addMessage('droid', `Sir, I still have the right part for the ${sys.name}. Heading over to fix it now, if you don't mind.`);
        this.assignTask('repair', sys.id, sys.room);
        Agents.logAction(`REX proactively repairing ${sys.name} (has item)`);
        return;
      }
    }

    // Priority 2: something I can grab an item for
    for (const sys of broken) {
      const neededItem = this.systemToItem[sys.id];
      if (neededItem) {
        const item = Ship.items.find(i => i.id === neededItem && !i.collected);
        if (item) {
          Chat.addMessage('droid', `I've noticed the ${sys.name} needs attention, sir. I'll grab the ${item.name} and get on it.`);
          this.pendingTask = { type: 'repair', target: sys.id, room: sys.room };
          this.assignTask('pickup', item.id, item.room);
          Agents.logAction(`REX proactively going to fix ${sys.name}`);
          return;
        }
      }
    }

    // Priority 3: jury-rig or generic repair (no item available)
    for (const sys of broken) {
      const neededItem = this.systemToItem[sys.id];
      if (neededItem) {
        // No item available — jury-rig it
        Chat.addMessage('droid', `No proper parts for the ${sys.name}, sir, but I'll jury-rig something. It'll take a bit longer.`);
      } else {
        Chat.addMessage('droid', `The ${sys.name} looks like it could use some work, sir. I'll see what I can do.`);
      }
      this.assignTask('repair', sys.id, sys.room);
      Agents.logAction(`REX proactively repairing ${sys.name}`);
      return;
    }
  },

  executeTask(task) {
    if (task.type === 'repair') {
      const sys = Ship.getSystemById(task.target);
      if (!sys) return 'I can\'t find that system!';

      // Coolant pump repair
      if (task.target === 'coolant') {
        const coolant = Ship.getSystemById('coolant');
        if (coolant.leaking) {
          const canister = this.inventory.find(i => i.id === 'coolant_canister');
          if (canister) {
            Ship.state.coolantLevel = Math.min(100, Ship.state.coolantLevel + 50);
            coolant.leaking = false;
            coolant.leakRate = 0;
            this.inventory = this.inventory.filter(i => i !== canister);
            Ship.removeConditionsForSystem('coolant');
            return 'Coolant canister applied and leak sealed! Oh, what a relief!';
          }
          // Jury-rig: slow the leak significantly but don't fully seal
          coolant.leakRate = Math.max(0.2, coolant.leakRate * 0.3);
          Ship.state.coolantLevel = Math.min(100, Ship.state.coolantLevel + 15);
          Ship.removeConditionsForSystem('coolant');
          return `Jury-rigged the valve with spare gasket material. Leak down to ${coolant.leakRate.toFixed(1)}/s and topped off a bit. It won't hold forever, sir, but it should buy us time.`;
        }
        return 'The coolant pump seems to be functioning normally. No leak detected.';
      }

      // Hull patch
      if (task.target === 'hull_patch') {
        const cargo = Ship.getRoomById('cargo');
        const hullSys = Ship.getSystemById('hull_patch');
        if (cargo.hull < 100 || hullSys.status === 'damaged') {
          const sealant = this.inventory.find(i => i.id === 'sealant');
          if (sealant) {
            cargo.hull = Math.min(100, cargo.hull + 50);
            hullSys.status = 'operational';
            this.inventory = this.inventory.filter(i => i !== sealant);
            Ship.removeConditionsForSystem('hull_patch');
            return `Hull breach sealed! Integrity at ${cargo.hull.toFixed(0)}%. Dreadful business, but it\'s done.`;
          }
          // Jury-rig: partial patch with whatever's available
          cargo.hull = Math.min(100, cargo.hull + 25);
          if (cargo.hull > 70) hullSys.status = 'operational';
          Ship.removeConditionsForSystem('hull_patch');
          return `Welded some scrap plating over the breach. Hull at ${cargo.hull.toFixed(0)}%. Proper sealant would be better, but this should hold, sir.`;
        }
        return 'The hull panel appears intact. Nothing to repair here.';
      }

      // Navigation
      if (task.target === 'navigation') {
        const nav = Ship.getSystemById('navigation');
        if (nav.status === 'degraded' || nav.status !== 'operational') {
          const fuse = this.inventory.find(i => i.id === 'fuse');
          if (fuse) {
            nav.status = 'operational';
            nav.health = 100;
            this.inventory = this.inventory.filter(i => i !== fuse);
            Ship.removeConditionsForSystem('navigation');
            return 'Fuse replaced! Navigation should be back to full operation. Oh, thank goodness.';
          }
          // Jury-rig: bypass the fuse circuit
          nav.health = Math.min(80, nav.health + 40);
          if (nav.health > 60) nav.status = 'operational';
          Ship.removeConditionsForSystem('navigation');
          return `Bypassed the blown fuse with a wire bridge. Health at ${nav.health}%. It's not ideal — a proper fuse would be much safer, sir.`;
        }
        return 'Navigation appears to be working, sir.';
      }

      // Generic repair for any non-operational system
      if (sys.status !== 'operational' && sys.status !== 'sealed') {
        sys.health = Math.min(100, sys.health + 30);
        if (sys.health > 70) sys.status = 'operational';
        Ship.removeConditionsForSystem(task.target);
        return `Repaired ${sys.name}. Health now at ${sys.health.toFixed(0)}%. Not my finest work, but it should hold.`;
      }

      return `${sys.name} doesn\'t seem to need repairs at the moment, sir.`;
    }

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
    if (this.working && this.task) {
      this.taskProgress += dt;
      if (this.taskProgress >= this.taskDuration) {
        this.completeTask();
      }
    }

    // Periodic proactive check when idle
    if (this.idle && !this.task && !this.moving) {
      this.lastThink += dt;
      if (this.lastThink >= this.thinkInterval) {
        this.lastThink = 0;
        this.thinkAboutNextTask();
      }
    } else {
      this.lastThink = 0;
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

    // Items on floor
    const items = Ship.items.filter(i => i.room === roomId && !i.collected);
    for (const item of items) {
      notes.push(`Found ${item.name} on the floor`);
    }

    if (notes.length > 0) {
      const obs = `[T+${Math.floor(now)}s] ${room.name}: ${notes.join('; ')}`;
      this.observations.push(obs);
      // Keep observations manageable
      if (this.observations.length > 15) this.observations.shift();
    }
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
