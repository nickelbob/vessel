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
    if (type === 'repair') this.taskDuration = 5; // seconds
    else if (type === 'pickup') this.taskDuration = 1;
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

    // Priority 3: generic repair (no item needed)
    for (const sys of broken) {
      if (!this.systemToItem[sys.id]) {
        Chat.addMessage('droid', `The ${sys.name} looks like it could use some work, sir. I'll see what I can do.`);
        this.assignTask('repair', sys.id, sys.room);
        Agents.logAction(`REX proactively repairing ${sys.name}`);
        return;
      }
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
          // Check if droid has canister
          const canister = this.inventory.find(i => i.id === 'coolant_canister');
          if (canister) {
            Ship.state.coolantLevel = Math.min(100, Ship.state.coolantLevel + 50);
            coolant.leaking = false;
            coolant.leakRate = 0;
            this.inventory = this.inventory.filter(i => i !== canister);
            Ship.removeConditionsForSystem('coolant');
            return 'Coolant canister applied and leak sealed! Oh, what a relief!';
          }
          coolant.leakRate = Math.max(0.5, coolant.leakRate - 0.8);
          return `Tightened the valve as best I could. Leak rate down to ${coolant.leakRate.toFixed(1)}/s. A coolant canister would do the job properly, sir.`;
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
          return 'I need hull sealant to patch this breach, sir. I don\'t have any!';
        }
        return 'The hull panel appears intact. Nothing to repair here.';
      }

      // Navigation
      if (task.target === 'navigation') {
        const nav = Ship.getSystemById('navigation');
        if (nav.status === 'degraded') {
          const fuse = this.inventory.find(i => i.id === 'fuse');
          if (fuse) {
            nav.status = 'operational';
            nav.health = 100;
            this.inventory = this.inventory.filter(i => i !== fuse);
            Ship.removeConditionsForSystem('navigation');
            return 'Fuse replaced! Navigation should be back to full operation. Oh, thank goodness.';
          }
          return 'Navigation needs a 30-amp fuse replacement. I don\'t have one, I\'m afraid.';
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
