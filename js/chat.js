const Chat = {
  messages: [],
  recentLog: [], // last N messages for agent context
  container: null,
  input: null,
  isProcessing: false,
  useRealAI: true, // set to false to use stubs

  init() {
    this.container = document.getElementById('chat-messages');
    this.input = document.getElementById('chat-input');
    const sendBtn = document.getElementById('chat-send');

    this.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !this.isProcessing) this.sendMessage();
    });
    sendBtn.addEventListener('click', () => {
      if (!this.isProcessing) this.sendMessage();
    });

    this.addMessage('system', 'ARIA online. Systems check in progress...');

    // Wait for Director to plan narrative arc, THEN give ARIA's opening
    if (this.useRealAI) {
      this.getInitialMessage();
    } else {
      this.addMessage('ai', "Good morning, Captain. Systems are mostly nominal. Minor coolant fluctuation in Engineering and navigation could use a tune-up, but nothing urgent. Take a look around — REX is in Engineering if you need him.");
    }
  },

  async getInitialMessage() {
    // Wait for Director arc to be planned first
    this.addMessage('system', 'Running diagnostics...');
    await Agents.initDirectorArc();

    const removeThinking = this.showThinking('ARIA');
    let response = await Agents.callAria("I just woke up from cryo. How's the ship? Give me a calm overview — no rush. (Remember to add TODO items for anything that needs fixing.)");
    removeThinking();
    if (response) {
      this.parseActions(response);
      response = Todos.parseResponse(response);
      response = Panels.parseResponse(response);
      this.addMessage('ai', response);
    } else {
      this.addMessage('ai', "Good morning, Captain. Mostly nominal. Small coolant fluctuation in Engineering, navigation needs a fuse. Nothing urgent yet. REX is standing by in Engineering.");
    }
  },

  // Show a "thinking..." indicator, returns a remove function
  showThinking(agent) {
    const div = document.createElement('div');
    div.className = `msg msg-${agent === 'REX' ? 'droid' : 'ai'} msg-thinking`;
    div.innerHTML = `<span class="thinking-name">${agent}</span> <span class="thinking-dots">is thinking<span class="dots"></span></span>`;
    this.container.appendChild(div);
    this.container.scrollTop = this.container.scrollHeight;
    // Animate dots
    let dotCount = 0;
    const interval = setInterval(() => {
      dotCount = (dotCount + 1) % 4;
      const dots = div.querySelector('.dots');
      if (dots) dots.textContent = '.'.repeat(dotCount);
    }, 400);
    return () => {
      clearInterval(interval);
      if (div.parentNode) div.remove();
    };
  },

  addMessage(type, text) {
    this.messages.push({ type, text, time: Date.now() });
    // Track recent messages for agent context
    const labels = { player: 'Captain', ai: 'ARIA', droid: 'REX', system: 'SYSTEM' };
    this.recentLog.push(`${labels[type] || 'SYSTEM'}: ${text}`);
    if (this.recentLog.length > 10) this.recentLog.shift();
    const div = document.createElement('div');
    div.className = `msg msg-${type}`;
    if (type === 'ai') {
      div.textContent = `ARIA: ${text}`;
    } else if (type === 'droid') {
      div.textContent = `REX: ${text}`;
    } else if (type === 'player') {
      div.textContent = `You: ${text}`;
    } else if (type === 'ambient') {
      div.textContent = text;
    } else {
      div.textContent = `[${text}]`;
    }
    this.container.appendChild(div);
    this.container.scrollTop = this.container.scrollHeight;
  },

  async sendMessage() {
    const text = this.input.value.trim().slice(0, 500);
    if (!text) return;

    this.input.value = '';
    this.addMessage('player', text);
    this.isProcessing = true;
    Agents.logAction(`Said: "${text}"`);

    const mentionsRex = /\brex\b/i.test(text);

    try {
      // If Rex is mentioned, send to Rex
      if (mentionsRex && this.useRealAI) {
        const removeRexThinking = this.showThinking('REX');
        const rexResponse = await Agents.callRex(text);
        removeRexThinking();
        if (rexResponse) {
          Agents.parseDroidActions(rexResponse);
          this.addMessage('droid', rexResponse);
        } else {
          this.addMessage('droid', 'Oh dear, I seem to be having communication difficulties, sir.');
        }
      }

      // Always send to ARIA (she's always listening)
      let ariaResponse;
      const removeAriaThinking = this.showThinking('ARIA');
      if (this.useRealAI) {
        ariaResponse = await Agents.callAria(text);
      }
      removeAriaThinking();
      if (!ariaResponse) {
        ariaResponse = this.stubResponse(text);
      }
      this.parseActions(ariaResponse);
      ariaResponse = Todos.parseResponse(ariaResponse);
      ariaResponse = Panels.parseResponse(ariaResponse);
      this.addMessage('ai', ariaResponse);
    } catch (e) {
      this.addMessage('system', 'Comm error: ' + e.message);
    }

    this.isProcessing = false;
    this.input.focus();
  },

  parseActions(text) {
    if (!text) return;
    const actionRegex = /\[ACTION:\s*(\w+)(?:\s+(.+?))?\]/g;
    let match;
    while ((match = actionRegex.exec(text)) !== null) {
      const action = match[1];
      const args = match[2] || '';
      if (Ship.actions[action]) {
        const params = {};
        args.split(/\s+/).forEach(pair => {
          const [k, v] = pair.split('=');
          if (k && v) params[k] = v;
        });
        let result;
        if (action === 'reroute_power') {
          result = Ship.actions.reroute_power(params.from, params.to);
        } else if (action === 'reduce_reactor_pressure') {
          result = Ship.actions.reduce_reactor_pressure();
        } else if (action === 'restart_system') {
          result = Ship.actions.restart_system(params.system || args.trim());
        } else if (action === 'isolate_system') {
          result = Ship.actions.isolate_system(params.system || args.trim());
        } else if (action === 'purge_system') {
          result = Ship.actions.purge_system(params.system || args.trim());
        } else if (action === 'vent_room') {
          result = Ship.actions.vent_room(params.room || args.trim());
        }
        if (result) {
          this.addMessage('system', result);
          Agents.logAction(`ARIA action: ${action} ${args}`);
        }
      }
    }
  },

  // Fallback stubs if API is unavailable
  stubResponse(userMessage) {
    const msg = userMessage.toLowerCase();
    if (msg.includes('status') || msg.includes('report')) {
      return `Reactor at ${Ship.state.reactorTemp.toFixed(0)}°C, coolant at ${Ship.state.coolantLevel.toFixed(0)}%. Hull breach in Cargo Bay. Drifting at ${Ship.state.driftSpeed.toFixed(1)}m/s. Fix the coolant leak first.`;
    }
    if (msg.includes('help') || msg.includes('what should')) {
      return `1) Engineering: fix coolant leak. 2) Cargo Bay: seal hull breach. 3) Bridge: fix navigation. WASD to move, E to interact.`;
    }
    return `Copy. Reactor's at ${Ship.state.reactorTemp.toFixed(0)}°C. Focus on the coolant leak in Engineering.`;
  }
};
