// ARIA-generated UI panel system
// ARIA outputs [PANEL:id]{...json...}[/PANEL] blocks which get parsed and injected

const Panels = {
  container: null,
  activePanels: {},

  init() {
    this.container = document.getElementById('aria-panels');
  },

  // Parse ARIA response for panel definitions
  // Format: [PANEL:panel_id]{json with html, js, title, position}[/PANEL]
  parseResponse(text) {
    const panelRegex = /\[PANEL:(\w+)\]([\s\S]*?)\[\/PANEL\]/g;
    let match;
    const cleaned = text.replace(panelRegex, ''); // text without panel blocks
    while ((match = panelRegex.exec(text)) !== null) {
      const id = match[1];
      try {
        // Try to parse as JSON
        let def = match[2].trim();
        // Handle case where LLM wraps in markdown code fences
        def = def.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
        const panel = JSON.parse(def);
        this.createPanel(id, panel);
      } catch (e) {
        console.error('Panel parse error:', e, match[2]);
      }
    }
    return cleaned.trim();
  },

  createPanel(id, def) {
    // Remove existing panel with same id
    if (this.activePanels[id]) {
      this.activePanels[id].remove();
    }

    const panel = document.createElement('div');
    panel.className = 'aria-panel';
    panel.id = `aria-panel-${id}`;

    // Position
    const pos = def.position || { top: '80px', left: '60px' };
    Object.assign(panel.style, pos);

    // Header with title and close button
    const header = document.createElement('div');
    header.className = 'aria-panel-header';
    header.innerHTML = `<span>ARIA // ${def.title || id}</span>`;
    const closeBtn = document.createElement('button');
    closeBtn.className = 'aria-panel-close';
    closeBtn.textContent = 'X';
    closeBtn.onclick = () => this.removePanel(id);
    header.appendChild(closeBtn);
    panel.appendChild(header);

    // Body content
    const body = document.createElement('div');
    body.className = 'aria-panel-body';
    body.innerHTML = def.html || '';
    panel.appendChild(body);

    // Make draggable
    this.makeDraggable(panel, header);

    this.container.appendChild(panel);
    this.activePanels[id] = panel;

    // Execute JS in the panel's context with access to game state
    if (def.js) {
      try {
        // Create a sandboxed-ish execution context
        const panelAPI = {
          ship: Ship,
          game: Game,
          panel: body,
          panelEl: panel,
          setInterval: (fn, ms) => {
            const intervalId = setInterval(fn, ms);
            // Store so we can clean up when panel closes
            if (!panel._intervals) panel._intervals = [];
            panel._intervals.push(intervalId);
            return intervalId;
          },
          clearInterval: (id) => clearInterval(id),
          chat: (msg) => Chat.addMessage('system', msg),
          log: (msg) => Agents.logAction(`Panel/${id}: ${msg}`),
          close: () => this.removePanel(id),
        };

        const fn = new Function(
          'api', 'Ship', 'Game', 'Chat',
          def.js
        );
        fn(panelAPI, Ship, Game, Chat);
      } catch (e) {
        console.error('Panel JS error:', e);
        body.innerHTML += `<div class="panel-danger">Script error: ${e.message}</div>`;
      }
    }

    Chat.addMessage('system', `ARIA deployed: ${def.title || id}`);
    Agents.logAction(`ARIA created UI panel: ${def.title || id}`);
  },

  removePanel(id) {
    const panel = this.activePanels[id];
    if (panel) {
      // Clean up intervals
      if (panel._intervals) {
        panel._intervals.forEach(id => clearInterval(id));
      }
      panel.remove();
      delete this.activePanels[id];
    }
  },

  makeDraggable(panel, handle) {
    let offsetX, offsetY, dragging = false;
    handle.style.cursor = 'grab';
    handle.addEventListener('mousedown', (e) => {
      dragging = true;
      offsetX = e.clientX - panel.offsetLeft;
      offsetY = e.clientY - panel.offsetTop;
      handle.style.cursor = 'grabbing';
      e.preventDefault();
    });
    document.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      panel.style.left = (e.clientX - offsetX) + 'px';
      panel.style.top = (e.clientY - offsetY) + 'px';
    });
    document.addEventListener('mouseup', () => {
      dragging = false;
      handle.style.cursor = 'grab';
    });
  },
};
