// Task list — populated by ARIA via [TODO: description | priority] tags
const Todos = {
  tasks: [],
  container: null,
  nextId: 1,

  init() {
    this.container = document.getElementById('task-list');
  },

  // Parse [TODO: description | priority] and [REMOVE_TODO: partial text] from ARIA response text
  // Returns text with tags stripped
  parseResponse(text) {
    if (!text) return text;
    const todoRegex = /\[TODO:\s*(.+?)\s*\|\s*(critical|high|medium|low)\s*\]/gi;
    let match;
    while ((match = todoRegex.exec(text)) !== null) {
      this.addTask(match[1].trim(), match[2].toLowerCase());
    }
    // [REMOVE_TODO: partial match text] — fuzzy remove
    const removeRegex = /\[REMOVE_TODO:\s*(.+?)\s*\]/gi;
    while ((match = removeRegex.exec(text)) !== null) {
      const key = match[1].toLowerCase();
      const found = this.tasks.find(t => t.description.toLowerCase().includes(key));
      if (found) this.removeTask(found.id);
    }
    return text.replace(todoRegex, '').replace(removeRegex, '').trim();
  },

  addTask(description, priority) {
    // Don't add duplicates (fuzzy match on first 20 chars)
    const key = description.toLowerCase().slice(0, 20);
    if (this.tasks.some(t => t.description.toLowerCase().slice(0, 20) === key)) return;

    this.tasks.push({
      id: this.nextId++,
      description,
      priority,
      time: Date.now(),
    });
    this.render();
  },

  removeTask(id) {
    this.tasks = this.tasks.filter(t => t.id !== id);
    this.render();
  },

  // Keyword → system ID mapping for auto-dismiss
  _systemKeywords: {
    coolant: ['coolant', 'leak', 'coolant pump'],
    hull_patch: ['hull', 'breach', 'sealant'],
    navigation: ['nav', 'fuse', 'gyro', 'course', 'drift'],
    reactor: ['reactor', 'temp', 'overheat', 'power output'],
    o2gen: ['o2', 'oxygen', 'o2 gen', 'generator'],
    scrubbers: ['scrubber', 'co2', 'air quality', 'filtration'],
    comms: ['comms', 'signal', 'antenna', 'communication'],
    medbay_station: ['medbay', 'med station', 'medical'],
  },

  // Auto-dismiss tasks when conditions are met
  checkCompletion() {
    const toRemove = [];
    const now = Date.now();
    for (const task of this.tasks) {
      const desc = task.description.toLowerCase();

      // Check each system — if task mentions it and system is operational, dismiss
      for (const [sysId, keywords] of Object.entries(this._systemKeywords)) {
        if (keywords.some(kw => desc.includes(kw))) {
          const sys = Ship.getSystemById(sysId);
          if (!sys) continue;
          // System-specific checks
          if (sysId === 'coolant' && !sys.leaking && sys.status === 'operational') { toRemove.push(task.id); break; }
          else if (sysId === 'hull_patch' && Ship.getRoomById('cargo').hull >= 100) { toRemove.push(task.id); break; }
          else if (sysId === 'navigation' && sys.status === 'operational' && Ship.state.driftSpeed < 1) { toRemove.push(task.id); break; }
          else if (sys.status === 'operational') { toRemove.push(task.id); break; }
        }
      }

      // Generic "inspect/check" tasks — dismiss if player has visited the mentioned room
      if (!toRemove.includes(task.id) && (desc.includes('inspect') || desc.includes('check'))) {
        for (const room of Ship.rooms) {
          if (desc.includes(room.name.toLowerCase())) {
            const roomSystems = Ship.systems.filter(s => s.room === room.id);
            if (roomSystems.every(s => s.status === 'operational')) {
              toRemove.push(task.id);
              break;
            }
          }
        }
      }

      // Stale task auto-dismiss: older than 4 minutes + ship is stable
      if (!toRemove.includes(task.id) && (now - task.time) > 240000) {
        const allOk = Ship.systems.every(s => s.status === 'operational' || s.status === 'sealed');
        if (allOk && Ship.state.driftSpeed < 1 && Ship.state.globalOxygen > 80) {
          toRemove.push(task.id);
        }
      }
    }
    if (toRemove.length > 0) {
      this.tasks = this.tasks.filter(t => !toRemove.includes(t.id));
      this.render();
    }
  },

  render() {
    if (!this.container) return;
    if (this.tasks.length === 0) {
      this.container.innerHTML = '';
      return;
    }

    // Sort: critical first, then high, medium, low
    const order = { critical: 0, high: 1, medium: 2, low: 3 };
    const sorted = [...this.tasks].sort((a, b) => order[a.priority] - order[b.priority]);

    this.container.innerHTML = sorted.map(t => `
      <div class="task-item task-${t.priority}" data-id="${t.id}">
        <span class="task-dot">●</span>
        <span class="task-desc">${t.description}</span>
        <span class="task-x" title="Dismiss">✕</span>
      </div>
    `).join('');

    // Click to dismiss
    this.container.querySelectorAll('.task-x').forEach(el => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = parseInt(el.parentElement.dataset.id);
        this.removeTask(id);
      });
    });
  },
};
