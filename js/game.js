const Game = {
  canvas: null,
  ctx: null,
  player: {
    x: 130,
    y: 100,
    radius: 8,
    speed: 120,
    health: 100,
    inventory: [],
  },
  keys: {},
  lastTime: 0,
  tickTimer: 0,
  paused: false,
  gameReady: false, // true after ARIA's initial briefing
  diaryOpen: false,
  diaryNotification: false,

  init() {
    // Start a fresh server log for this playthrough
    fetch('/api/reset', { method: 'POST' }).catch(() => {});

    this.canvas = document.getElementById('game-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.resizeCanvas();
    window.addEventListener('resize', () => this.resizeCanvas());

    window.addEventListener('keydown', (e) => {
      const key = e.key.toLowerCase();
      const chatInput = document.getElementById('chat-input');
      const inChat = document.activeElement === chatInput;

      // Tab or / to focus chat from game
      if (!inChat && (key === 'tab' || key === '/')) {
        e.preventDefault();
        chatInput.focus();
        return;
      }

      // Escape to close modal, diary, leave chat, or toggle pause
      if (key === 'escape') {
        if (InspectModal.isOpen) {
          InspectModal.close();
          e.preventDefault();
          return;
        }
        if (this.diaryOpen) {
          this.toggleDiary();
        } else if (inChat) {
          chatInput.blur();
        } else {
          this.paused = !this.paused;
          if (this.paused) { Ambience.suspend(); } else { Ambience.resume(); }
          Chat.addMessage('system', this.paused ? 'PAUSED — press ESC to resume' : 'RESUMED');
        }
        e.preventDefault();
        return;
      }

      // J to toggle diary
      if (key === 'j' && !inChat) {
        this.toggleDiary();
        e.preventDefault();
        return;
      }

      // M to toggle audio (speech + ambience)
      if (key === 'm' && !inChat) {
        const on = Speech.toggle();
        Ambience.toggle();
        Chat.addMessage('system', on ? 'Audio enabled' : 'Audio muted');
        e.preventDefault();
        return;
      }

      this.keys[key] = true;
      if (key === 'e') this.interact();
      if (!inChat) {
        if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) {
          e.preventDefault();
        }
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys[e.key.toLowerCase()] = false;
    });

    // Click on canvas to unfocus chat
    this.canvas.addEventListener('click', () => {
      document.getElementById('chat-input').blur();
    });

    Todos.init();
    Panels.init();
    InspectModal.init();
    Chat.init();

    // Diary close handlers
    document.getElementById('diary-close').addEventListener('click', () => this.toggleDiary());
    document.getElementById('diary-overlay').addEventListener('click', (e) => {
      if (e.target.id === 'diary-overlay') this.toggleDiary();
    });

    this.lastTime = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  },

  loop(time) {
    const dt = Math.min((time - this.lastTime) / 1000, 0.1); // cap dt
    this.lastTime = time;
    if (!this.paused) {
      this.update(dt);
    }
    this.render();
    requestAnimationFrame((t) => this.loop(t));
  },

  update(dt) {
    if (Ship.state.gameOver) return;

    // Movement (only when chat not focused)
    if (document.activeElement !== document.getElementById('chat-input')) {
      let dx = 0, dy = 0;
      if (this.keys['w'] || this.keys['arrowup']) dy = -1;
      if (this.keys['s'] || this.keys['arrowdown']) dy = 1;
      if (this.keys['a'] || this.keys['arrowleft']) dx = -1;
      if (this.keys['d'] || this.keys['arrowright']) dx = 1;

      if (dx !== 0 || dy !== 0) {
        if (InspectModal.isOpen) InspectModal.close();
        const len = Math.sqrt(dx * dx + dy * dy);
        dx /= len; dy /= len;
        const newX = this.player.x + dx * this.player.speed * dt;
        const newY = this.player.y + dy * this.player.speed * dt;
        if (Ship.isWalkable(newX, this.player.y, this.player.radius)) this.player.x = newX;
        if (Ship.isWalkable(this.player.x, newY, this.player.radius)) this.player.y = newY;
      }
    }

    // Droid update
    Droid.update(dt);

    // Simulation tick
    this.tickTimer += dt;
    if (this.tickTimer >= 0.5) {
      Ship.tick(this.tickTimer);

      // Player damage from low oxygen
      const room = Ship.getRoomAt(this.player.x, this.player.y);
      if (room && room.oxygen < 30) {
        this.player.health -= (30 - room.oxygen) * 0.03;
      }
      // Diary: close scrape
      if (this.player.health < 30 || Ship.state.globalOxygen < 20 || Ship.state.driftDistance < 100) {
        Agents.checkDiaryTrigger('closeScrape', `Close call — health ${this.player.health.toFixed(0)}%, O2 ${Ship.state.globalOxygen.toFixed(0)}%, drift ${Ship.state.driftDistance.toFixed(0)}m`);
      }
      if (this.player.health <= 0) {
        Ship.state.gameOver = true;
        Ship.state.gameOverReason = 'You suffocated.';
      }

      this.tickTimer = 0;

      // Auto-dismiss completed tasks
      Todos.checkCompletion();

      if (this.gameReady) {
        // Run Director agent periodically
        Agents.runDirector();

        // ARIA watches for threshold crossings
        Agents.checkThresholds(this.tickTimer + dt);
      }
    }

    // Ship ambient events (independent of tick timer)
    if (this.gameReady) {
      Agents.shipAmbient.timer += dt;
      const ambientInterval = this.getAmbientInterval();
      if (Agents.shipAmbient.timer >= ambientInterval) {
        Agents.shipAmbient.timer = 0;
        Agents.runShipAmbient();
      }
    }

    this.updateHUD();
    this.updatePrompt();
  },

  updateHUD() {
    const o2 = Ship.state.globalOxygen;
    const pwr = Ship.state.totalPower;
    const hull = Math.max(0, Math.min(...Ship.rooms.map(r => r.hull)));

    const setBar = (id, val, colors) => {
      const el = document.getElementById(id);
      el.style.width = Math.max(0, val) + '%';
      el.style.background = val > 60 ? colors[0] : val > 30 ? colors[1] : colors[2];
      document.getElementById(id + '-text').textContent = val.toFixed(0) + '%';
    };

    setBar('hud-o2', o2, ['#0f0', '#ff0', '#f00']);
    setBar('hud-power', pwr, ['#0af', '#ff0', '#f00']);
    setBar('hud-hull', hull, ['#f80', '#ff0', '#f00']);

    const tempEl = document.getElementById('hud-temp-text');
    tempEl.textContent = Ship.state.reactorTemp.toFixed(0) + '°C';
    tempEl.style.color = Ship.state.reactorTemp > 160 ? '#f00' : Ship.state.reactorTemp > 120 ? '#ff0' : '#0f0';

    const driftEl = document.getElementById('hud-drift-text');
    if (Ship.state.driftDistance > 900) {
      driftEl.textContent = 'STABLE';
      driftEl.style.color = '#0f0';
    } else {
      driftEl.textContent = Ship.state.driftDistance.toFixed(0) + 'm';
      driftEl.style.color = Ship.state.driftDistance > 500 ? '#ff0' : '#f00';
    }

    // Inventory
    const invEl = document.getElementById('inventory');
    invEl.textContent = this.player.inventory.length > 0
      ? 'Inventory: ' + this.player.inventory.map(i => i.name).join(', ')
      : 'Inventory: empty';

    // Cost
    document.getElementById('hud-cost').textContent = '$' + Agents.sessionCost.toFixed(4);
  },

  updatePrompt() {
    const prompt = document.getElementById('interaction-prompt');
    if (Ship.state.gameOver) {
      prompt.textContent = '';
      return;
    }
    const sys = Ship.getNearbySystem(this.player.x, this.player.y);
    const item = Ship.getNearbyItem(this.player.x, this.player.y);
    // Viewport hint
    const cargoR = Ship.getRoomById('cargo');
    const nearViewport = cargoR && this.player.x >= cargoR.x + cargoR.w - 50 && this.player.x <= cargoR.x + cargoR.w
      && this.player.y >= cargoR.y + cargoR.h - 50 && this.player.y <= cargoR.y + cargoR.h
      && (Ship.state.viewportDescription || Ship.state.scannerContacts.length > 0);

    const dynObj = Ship.getNearbyDynamicObject(this.player.x, this.player.y);

    if (item) {
      prompt.textContent = `[E] Pick up ${item.name}`;
    } else if (dynObj) {
      prompt.textContent = `[E] ${dynObj.name}`;
    } else if (nearViewport) {
      prompt.textContent = '[E] Viewport';
    } else if (sys) {
      prompt.textContent = `[E] Interact: ${sys.name} (${sys.status})`;
    } else if (this.diaryNotification) {
      prompt.textContent = '[J] New diary entry';
      prompt.style.color = '#c8a050';
    } else {
      prompt.textContent = 'WASD move | E interact | J diary | TAB or / chat | ESC pause';
      prompt.style.color = '';
    }
  },

  // Keep game world at 780x480 but scale canvas rendering to fill available space
  BASE_W: 780,
  BASE_H: 480,

  getAmbientInterval() {
    const tension = Agents.directorState.tension;
    if (tension === 'critical') return 20;
    if (tension === 'high') return 30;
    if (tension === 'rising') return 40;
    return 50;
  },

  resizeCanvas() {
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = rect.width;
    this.canvas.height = rect.height;
  },

  interact() {
    if (document.activeElement === document.getElementById('chat-input')) return;
    if (Ship.state.gameOver) return;

    // Items first
    const item = Ship.getNearbyItem(this.player.x, this.player.y);
    if (item) {
      item.collected = true;
      this.player.inventory.push(item);
      Chat.addMessage('system', `Picked up: ${item.name}`);
      Agents.logAction(`Picked up ${item.name}`);
      return;
    }

    // Dynamic objects (after items, before viewport/systems)
    const dynObj = Ship.getNearbyDynamicObject(this.player.x, this.player.y);
    if (dynObj) {
      this.openDynamicObjectModal(dynObj);
      return;
    }

    // Viewport interaction — cargo bay near viewport position
    const cargoRoom = Ship.getRoomById('cargo');
    if (cargoRoom && this.player.x >= cargoRoom.x + cargoRoom.w - 50 && this.player.x <= cargoRoom.x + cargoRoom.w
        && this.player.y >= cargoRoom.y + cargoRoom.h - 50 && this.player.y <= cargoRoom.y + cargoRoom.h) {
      if (Ship.state.viewportDescription || Ship.state.scannerContacts.length > 0) {
        Interactions.viewport();
        return;
      }
    }

    const sys = Ship.getNearbySystem(this.player.x, this.player.y);
    if (!sys) return;

    // Dispatch to system-specific handler if one exists
    if (Interactions[sys.id] && Interactions[sys.id](sys, this.player)) return;

    // Default inspect modal
    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    html += InspectModal.row('Health', sys.health + '%');
    if (sys.description) html += `<div class="inspect-row" style="margin-top:4px;color:#666">${sys.description}</div>`;
    InspectModal.open(sys.name.toUpperCase(), html, sys);
    Agents.logAction(`Inspected ${sys.name}`);
  },

  openDynamicObjectModal(obj) {
    let html = `<div class="inspect-row" style="color:#ccc;font-style:italic;margin-bottom:8px">${obj.description}</div>`;
    html += '<div style="margin-top:8px">';
    for (const [key, action] of Object.entries(obj.actions)) {
      html += `<button class="inspect-action" data-dynaction="${key}">${action.label}</button>`;
    }
    html += '</div>';
    InspectModal.open(obj.name.toUpperCase(), html, obj);

    // Wire up action buttons
    for (const [key, action] of Object.entries(obj.actions)) {
      const btn = document.querySelector(`[data-dynaction="${key}"]`);
      if (btn) {
        btn.addEventListener('click', () => {
          Chat.addMessage('system', action.result);
          Agents.logAction(`${action.label}: ${obj.name}`);
          if (action.effect === 'remove') {
            Ship.removeDynamicObject(obj.id);
          } else if (action.effect === 'collect') {
            Ship.removeDynamicObject(obj.id);
            this.player.inventory.push({ id: obj.id, name: obj.name });
            Chat.addMessage('system', `Picked up: ${obj.name}`);
          } else if (action.effect === 'condition_clear' && action.condition_id) {
            Ship.removeCondition(action.condition_id);
            Ship.removeDynamicObject(obj.id);
          }
          InspectModal.close();
        });
      }
    }
    Agents.logAction(`Inspected ${obj.name}`);
  },

  toggleDiary() {
    this.diaryOpen = !this.diaryOpen;
    const overlay = document.getElementById('diary-overlay');
    if (this.diaryOpen) {
      overlay.classList.add('open');
      this.diaryNotification = false;
      this.renderDiary();
      const diary = document.getElementById('diary');
      diary.scrollTop = diary.scrollHeight;
      // Pause while reading
      if (!this.paused) {
        this.paused = true;
        this._diaryPaused = true;
        Ambience.suspend();
      }
    } else {
      overlay.classList.remove('open');
      // Resume if we paused for diary
      if (this._diaryPaused) {
        this.paused = false;
        this._diaryPaused = false;
        Ambience.resume();
      }
    }
  },

  renderDiary() {
    const container = document.getElementById('diary-entries');
    const entries = Ship.records.captains_diary;
    container.innerHTML = entries.map(e =>
      `<div class="diary-entry">
        <div class="diary-date">${e.date}</div>
        <div class="diary-text">${e.entry}</div>
      </div>`
    ).join('');
  },

  render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // Scale to fill canvas while keeping game world coordinates
    const scaleX = this.canvas.width / this.BASE_W;
    const scaleY = this.canvas.height / this.BASE_H;
    ctx.save();
    ctx.scale(scaleX, scaleY);

    // Background grid (subtle)
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 0.5;
    for (let x = 0; x < this.BASE_W; x += 20) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, this.BASE_H); ctx.stroke();
    }
    for (let y = 0; y < this.BASE_H; y += 20) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(this.BASE_W, y); ctx.stroke();
    }

    // Corridors
    ctx.fillStyle = '#0d0d0d';
    for (const c of Ship.corridors) {
      ctx.fillRect(c.x, c.y, c.w, c.h);
    }

    // Rooms
    for (const room of Ship.rooms) {
      // Fill
      ctx.fillStyle = room.powered ? room.color : '#080808';
      ctx.fillRect(room.x, room.y, room.w, room.h);

      // Oxygen tint (red overlay when low)
      if (room.oxygen < 50) {
        ctx.fillStyle = `rgba(255, 0, 0, ${(50 - room.oxygen) / 200})`;
        ctx.fillRect(room.x, room.y, room.w, room.h);
      }

      // Border
      ctx.strokeStyle = room.hull < 50 ? '#f00' : room.oxygen < 60 ? '#ff0' : '#333';
      ctx.lineWidth = room.hull < 50 ? 2 : 1;
      ctx.strokeRect(room.x + 0.5, room.y + 0.5, room.w - 1, room.h - 1);

      // Room name
      ctx.fillStyle = room.powered ? '#555' : '#333';
      ctx.font = '11px Courier New';
      ctx.textAlign = 'center';
      ctx.fillText(room.name, room.x + room.w / 2, room.y + 15);

      // Status indicators
      if (room.hull < 50) {
        ctx.fillStyle = '#f00';
        ctx.font = 'bold 10px Courier New';
        ctx.fillText('BREACH', room.x + room.w / 2, room.y + room.h - 8);
      }
      if (!room.powered) {
        ctx.fillStyle = '#666';
        ctx.font = '10px Courier New';
        ctx.fillText('NO POWER', room.x + room.w / 2, room.y + room.h - 8);
      }
    }

    // Systems
    for (const sys of Ship.systems) {
      const colors = {
        operational: '#0f0', degraded: '#ff0', warning: '#f80',
        critical: '#f00', failed: '#600', offline: '#444',
        sealed: '#0af', damaged: '#f80'
      };
      const color = colors[sys.status] || '#888';
      const isNearby = Ship.getNearbySystem(this.player.x, this.player.y) === sys;

      // Glow when nearby
      if (isNearby) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
      }

      ctx.fillStyle = color;
      ctx.fillRect(sys.x - 7, sys.y - 7, 14, 14);
      ctx.strokeStyle = isNearby ? '#fff' : '#000';
      ctx.lineWidth = isNearby ? 2 : 1;
      ctx.strokeRect(sys.x - 7, sys.y - 7, 14, 14);

      ctx.shadowBlur = 0;

      // Label
      ctx.fillStyle = isNearby ? '#fff' : '#666';
      ctx.font = '9px Courier New';
      ctx.textAlign = 'center';
      ctx.fillText(sys.name, sys.x, sys.y + 20);
    }

    // Items
    for (const item of Ship.items) {
      if (item.collected) continue;
      const pulse = Math.sin(Date.now() / 300) * 0.3 + 0.7;
      ctx.fillStyle = `rgba(255, 255, 0, ${pulse})`;
      ctx.beginPath();
      ctx.arc(item.x, item.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#aa0';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Item label
      const isNear = Ship.getNearbyItem(this.player.x, this.player.y) === item;
      if (isNear) {
        ctx.fillStyle = '#ff0';
        ctx.font = '9px Courier New';
        ctx.textAlign = 'center';
        ctx.fillText(item.name, item.x, item.y - 10);
      }
    }

    // Dynamic objects (diamond shape to distinguish from systems/items)
    for (const obj of Ship.dynamicObjects) {
      if (obj.resolved) continue;
      const color = obj.color || '#f0a';
      const isNearby = Ship.getNearbyDynamicObject(this.player.x, this.player.y) === obj;
      const pulse = Math.sin(Date.now() / 400) * 0.3 + 0.7;

      if (isNearby) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 12;
      }

      ctx.save();
      ctx.translate(obj.x, obj.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = `rgba(${parseInt(color.slice(1,3)||'f0',16)}, ${parseInt(color.slice(3,5)||'0a',16)}, ${parseInt(color.slice(5,7)||'aa',16)}, ${pulse})`;
      ctx.fillRect(-7, -7, 14, 14);
      ctx.strokeStyle = isNearby ? '#fff' : '#000';
      ctx.lineWidth = isNearby ? 2 : 1;
      ctx.strokeRect(-7, -7, 14, 14);
      ctx.restore();

      ctx.shadowBlur = 0;

      // Label
      ctx.fillStyle = isNearby ? '#fff' : color;
      ctx.font = '9px Courier New';
      ctx.textAlign = 'center';
      ctx.fillText(obj.name, obj.x, obj.y + 20);
    }

    // Player
    ctx.fillStyle = '#0af';
    ctx.beginPath();
    ctx.arc(this.player.x, this.player.y, this.player.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();

    // REX the droid
    const droidColor = Droid.working ? '#fc0' : Droid.moving ? '#fa0' : '#c90';
    // Body (square-ish to distinguish from player)
    ctx.fillStyle = droidColor;
    ctx.fillRect(Droid.x - 7, Droid.y - 7, 14, 14);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(Droid.x - 7, Droid.y - 7, 14, 14);
    // "Eye"
    ctx.fillStyle = '#000';
    ctx.fillRect(Droid.x - 2, Droid.y - 4, 4, 3);
    // Label
    ctx.fillStyle = '#fc0';
    ctx.font = '9px Courier New';
    ctx.textAlign = 'center';
    ctx.fillText('REX', Droid.x, Droid.y - 12);
    // Task progress bar
    if (Droid.working && Droid.taskDuration > 0) {
      const bw = 20;
      const pct = Droid.taskProgress / Droid.taskDuration;
      ctx.fillStyle = '#330';
      ctx.fillRect(Droid.x - bw / 2, Droid.y + 12, bw, 3);
      ctx.fillStyle = '#fc0';
      ctx.fillRect(Droid.x - bw / 2, Droid.y + 12, bw * pct, 3);
    }

    // Player health bar
    if (this.player.health < 100) {
      const bw = 24;
      ctx.fillStyle = '#300';
      ctx.fillRect(this.player.x - bw / 2, this.player.y - 20, bw, 4);
      ctx.fillStyle = this.player.health > 50 ? '#0f0' : '#f00';
      ctx.fillRect(this.player.x - bw / 2, this.player.y - 20, bw * this.player.health / 100, 4);
    }

    // Viewport marker in cargo bay
    if (Ship.state.viewportDescription || Ship.state.scannerContacts.length > 0) {
      const vx = 460, vy = 380;
      const pulse = Math.sin(Date.now() / 500) * 0.2 + 0.6;
      ctx.fillStyle = `rgba(100, 180, 255, ${pulse})`;
      ctx.fillRect(vx - 6, vy - 6, 12, 12);
      ctx.strokeStyle = '#4af';
      ctx.lineWidth = 1;
      ctx.strokeRect(vx - 6, vy - 6, 12, 12);
      ctx.fillStyle = '#4af';
      ctx.font = '8px Courier New';
      ctx.textAlign = 'center';
      ctx.fillText('VIEWPORT', vx, vy + 16);
    }

    // Power flicker
    if (Ship.state.powerRatio < 0.4 && Math.random() < 0.08) {
      ctx.fillStyle = `rgba(0, 0, 0, ${0.3 + Math.random() * 0.3})`;
      ctx.fillRect(0, 0, this.BASE_W, this.BASE_H);
    }

    ctx.restore(); // end world scaling

    // Pause overlay (full canvas, no scaling)
    if (this.paused) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.fillStyle = '#0f0';
      ctx.font = 'bold 24px Courier New';
      ctx.textAlign = 'center';
      ctx.fillText('PAUSED', this.canvas.width / 2, this.canvas.height / 2 - 10);
      ctx.fillStyle = '#888';
      ctx.font = '13px Courier New';
      ctx.fillText('ESC to resume | TAB or / to chat', this.canvas.width / 2, this.canvas.height / 2 + 20);
    }

    // Game over — show DOM overlay (only create once)
    if (Ship.state.gameOver && !this._gameOverShown) {
      this._gameOverShown = true;
      // Log game end to server
      const outcome = Ship.state.gameWon ? 'WON' : 'LOST';
      fetch('/api/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'GAME', message: `${outcome}: ${Ship.state.gameOverReason} (T+${Math.floor(Ship.state.time)}s, cost $${Agents.sessionCost.toFixed(2)})` }),
      }).catch(() => {});
      this.showGameOverOverlay();
    }
  },

  _retryArc() {
    // Save current arc to sessionStorage and reload with retry flag
    try {
      const arc = Agents.directorState.narrativeArc;
      const plots = Agents.directorState.plotChoices;
      if (arc) sessionStorage.setItem('retryArc', JSON.stringify(arc));
      if (plots) sessionStorage.setItem('retryPlots', JSON.stringify(plots));
    } catch (e) { /* ignore */ }
    window.location.href = '/?retry=1';
  },

  showGameOverOverlay() {
    const won = Ship.state.gameWon;
    const arc = Agents.directorState.narrativeArc;
    const mins = Math.floor(Ship.state.time / 60);
    const secs = Math.floor(Ship.state.time % 60);
    const cost = Agents.sessionCost;

    let html = `<div style="color:${won ? '#0f0' : '#f00'};font-size:28px;font-weight:bold;letter-spacing:4px;margin-bottom:12px">${won ? 'SHIP STABILIZED' : 'SHIP LOST'}</div>`;
    html += `<div style="color:${won ? '#8f8' : '#f88'};font-size:15px;margin-bottom:20px">${Ship.state.gameOverReason}</div>`;

    if (arc) {
      html += `<div style="color:#8cf;font-size:18px;font-weight:bold;margin-bottom:4px">"${arc.title}"</div>`;
      html += `<div style="color:#6aa;font-size:13px;margin-bottom:14px;font-style:italic">${arc.theme}</div>`;

      // --- Narrative recap: key events timeline ---
      const events = Agents.directorState.eventLog || [];
      if (events.length > 0) {
        html += `<div style="color:#aaa;font-size:12px;font-weight:bold;margin-bottom:6px;text-transform:uppercase;letter-spacing:2px">What happened</div>`;
        html += `<div style="margin-bottom:14px;border-left:2px solid #444;padding-left:10px">`;
        for (const evt of events) {
          const m = Math.floor(evt.time / 60);
          const s = evt.time % 60;
          const beatTag = evt.beat ? `<span style="color:#c8a050;font-size:10px;text-transform:uppercase"> [${evt.beat.replace(/_/g, ' ')}]</span>` : '';
          html += `<div style="color:#999;font-size:12px;margin-bottom:4px"><span style="color:#666">T+${m}:${s.toString().padStart(2,'0')}</span> ${evt.description}${beatTag}</div>`;
        }
        html += `</div>`;
      }

      // --- ARIA's secret ---
      if (arc.aria_secret) {
        const secretRevealed = Agents.directorState.beatsReached?.climax;
        html += `<div style="color:#a6a;font-size:13px;margin-bottom:12px;padding:8px;border:1px solid #a6a33;background:#a6a11">`;
        html += `<b>${secretRevealed ? 'ARIA\'s confession' : 'What ARIA was hiding'}:</b> ${arc.aria_secret}`;
        if (!secretRevealed) {
          html += `<div style="color:#866;font-size:11px;margin-top:4px;font-style:italic">You never uncovered the full truth.</div>`;
        }
        html += `</div>`;
      }

      // --- Diary entries ---
      const diary = Ship.records.captains_diary;
      if (diary && diary.length > 1) {
        html += `<div style="color:#aaa;font-size:12px;font-weight:bold;margin-bottom:6px;text-transform:uppercase;letter-spacing:2px">Captain's log</div>`;
        html += `<div style="margin-bottom:14px">`;
        // Show entries written during the game (skip the pre-cryo ones from lore.js)
        const gameEntries = diary.slice(-3); // last 3 entries
        for (const entry of gameEntries) {
          html += `<div style="color:#c8a050;font-size:11px;margin-bottom:6px;font-style:italic;border-left:2px solid #c8a05044;padding-left:8px">"${entry.entry}"</div>`;
        }
        html += `</div>`;
      }

      // --- Three-act progress ---
      const beats = Agents.directorState.beatsReached || {};
      const allBeats = ['point_of_no_return', 'midpoint_reversal', 'dark_moment', 'climax', 'denouement'];
      html += `<div style="color:#aaa;font-size:12px;font-weight:bold;margin-bottom:6px;text-transform:uppercase;letter-spacing:2px">Narrative arc</div>`;
      html += `<div style="display:flex;gap:6px;margin-bottom:14px;flex-wrap:wrap">`;
      for (const b of allBeats) {
        const reached = beats[b];
        const label = b.replace(/_/g, ' ');
        if (reached) {
          const bm = Math.floor(reached / 60);
          const bs = reached % 60;
          html += `<span style="color:#0f0;font-size:11px;padding:2px 6px;border:1px solid #0f044;background:#0f011">${label} (${bm}:${bs.toString().padStart(2,'0')})</span>`;
        } else {
          html += `<span style="color:#666;font-size:11px;padding:2px 6px;border:1px solid #33333366;text-decoration:line-through">${label}</span>`;
        }
      }
      html += `</div>`;

      // --- Director's planned arc ---
      if (arc.acts) {
        html += `<div style="color:#aaa;font-size:12px;font-weight:bold;margin-bottom:6px;text-transform:uppercase;letter-spacing:2px">Director's plan</div>`;
        html += `<div style="margin-bottom:12px">`;
        const actLabels = { act1_setup: 'Act 1 — Setup', act2_confrontation: 'Act 2 — Confrontation', act3_resolution: 'Act 3 — Resolution' };
        for (const [key, label] of Object.entries(actLabels)) {
          const act = arc.acts[key];
          if (act) {
            html += `<div style="color:#8cf;font-size:11px;font-weight:bold;margin-bottom:2px">${label}</div>`;
            html += `<div style="color:#888;font-size:11px;margin-bottom:6px;padding-left:8px">${act.description || ''}</div>`;
          }
        }
        html += `</div>`;
      }

      // Credit the plot line inspiration — find which plot was chosen
      const plots = Agents.directorState.plotChoices;
      if (plots && plots.length > 0) {
        const arcTitle = (arc.title || '').toLowerCase();
        const chosen = plots.find(p => arcTitle.includes(p.title.toLowerCase()) || p.title.toLowerCase().includes(arcTitle));
        if (chosen && chosen.inspired_by) {
          html += `<div style="color:#8af;font-size:12px;margin-top:10px">Narrative inspired by the works of <b>${chosen.inspired_by}</b></div>`;
        }
        const seedTitles = plots.filter(p => p !== chosen).map(p => p.title).join(' / ');
        if (seedTitles) {
          html += `<div style="color:#555;font-size:10px;margin-top:4px;font-style:italic">Other seeds considered: ${seedTitles}</div>`;
        }
      }
    }

    html += `<div style="color:#888;font-size:13px;margin-top:16px">Survived: ${mins}m ${secs}s</div>`;
    html += `<div style="color:#6c6;font-size:13px">API cost: $${cost.toFixed(4)}</div>`;

    // --- Retry / Replay / New Game buttons ---
    const plots2 = Agents.directorState.plotChoices;
    const arcTitle2 = (arc?.title || '').toLowerCase();
    const chosenPlot = plots2?.find(p => arcTitle2.includes(p.title.toLowerCase()) || p.title.toLowerCase().includes(arcTitle2));
    const replayId = chosenPlot?.id;
    const btnStyle = 'padding:8px 16px;cursor:pointer;font-size:12px;font-family:inherit;';
    html += `<div style="display:flex;gap:10px;justify-content:center;margin-top:20px;flex-wrap:wrap">`;
    html += `<button onclick="Game._retryArc()" style="${btnStyle}background:#3a1a1a;color:#f88;border:1px solid #8a4a4a">Retry This Story</button>`;
    if (replayId) {
      html += `<button onclick="window.location.href='/?replay=${replayId}'" style="${btnStyle}background:#1a3a5c;color:#8cf;border:1px solid #4a8abf">New Take on "${chosenPlot.title}"</button>`;
    }
    html += `<button onclick="window.location.href='/'" style="${btnStyle}background:#1a3a1a;color:#8f8;border:1px solid #4a8a4a">New Story</button>`;
    html += `</div>`;

    const overlay = document.createElement('div');
    overlay.id = 'gameover-overlay';
    overlay.innerHTML = `<div id="gameover-box">${html}</div>`;
    document.body.appendChild(overlay);
  }
};

window.addEventListener('load', () => Game.init());
