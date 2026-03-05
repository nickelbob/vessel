// Task list — populated by ARIA via [TODO: description | priority] tags
const Todos = {
  tasks: [],
  container: null,
  nextId: 1,

  init() {
    this.container = document.getElementById('task-list');
  },

  // Parse [TODO: description | priority] from ARIA response text
  // Returns text with TODO tags stripped
  parseResponse(text) {
    if (!text) return text;
    const todoRegex = /\[TODO:\s*(.+?)\s*\|\s*(critical|high|medium|low)\s*\]/gi;
    let match;
    while ((match = todoRegex.exec(text)) !== null) {
      this.addTask(match[1].trim(), match[2].toLowerCase());
    }
    return text.replace(todoRegex, '').trim();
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

  // Auto-dismiss tasks when conditions are met
  checkCompletion() {
    const toRemove = [];
    for (const task of this.tasks) {
      const desc = task.description.toLowerCase();
      // Coolant fixed
      if ((desc.includes('coolant') || desc.includes('leak')) && !Ship.getSystemById('coolant').leaking) {
        toRemove.push(task.id);
      }
      // Hull patched
      if ((desc.includes('hull') || desc.includes('breach')) && Ship.getRoomById('cargo').hull >= 100) {
        toRemove.push(task.id);
      }
      // Navigation fixed
      if ((desc.includes('nav') || desc.includes('fuse')) && Ship.getSystemById('navigation').status === 'operational') {
        toRemove.push(task.id);
      }
      // Drift stabilized
      if (desc.includes('drift') && Ship.state.driftDistance > 900) {
        toRemove.push(task.id);
      }
      // Reactor temp
      if (desc.includes('reactor') && desc.includes('temp') && Ship.state.reactorTemp < 120) {
        toRemove.push(task.id);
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
