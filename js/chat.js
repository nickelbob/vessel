const Chat = {
  messages: [],
  recentLog: [], // last N messages for agent context
  container: null,
  input: null,
  isProcessing: false,
  useRealAI: true, // set to false to use stubs
  loading: true, // suppress speech during loading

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

    Speech.init();
    this.addMessage('system', 'ARIA online. Systems check in progress...');

    // Instant greeting while Director plans the scenario
    this.addMessage('ai', "Good morning, Captain. Welcome back from cryo. Give me a moment to run diagnostics...");

    // Director plans arc + scenario, then ARIA gives a unique situational briefing
    if (this.useRealAI) {
      this.getInitialBriefing();
    }
  },

  setLoadingProgress(percent, status) {
    const fill = document.getElementById('loading-bar-fill');
    const text = document.getElementById('loading-status');
    if (fill) fill.style.width = percent + '%';
    if (text) text.textContent = status;
  },

  dismissLoading() {
    const overlay = document.getElementById('loading-overlay');
    if (!overlay) return;
    overlay.classList.add('fade-out');
    setTimeout(() => overlay.classList.add('hidden'), 600);
  },

  async getInitialBriefing() {
    this.setLoadingProgress(10, 'Planning scenario...');
    await Agents.initDirectorArc();
    this.setLoadingProgress(50, 'Scenario ready. Waking ARIA...');

    // If Director didn't set up a scenario, use hardcoded fallback
    const hasDamage = Ship.systems.some(s => s.status !== 'operational' || (s.id === 'coolant' && s.leaking));
    if (!hasDamage) {
      Ship.initScenario();
    }

    this.setLoadingProgress(60, 'ARIA running diagnostics...');
    const removeThinking = this.showThinking('ARIA');
    let response = await Agents.callAria("I just woke up from cryo. What's the ship status? Brief me. (Remember to add TODO items for anything that needs attention.)");
    removeThinking();
    this.setLoadingProgress(90, 'Systems online.');
    if (response) {
      this.parseActions(response);
      response = Todos.parseResponse(response);
      response = Panels.parseResponse(response);
      this.addMessage('ai', response);
    }

    this._briefingResponse = response;
    this.setLoadingProgress(100, 'Ready.');

    // Dismiss loading screen, then show diary as the intro
    this.dismissLoading();

    // Open diary overlay with "Begin" button at the bottom
    Game.renderDiary();
    const diaryOverlay = document.getElementById('diary-overlay');
    const diaryEl = document.getElementById('diary');
    diaryOverlay.classList.add('open');

    // Hide the normal close button, add a Begin button
    const diaryClose = document.getElementById('diary-close');
    if (diaryClose) diaryClose.style.display = 'none';
    const beginBtn = document.createElement('button');
    beginBtn.id = 'diary-begin';
    beginBtn.textContent = 'Begin';
    beginBtn.style.cssText = 'display:block;margin:20px auto 0;padding:10px 30px;background:none;border:1px solid #c8a050;color:#c8a050;font-family:Courier New,monospace;font-size:14px;letter-spacing:2px;cursor:pointer;text-transform:uppercase;';
    diaryEl.appendChild(beginBtn);

    // Scroll to top — player reads from beginning
    diaryEl.scrollTop = 0;

    // Wait for user to click Begin (provides gesture for audio)
    await new Promise(resolve => {
      beginBtn.addEventListener('click', resolve, { once: true });
    });

    // Clean up and start game
    beginBtn.remove();
    if (diaryClose) diaryClose.style.display = '';
    diaryOverlay.classList.remove('open');

    this.loading = false;
    Ambience.createAmbience();
    if (this._briefingResponse) {
      Speech.speak('ai', Speech.cleanText(this._briefingResponse));
    }

    Game.gameReady = true;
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
    // Strip action/markup tags from display text
    const display = text.replace(/\[DROID:[^\]]*\]/g, '').replace(/\[ACTION:[^\]]*\]/g, '').replace(/\[TODO:[^\]]*\]/g, '').replace(/\[REMOVE_TODO:[^\]]*\]/g, '').replace(/\[PANEL:[^\]]*\][\s\S]*?\[\/PANEL\]/g, '').replace(/\s{2,}/g, ' ').trim();
    if (type === 'ai') {
      div.textContent = `ARIA: ${display}`;
    } else if (type === 'droid') {
      div.textContent = `REX: ${display}`;
    } else if (type === 'player') {
      div.textContent = `You: ${text}`;
    } else if (type === 'ambient') {
      div.textContent = text;
    } else {
      div.textContent = `[${text}]`;
    }
    this.container.appendChild(div);
    this.container.scrollTop = this.container.scrollHeight;
    if (!this.loading) Speech.speak(type, display);
  },

  async sendMessage() {
    const text = this.input.value.trim().slice(0, 500);
    if (!text) return;

    this.input.value = '';
    this.addMessage('player', text);
    this.isProcessing = true;
    Agents.logAction(`Said: "${text}"`);

    // Log player message to server so it appears in game logs
    fetch('/api/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'PLAYER', message: text }),
    }).catch(() => {});

    const mentionsRex = /\brex\b/i.test(text);

    try {
      // If Rex is mentioned, send to Rex
      if (mentionsRex && this.useRealAI) {
        const removeRexThinking = this.showThinking('REX');
        const rexResponse = await Agents.callRex(text);
        removeRexThinking();
        if (rexResponse) {
          Agents.parseDroidActions(rexResponse, true);
          // Suppress auto-think so REX follows player's order, not auto-detect
          Droid.lastThink = -10;
          this.addMessage('droid', rexResponse);
        } else {
          this.addMessage('droid', 'Oh dear, I seem to be having communication difficulties, sir.');
        }
      }

      // Send to ARIA unless she's offline
      if (Ship.state.ariaAvailable) {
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
      }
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
      // ARIA go_offline — no confirmation needed
      if (action === 'go_offline') {
        const durMatch = args.match(/duration=(\d+)/);
        const duration = durMatch ? parseInt(durMatch[1]) : 300;
        Ship.state.ariaAvailable = false;
        this.addMessage('system', `ARIA offline for ${duration} seconds.`);
        Agents.logAction(`ARIA went offline for ${duration}s`);
        setTimeout(() => {
          Ship.state.ariaAvailable = true;
          this.addMessage('system', 'ARIA back online.');
          Agents.logAction('ARIA back online');
        }, duration * 1000);
        continue;
      }
      if (Ship.actions[action]) {
        this.showActionConfirm(action, args);
      }
    }
  },

  showActionConfirm(action, args) {
    const div = document.createElement('div');
    div.className = 'msg msg-system msg-action-confirm';
    const label = `${action.replace(/_/g, ' ')}${args ? ' ' + args : ''}`;
    div.innerHTML = `<span>ARIA proposes: <b>${label}</b></span> <button class="action-approve">Approve</button> <button class="action-deny">Deny</button>`;
    this.container.appendChild(div);
    this.container.scrollTop = this.container.scrollHeight;

    div.querySelector('.action-approve').onclick = () => {
      div.innerHTML = `[Approved: ${label}]`;
      this.executeAction(action, args);
    };
    div.querySelector('.action-deny').onclick = () => {
      div.innerHTML = `[Denied: ${label}]`;
      Agents.logAction(`Denied ARIA action: ${action} ${args}`);
    };
  },

  executeAction(action, args) {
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
    } else if (action === 'seal_room') {
      result = Ship.actions.seal_room(params.room || args.trim());
    } else if (action === 'unseal_room') {
      result = Ship.actions.unseal_room(params.room || args.trim());
    }
    if (result) {
      this.addMessage('system', result);
      Agents.logAction(`ARIA action: ${action} ${args}`);
    }
  },

  // Fallback stubs if API is unavailable
  stubResponse(userMessage) {
    const msg = userMessage.toLowerCase();
    if (msg.includes('status') || msg.includes('report')) {
      return `Reactor at ${Ship.state.reactorTemp.toFixed(0)} degrees, coolant at ${Ship.state.coolantLevel.toFixed(0)} percent. Hull breach in Cargo Bay. Drifting at ${Ship.state.driftSpeed.toFixed(1)} meters per second. Fix the coolant leak first.`;
    }
    if (msg.includes('help') || msg.includes('what should')) {
      return `1) Engineering: fix coolant leak. 2) Cargo Bay: seal hull breach. 3) Bridge: fix navigation. WASD to move, E to interact.`;
    }
    return `Copy. Reactor's at ${Ship.state.reactorTemp.toFixed(0)} degrees. Focus on the coolant leak in Engineering.`;
  }
};
