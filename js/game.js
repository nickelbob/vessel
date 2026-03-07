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
    const hull = Math.min(...Ship.rooms.map(r => r.hull));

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
    if (item) {
      prompt.textContent = `[E] Pick up ${item.name}`;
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

    // Game over overlay (full canvas, no scaling)
    if (Ship.state.gameOver) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      const cx = this.canvas.width / 2;
      let y = this.canvas.height / 2 - 80;

      const won = Ship.state.gameWon;
      ctx.fillStyle = won ? '#0f0' : '#f00';
      ctx.font = 'bold 28px Courier New';
      ctx.textAlign = 'center';
      ctx.fillText(won ? 'SHIP STABILIZED' : 'SHIP LOST', cx, y);
      y += 30;

      ctx.fillStyle = won ? '#8f8' : '#f88';
      ctx.font = '16px Courier New';
      ctx.fillText(Ship.state.gameOverReason, cx, y);
      y += 30;

      // Scenario summary from Director arc
      const arc = Agents.directorState.narrativeArc;
      const maxW = this.canvas.width - 40;
      const truncate = (s, len) => s.length > len ? s.slice(0, len - 1) + '...' : s;
      if (arc) {
        ctx.fillStyle = '#8cf';
        ctx.font = 'bold 14px Courier New';
        ctx.fillText(truncate(`"${arc.title}"`, 60), cx, y);
        y += 20;
        ctx.fillStyle = '#6aa';
        ctx.font = '13px Courier New';
        ctx.fillText(truncate(`${arc.theme} — ${arc.tone}`, 70), cx, y);
        y += 18;
        ctx.fillStyle = '#a86';
        ctx.fillText(truncate(`Twist: ${arc.twist}`, 80), cx, y);
        y += 18;
        if (arc.aria_secret) {
          ctx.fillStyle = '#a6a';
          ctx.fillText(truncate(`ARIA's secret: ${arc.aria_secret}`, 80), cx, y);
          y += 18;
        }
      }
      y += 8;

      ctx.fillStyle = '#888';
      ctx.font = '13px Courier New';
      const mins = Math.floor(Ship.state.time / 60);
      const secs = Math.floor(Ship.state.time % 60);
      ctx.fillText(`Survived: ${mins}m ${secs}s`, cx, y);
      y += 20;

      // Cost
      const cost = Agents.sessionCost;
      ctx.fillStyle = '#6c6';
      ctx.fillText(`API cost: $${cost.toFixed(4)}`, cx, y);
    }
  }
};

window.addEventListener('load', () => Game.init());
