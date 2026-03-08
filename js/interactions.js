// System inspect modal
const InspectModal = {
  el: null,
  titleEl: null,
  bodyEl: null,
  closeEl: null,
  isOpen: false,

  init() {
    this.el = document.getElementById('inspect-modal');
    this.titleEl = document.getElementById('inspect-title');
    this.bodyEl = document.getElementById('inspect-body');
    this.closeEl = document.getElementById('inspect-close');
    this.closeEl.addEventListener('click', () => this.close());
  },

  open(title, html, sys) {
    this.titleEl.textContent = title;
    this.bodyEl.innerHTML = html;
    this.isOpen = true;
    this.el.classList.add('open');
    // Position near the system on screen
    if (sys && Game.canvas) {
      const scaleX = Game.canvas.width / Game.BASE_W;
      const scaleY = Game.canvas.height / Game.BASE_H;
      let left = sys.x * scaleX + 20;
      let top = sys.y * scaleY - 30;
      // Keep on screen
      if (left + 300 > Game.canvas.width) left = sys.x * scaleX - 260;
      if (top < 10) top = 10;
      if (top + 200 > Game.canvas.height) top = Game.canvas.height - 210;
      this.el.style.left = left + 'px';
      this.el.style.top = top + 'px';
    }
  },

  close() {
    this.isOpen = false;
    this.el.classList.remove('open');
  },

  // Helper to build a row
  row(label, value, cls) {
    return `<div class="inspect-row"><span class="inspect-label">${label}: </span><span class="${cls || 'inspect-val'}">${value}</span></div>`;
  },

  statusClass(status) {
    if (status === 'operational') return 'inspect-ok';
    if (status === 'degraded' || status === 'warning') return 'inspect-warn';
    return 'inspect-danger';
  },
};

// System interaction handlers — called when player presses E near a system
// Each handler receives (sys, player) and returns true if it handled the interaction

const Interactions = {
  coolant(sys, player) {
    const lvl = Ship.state.coolantLevel;
    const cls = lvl > 60 ? 'inspect-ok' : lvl > 30 ? 'inspect-warn' : 'inspect-danger';
    const hasPower = Ship.state.powerRatio > 0.3;
    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    html += InspectModal.row('Coolant Level', lvl.toFixed(0) + '%', cls);
    html += InspectModal.row('Leak', sys.leaking ? `YES (${sys.leakRate.toFixed(1)}/s)` : 'None', sys.leaking ? 'inspect-danger' : 'inspect-ok');
    // Recovery status
    if (!sys.leaking && sys.status === 'operational' && hasPower) {
      html += InspectModal.row('Pump', lvl < 100 ? 'REPLENISHING' : 'NOMINAL', 'inspect-ok');
    } else if (sys.status !== 'operational') {
      html += InspectModal.row('Pump', `OFFLINE — ${sys.status}`, 'inspect-danger');
    } else if (!hasPower) {
      html += InspectModal.row('Pump', 'OFFLINE — insufficient power', 'inspect-danger');
    }

    // Actions
    html += `<div style="margin-top:8px">`;
    if (sys.leaking) {
      html += `<button class="inspect-action" id="coolant-tighten-btn">🔧 Tighten Valve</button>`;
      const hasCanister = player.inventory.find(i => i.id === 'coolant_canister');
      if (hasCanister) {
        html += `<button class="inspect-action" id="coolant-canister-btn">▶ Apply Coolant Canister</button>`;
      } else {
        html += InspectModal.row('Full Repair', 'Requires Coolant Canister', 'inspect-warn');
      }
    }
    if (sys.status !== 'operational') {
      html += `<button class="inspect-action" id="coolant-restart-btn">⟳ Restart Pump</button>`;
    }
    const coolConds = Ship.conditions.filter(c => c.system === 'coolant');
    if (coolConds.length > 0) {
      html += `<button class="inspect-action" id="coolant-purge-btn">⟳ Purge System</button>`;
    }
    html += `<button class="inspect-action" id="coolant-diag-btn">📋 Run Diagnostics</button>`;
    html += `</div>`;

    // Conditions
    if (coolConds.length > 0) {
      for (const c of coolConds) {
        html += InspectModal.row('⚠ Alert', c.description, 'inspect-danger');
      }
    }
    html += `<div class="inspect-row" style="margin-top:4px;color:#666">${sys.description}</div>`;
    InspectModal.open('COOLANT PUMP', html, sys);

    // Wire up buttons
    const tightenBtn = document.getElementById('coolant-tighten-btn');
    if (tightenBtn) {
      tightenBtn.addEventListener('click', () => {
        sys.leakRate = Math.max(0.1, sys.leakRate - 0.8);
        if (sys.leakRate <= 0.1) {
          sys.leaking = false; sys.leakRate = 0;
          Chat.addMessage('system', 'Valve sealed. Leak stopped.');
        } else {
          Chat.addMessage('system', `Tightened valve. Leak rate reduced to ${sys.leakRate.toFixed(1)}/s.`);
        }
        Agents.logAction('Tightened coolant valve');
        InspectModal.close();
      });
    }
    const canisterBtn = document.getElementById('coolant-canister-btn');
    if (canisterBtn) {
      canisterBtn.addEventListener('click', () => {
        const canister = player.inventory.find(i => i.id === 'coolant_canister');
        if (canister) {
          Ship.state.coolantLevel = Math.min(100, Ship.state.coolantLevel + 50);
          sys.leaking = false; sys.leakRate = 0;
          player.inventory = player.inventory.filter(i => i !== canister);
          Ship.removeConditionsForSystem('coolant');
          Chat.addMessage('system', 'Coolant canister applied. Leak sealed.');
          Agents.logAction('Sealed coolant leak with canister');
          Agents.notifyAriaOfRepair('Coolant Pump', 'leak sealed with canister');
        }
        InspectModal.close();
      });
    }
    const restartBtn = document.getElementById('coolant-restart-btn');
    if (restartBtn) {
      restartBtn.addEventListener('click', () => {
        const result = Ship.actions.restart_system('coolant');
        Chat.addMessage('system', result);
        Agents.logAction('Restarted coolant pump');
        InspectModal.close();
      });
    }
    const purgeBtn = document.getElementById('coolant-purge-btn');
    if (purgeBtn) {
      purgeBtn.addEventListener('click', () => {
        const result = Ship.actions.purge_system('coolant');
        Chat.addMessage('system', result);
        Agents.logAction('Purged coolant system');
        InspectModal.close();
      });
    }
    const diagBtn = document.getElementById('coolant-diag-btn');
    if (diagBtn) {
      diagBtn.addEventListener('click', () => {
        const issues = [];
        if (sys.status !== 'operational') issues.push(`Pump ${sys.status}`);
        if (sys.leaking) issues.push(`Leak: ${sys.leakRate.toFixed(1)}/s`);
        if (lvl < 50) issues.push(`Coolant low: ${lvl.toFixed(0)}%`);
        if (!hasPower) issues.push('Insufficient power');
        if (coolConds.length > 0) issues.push(coolConds.map(c => c.description).join('; '));
        Chat.addMessage('system', issues.length === 0
          ? 'Coolant diagnostics: All nominal.'
          : `Coolant diagnostics: ${issues.join('. ')}.`);
        Agents.logAction('Ran coolant diagnostics');
        InspectModal.close();
      });
    }
    return true;
  },

  hull_patch(sys, player) {
    const cargo = Ship.getRoomById('cargo');
    const hullPct = cargo.hull;
    const cls = hullPct > 80 ? 'inspect-ok' : hullPct > 50 ? 'inspect-warn' : 'inspect-danger';
    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    html += InspectModal.row('Hull Integrity', hullPct.toFixed(0) + '%', cls);
    if (cargo.hull < 50) {
      html += InspectModal.row('Atmosphere', 'O2 leaking — hull below 50%', 'inspect-danger');
    }

    // Actions
    html += `<div style="margin-top:8px">`;
    if (cargo.hull < 100 || sys.status !== 'operational') {
      const sealant = player.inventory.find(i => i.id === 'sealant');
      if (sealant) {
        html += `<button class="inspect-action" id="hull-seal-btn">▶ Apply Hull Sealant</button>`;
      } else {
        html += InspectModal.row('Full Repair', 'Requires Hull Sealant', 'inspect-warn');
      }
    }
    if (sys.status !== 'operational') {
      html += `<button class="inspect-action" id="hull-restart-btn">⟳ Restart Hull Systems</button>`;
    }
    const hullConds = Ship.conditions.filter(c => c.system === 'hull_patch');
    if (hullConds.length > 0) {
      html += `<button class="inspect-action" id="hull-purge-btn">⟳ Purge System</button>`;
    }
    html += `<button class="inspect-action" id="hull-diag-btn">📋 Run Diagnostics</button>`;
    html += `</div>`;

    // Conditions
    if (hullConds.length > 0) {
      for (const c of hullConds) {
        html += InspectModal.row('⚠ Alert', c.description, 'inspect-danger');
      }
    }
    html += `<div class="inspect-row" style="margin-top:4px;color:#666">${sys.description}</div>`;
    InspectModal.open('HULL PANEL', html, sys);

    const sealBtn = document.getElementById('hull-seal-btn');
    if (sealBtn) {
      sealBtn.addEventListener('click', () => {
        const sealant = player.inventory.find(i => i.id === 'sealant');
        if (sealant) {
          cargo.hull = Math.min(100, cargo.hull + 50);
          sys.status = 'operational';
          player.inventory = player.inventory.filter(i => i !== sealant);
          Ship.removeConditionsForSystem('hull_patch');
          Chat.addMessage('system', `Hull breach sealed! Cargo Bay hull: ${cargo.hull.toFixed(0)}%.`);
          Agents.logAction('Sealed hull breach in Cargo Bay');
          Agents.notifyAriaOfRepair('Hull Panel', 'breach sealed in Cargo Bay');
        }
        InspectModal.close();
      });
    }
    const restartBtn = document.getElementById('hull-restart-btn');
    if (restartBtn) {
      restartBtn.addEventListener('click', () => {
        const result = Ship.actions.restart_system('hull_patch');
        Chat.addMessage('system', result);
        Agents.logAction('Restarted hull systems');
        InspectModal.close();
      });
    }
    const purgeBtn = document.getElementById('hull-purge-btn');
    if (purgeBtn) {
      purgeBtn.addEventListener('click', () => {
        const result = Ship.actions.purge_system('hull_patch');
        Chat.addMessage('system', result);
        Agents.logAction('Purged hull systems');
        InspectModal.close();
      });
    }
    const diagBtn = document.getElementById('hull-diag-btn');
    if (diagBtn) {
      diagBtn.addEventListener('click', () => {
        const issues = [];
        if (sys.status !== 'operational') issues.push(`Hull panel ${sys.status}`);
        if (cargo.hull < 100) issues.push(`Integrity: ${cargo.hull.toFixed(0)}%`);
        if (cargo.hull < 50) issues.push('Atmospheric leak active');
        if (hullConds.length > 0) issues.push(hullConds.map(c => c.description).join('; '));
        Chat.addMessage('system', issues.length === 0
          ? 'Hull diagnostics: No breaches detected. Integrity nominal.'
          : `Hull diagnostics: ${issues.join('. ')}.`);
        Agents.logAction('Ran hull diagnostics');
        InspectModal.close();
      });
    }
    return true;
  },

  navigation(sys, player) {
    if (sys.status === 'degraded') {
      const fuse = player.inventory.find(i => i.id === 'fuse');
      if (fuse) {
        sys.status = 'operational';
        sys.health = 100;
        player.inventory = player.inventory.filter(i => i !== fuse);
        Ship.removeConditionsForSystem('navigation');
        Chat.addMessage('system', 'Fuse replaced. Navigation restored to full operation.');
        Agents.logAction('Replaced navigation fuse');
        Agents.notifyAriaOfRepair('Navigation', 'fuse replaced, fully operational');
        return true;
      }
    }
    // Inspect — nav computer with course correction
    const m = Ship.records.mission;
    const drifting = Ship.state.driftSpeed > 0.1;
    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    html += InspectModal.row('Health', sys.health + '%', sys.health > 70 ? 'inspect-ok' : 'inspect-warn');
    html += InspectModal.row('Route', `${m.origin} → ${m.destination}`);
    if (drifting) {
      html += InspectModal.row('Drift', `${Ship.state.driftDistance.toFixed(0)}m at ${Ship.state.driftSpeed.toFixed(1)}m/s`, 'inspect-danger');
    } else {
      html += InspectModal.row('Drift', `Stable — ${Ship.state.driftDistance.toFixed(0)}m clearance`, 'inspect-ok');
    }
    // Auto-correction status
    if (sys.status === 'operational' && Ship.state.powerRatio >= 0.5) {
      if (drifting) {
        html += InspectModal.row('Autopilot', 'CORRECTING — decelerating drift', 'inspect-warn');
      } else if (Ship.state.driftDistance < 1000) {
        html += InspectModal.row('Autopilot', 'RECOVERING — restoring safe distance', 'inspect-ok');
      } else {
        html += InspectModal.row('Autopilot', 'ON COURSE', 'inspect-ok');
      }
    } else {
      html += InspectModal.row('Autopilot', 'OFFLINE', 'inspect-danger');
    }
    // Actions — always give the player something to do
    html += `<div style="margin-top:8px">`;

    // Fuse replacement
    if (sys.status === 'degraded') {
      const hasFuse = player.inventory.find(i => i.id === 'fuse');
      if (hasFuse) {
        html += `<button class="inspect-action" id="nav-fuse-btn">▶ Replace 30-Amp Fuse</button>`;
      } else {
        html += InspectModal.row('Full Repair', 'Requires 30-Amp Fuse', 'inspect-warn');
      }
    }

    // Course correction — always available
    if (drifting) {
      const label = sys.status === 'operational' ? '▶ Course Correction' : '▶ Manual Course Correction';
      html += `<button class="inspect-action" id="nav-correct-btn">${label}</button>`;
    } else {
      html += `<button class="inspect-action" id="nav-correct-btn">▶ Confirm Trajectory</button>`;
    }

    // Restart if degraded/failed/offline
    if (sys.status !== 'operational') {
      html += `<button class="inspect-action" id="nav-restart-btn">⟳ Restart Navigation</button>`;
    }

    // Diagnostics — always available
    html += `<button class="inspect-action" id="nav-diag-btn">📡 Run Diagnostics</button>`;

    html += `</div>`;

    // Purge if conditions active
    const navConds = Ship.conditions.filter(c => c.system === 'navigation');
    if (navConds.length > 0) {
      for (const c of navConds) {
        html += InspectModal.row('⚠ Alert', c.description, 'inspect-danger');
      }
      html += `<div style="margin-top:4px"><button class="inspect-action" id="nav-purge-btn">⟳ Purge System</button></div>`;
    }
    // Scanner contacts
    if (Ship.state.scannerContacts.length > 0) {
      html += '<div style="margin-top:6px;border-top:1px solid #333;padding-top:4px">';
      html += '<div class="inspect-row" style="color:#666">Scanner contacts:</div>';
      for (const c of Ship.state.scannerContacts) {
        html += `<div class="inspect-row"><span class="inspect-warn">${c.id}:</span> ${c.description}`;
        if (c.bearing) html += ` (bearing ${c.bearing})`;
        if (c.distance) html += ` — ${c.distance}`;
        html += '</div>';
      }
      html += '</div>';
    }

    // Recent nav log
    const recent = Ship.records.navigation_log.slice(-2);
    html += '<div style="margin-top:6px;border-top:1px solid #333;padding-top:4px">';
    for (const entry of recent) {
      html += `<div class="inspect-row"><span class="inspect-label">${entry.date}</span> ${entry.entry}</div>`;
    }
    html += '</div>';
    InspectModal.open('NAV COMPUTER', html, sys);
    // Wire up buttons
    const fuseBtn = document.getElementById('nav-fuse-btn');
    if (fuseBtn) {
      fuseBtn.addEventListener('click', () => {
        const fuse = player.inventory.find(i => i.id === 'fuse');
        if (fuse) {
          sys.status = 'operational';
          sys.health = 100;
          player.inventory = player.inventory.filter(i => i !== fuse);
          Ship.removeConditionsForSystem('navigation');
          Chat.addMessage('system', 'Fuse replaced. Navigation restored to full operation.');
          Agents.logAction('Replaced navigation fuse');
          Agents.notifyAriaOfRepair('Navigation', 'fuse replaced, fully operational');
        }
        InspectModal.close();
      });
    }
    const correctBtn = document.getElementById('nav-correct-btn');
    if (correctBtn) {
      correctBtn.addEventListener('click', () => {
        const currentlyDrifting = Ship.state.driftSpeed > 0.1;
        if (!currentlyDrifting) {
          Chat.addMessage('system', `Trajectory confirmed. On course — ${Ship.state.driftDistance.toFixed(0)}m clearance from asteroid field.`);
          Agents.logAction('Confirmed trajectory');
        } else {
          const effective = sys.status === 'operational';
          const speedReduction = effective ? 2 : 0.8;
          const distRecovery = effective ? 50 : 15;
          Ship.state.driftSpeed = Math.max(0, Ship.state.driftSpeed - speedReduction);
          Ship.state.driftDistance = Math.min(1000, Ship.state.driftDistance + distRecovery);
          const quality = effective ? 'Course correction applied' : 'Manual correction — limited without full navigation';
          Chat.addMessage('system', `${quality}. Drift: ${Ship.state.driftSpeed.toFixed(1)}m/s, distance: ${Ship.state.driftDistance.toFixed(0)}m.`);
          Agents.logAction(effective ? 'Applied course correction' : 'Applied manual course correction (degraded)');
        }
        InspectModal.close();
      });
    }
    const diagBtn = document.getElementById('nav-diag-btn');
    if (diagBtn) {
      diagBtn.addEventListener('click', () => {
        const issues = [];
        if (sys.status !== 'operational') issues.push(`Navigation ${sys.status} — health ${sys.health}%`);
        if (Ship.state.driftSpeed > 0.1) issues.push(`Drift detected: ${Ship.state.driftSpeed.toFixed(1)}m/s`);
        const navConds = Ship.conditions.filter(c => c.system === 'navigation');
        for (const c of navConds) issues.push(c.description);
        if (issues.length === 0) {
          Chat.addMessage('system', 'Navigation diagnostics: All systems nominal. No anomalies detected.');
        } else {
          Chat.addMessage('system', `Navigation diagnostics: ${issues.join('. ')}.`);
        }
        Agents.logAction('Ran navigation diagnostics');
        InspectModal.close();
      });
    }
    const restartBtn = document.getElementById('nav-restart-btn');
    if (restartBtn) {
      restartBtn.addEventListener('click', () => {
        const result = Ship.actions.restart_system('navigation');
        Chat.addMessage('system', result);
        Agents.logAction('Restarted navigation');
        InspectModal.close();
      });
    }
    const purgeBtn = document.getElementById('nav-purge-btn');
    if (purgeBtn) {
      purgeBtn.addEventListener('click', () => {
        const result = Ship.actions.purge_system('navigation');
        Chat.addMessage('system', result);
        Agents.logAction('Purged navigation');
        InspectModal.close();
      });
    }
    Agents.logAction('Checked navigation computer');
    return true;
  },

  comms(sys) {
    const hasPower = Ship.state.powerRatio > 0.3;
    const isOperational = sys.status === 'operational';
    const isDegraded = sys.status === 'degraded' || sys.status === 'warning';
    const canScan = hasPower && (isOperational || isDegraded);
    const canBroadcast = hasPower && isOperational;

    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    if (isOperational) {
      html += InspectModal.row('Signal', 'Nominal', 'inspect-ok');
    } else if (isDegraded) {
      html += InspectModal.row('Signal', 'Degraded — partial reception', 'inspect-warn');
    } else {
      html += InspectModal.row('Signal', 'OFFLINE', 'inspect-danger');
    }
    html += InspectModal.row('Power', hasPower ? 'Sufficient' : 'Insufficient', hasPower ? 'inspect-ok' : 'inspect-danger');

    // Actions — always have something to do
    html += `<div style="margin-top:8px">`;
    html += `<button class="inspect-action" id="comms-scan-btn">📡 Scan Frequencies</button>`;
    html += `<button class="inspect-action" id="comms-distress-btn">🆘 Broadcast Distress</button>`;
    if (!isOperational) {
      html += `<button class="inspect-action" id="comms-restart-btn">⟳ Restart Comms Array</button>`;
    }
    // Conditions
    const commsConds = Ship.conditions.filter(c => c.system === 'comms');
    if (commsConds.length > 0) {
      html += `<button class="inspect-action" id="comms-purge-btn">⟳ Purge Interference</button>`;
    }
    html += `<button class="inspect-action" id="comms-diag-btn">📋 Run Diagnostics</button>`;
    html += `</div>`;

    // Conditions display
    if (commsConds.length > 0) {
      for (const c of commsConds) {
        html += InspectModal.row('⚠ Alert', c.description, 'inspect-danger');
      }
    }

    // Recent comms
    html += '<div style="margin-top:6px;border-top:1px solid #333;padding-top:4px">';
    const recent = Ship.records.comms_log.slice(-3);
    for (const entry of recent) {
      const fromCls = entry.from === 'Unknown' ? 'inspect-warn' : 'inspect-label';
      html += `<div class="inspect-row"><span class="${fromCls}">[${entry.date}] ${entry.from}:</span> ${entry.message}</div>`;
    }
    html += '</div>';
    InspectModal.open('COMMS ARRAY', html, sys);

    // Wire up buttons
    document.getElementById('comms-scan-btn').addEventListener('click', () => {
      if (!hasPower) {
        Chat.addMessage('system', 'Insufficient power to scan.');
      } else if (!canScan) {
        Chat.addMessage('system', 'Comms array offline. Try restarting it first.');
      } else if (isDegraded) {
        Chat.addMessage('system', 'Scanning on degraded array... Partial results. Signal fragments detected but cannot resolve full transmissions. Array needs repair for clean reception.');
        Agents.logAction('Scanned comms (degraded)');
      } else {
        Chat.addMessage('system', 'Scanning all frequencies... No new transmissions detected. The sector 7G signal fragment remains on file.');
        Agents.logAction('Scanned comms frequencies');
      }
      InspectModal.close();
    });
    document.getElementById('comms-distress-btn').addEventListener('click', () => {
      if (!hasPower) {
        Chat.addMessage('system', 'Insufficient power to broadcast.');
      } else if (!canBroadcast) {
        Chat.addMessage('system', isDegraded
          ? 'Array degraded — cannot broadcast reliably. Try restarting or purging interference first.'
          : 'Comms array offline. Try restarting it first.');
      } else {
        Ship.records.comms_log.push({
          date: '2193-03-05',
          from: 'MSV Verdant',
          message: 'Mayday — MSV Verdant requesting immediate assistance. Multiple system failures. Position transmitted.',
        });
        Chat.addMessage('system', 'Distress signal broadcast on all frequencies. No response yet — we may be out of range.');
        Agents.logAction('Broadcast distress signal');
      }
      InspectModal.close();
    });
    const restartBtn = document.getElementById('comms-restart-btn');
    if (restartBtn) {
      restartBtn.addEventListener('click', () => {
        const result = Ship.actions.restart_system('comms');
        Chat.addMessage('system', result);
        Agents.logAction('Restarted comms array');
        InspectModal.close();
      });
    }
    const purgeBtn = document.getElementById('comms-purge-btn');
    if (purgeBtn) {
      purgeBtn.addEventListener('click', () => {
        const result = Ship.actions.purge_system('comms');
        Chat.addMessage('system', result);
        Agents.logAction('Purged comms interference');
        InspectModal.close();
      });
    }
    const diagBtn = document.getElementById('comms-diag-btn');
    if (diagBtn) {
      diagBtn.addEventListener('click', () => {
        const issues = [];
        if (!isOperational) issues.push(`Array ${sys.status}`);
        if (!hasPower) issues.push('Insufficient power');
        if (commsConds.length > 0) issues.push(commsConds.map(c => c.description).join('; '));
        if (issues.length === 0) {
          Chat.addMessage('system', 'Comms diagnostics: All systems nominal.');
        } else {
          Chat.addMessage('system', `Comms diagnostics: ${issues.join('. ')}.`);
        }
        Agents.logAction('Ran comms diagnostics');
        InspectModal.close();
      });
    }
    Agents.logAction('Checked comms array');
    return true;
  },

  medbay_station(sys, player) {
    const hasPower = Ship.state.powerRatio > 0.3;
    const canHeal = player.health < 100 && sys.status === 'operational' && hasPower;
    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    html += InspectModal.row('Power', hasPower ? 'Sufficient' : 'Insufficient', hasPower ? 'inspect-ok' : 'inspect-danger');
    html += InspectModal.row('Your Health', player.health.toFixed(0) + '%', player.health > 70 ? 'inspect-ok' : player.health > 30 ? 'inspect-warn' : 'inspect-danger');

    // Actions
    html += `<div style="margin-top:8px">`;
    if (canHeal) {
      html += `<button class="inspect-action" id="med-heal-btn">💉 Treat Injuries (+30%)</button>`;
    } else if (player.health < 100) {
      if (!hasPower) {
        html += InspectModal.row('Problem', 'Insufficient power for treatment', 'inspect-danger');
      } else if (sys.status !== 'operational') {
        html += InspectModal.row('Problem', `Med station ${sys.status} — try restarting`, 'inspect-danger');
      }
    }
    if (sys.status !== 'operational') {
      html += `<button class="inspect-action" id="med-restart-btn">⟳ Restart Med Station</button>`;
    }
    const medConds = Ship.conditions.filter(c => c.system === 'medbay_station');
    if (medConds.length > 0) {
      html += `<button class="inspect-action" id="med-purge-btn">⟳ Purge System</button>`;
    }
    html += `<button class="inspect-action" id="med-diag-btn">📋 Run Diagnostics</button>`;
    html += `</div>`;

    // Conditions
    if (medConds.length > 0) {
      for (const c of medConds) {
        html += InspectModal.row('⚠ Alert', c.description, 'inspect-danger');
      }
    }
    html += `<div class="inspect-row" style="margin-top:4px;color:#666">${sys.description}</div>`;
    InspectModal.open('MED STATION', html, sys);

    const healBtn = document.getElementById('med-heal-btn');
    if (healBtn) {
      healBtn.addEventListener('click', () => {
        player.health = Math.min(100, player.health + 30);
        Chat.addMessage('system', `Medical treatment applied. Health: ${player.health.toFixed(0)}%.`);
        Agents.logAction('Used med station');
        InspectModal.close();
      });
    }
    const restartBtn = document.getElementById('med-restart-btn');
    if (restartBtn) {
      restartBtn.addEventListener('click', () => {
        const result = Ship.actions.restart_system('medbay_station');
        Chat.addMessage('system', result);
        Agents.logAction('Restarted med station');
        InspectModal.close();
      });
    }
    const purgeBtn = document.getElementById('med-purge-btn');
    if (purgeBtn) {
      purgeBtn.addEventListener('click', () => {
        const result = Ship.actions.purge_system('medbay_station');
        Chat.addMessage('system', result);
        Agents.logAction('Purged med station');
        InspectModal.close();
      });
    }
    const diagBtn = document.getElementById('med-diag-btn');
    if (diagBtn) {
      diagBtn.addEventListener('click', () => {
        const issues = [];
        if (sys.status !== 'operational') issues.push(`Station ${sys.status}`);
        if (!hasPower) issues.push('Insufficient power');
        if (medConds.length > 0) issues.push(medConds.map(c => c.description).join('; '));
        Chat.addMessage('system', issues.length === 0
          ? 'Med station diagnostics: All systems nominal. Ready for treatment.'
          : `Med station diagnostics: ${issues.join('. ')}.`);
        Agents.logAction('Ran med diagnostics');
        InspectModal.close();
      });
    }
    return true;
  },

  reactor(sys) {
    const temp = Ship.state.reactorTemp;
    const tempCls = temp > 160 ? 'inspect-danger' : temp > 120 ? 'inspect-warn' : 'inspect-ok';
    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    html += InspectModal.row('Health', sys.health + '%');
    html += InspectModal.row('Temperature', temp.toFixed(0) + '°C', tempCls);
    html += InspectModal.row('Output', sys.powerOutput.toFixed(0) + '%');
    html += InspectModal.row('Coolant', Ship.state.coolantLevel.toFixed(0) + '%', Ship.state.coolantLevel > 50 ? 'inspect-ok' : 'inspect-warn');
    // Active conditions on reactor
    const reactorConds = Ship.conditions.filter(c => c.system === 'reactor' || c.system === 'coolant');
    if (reactorConds.length > 0) {
      html += '<div style="margin-top:4px;border-top:1px solid #333;padding-top:4px">';
      for (const c of reactorConds) {
        html += InspectModal.row('⚠ Alert', c.description, 'inspect-danger');
      }
      html += '</div>';
    }
    // Actions
    html += `<div style="margin-top:8px">`;
    html += `<button class="inspect-action" id="reactor-pressure-btn">⬇ Reduce Pressure</button>`;
    if (sys.status !== 'operational') {
      html += `<button class="inspect-action" id="reactor-restart-btn">⟳ Restart Reactor</button>`;
    }
    if (reactorConds.length > 0) {
      html += `<button class="inspect-action" id="reactor-purge-btn">⟳ Purge Systems</button>`;
    }
    html += `<button class="inspect-action" id="reactor-diag-btn">📋 Run Diagnostics</button>`;
    html += `</div>`;
    html += `<div class="inspect-row" style="margin-top:4px;color:#666">${sys.description}</div>`;
    InspectModal.open('REACTOR', html, sys);
    document.getElementById('reactor-pressure-btn').addEventListener('click', () => {
      const result = Ship.actions.reduce_reactor_pressure();
      Chat.addMessage('system', result);
      Agents.logAction('Reduced reactor pressure manually');
      InspectModal.close();
    });
    const restartBtn = document.getElementById('reactor-restart-btn');
    if (restartBtn) {
      restartBtn.addEventListener('click', () => {
        const result = Ship.actions.restart_system('reactor');
        Chat.addMessage('system', result);
        Agents.logAction('Restarted reactor');
        InspectModal.close();
      });
    }
    const purgeBtn = document.getElementById('reactor-purge-btn');
    if (purgeBtn) {
      purgeBtn.addEventListener('click', () => {
        const result = Ship.actions.purge_system('reactor');
        Chat.addMessage('system', result);
        Agents.logAction('Purged reactor systems');
        InspectModal.close();
      });
    }
    const diagBtn = document.getElementById('reactor-diag-btn');
    if (diagBtn) {
      diagBtn.addEventListener('click', () => {
        const issues = [];
        if (sys.status !== 'operational') issues.push(`Reactor ${sys.status}`);
        if (temp > 160) issues.push(`Temperature critical: ${temp.toFixed(0)}°C`);
        else if (temp > 120) issues.push(`Temperature elevated: ${temp.toFixed(0)}°C`);
        if (Ship.state.coolantLevel < 50) issues.push(`Coolant low: ${Ship.state.coolantLevel.toFixed(0)}%`);
        if (reactorConds.length > 0) issues.push(reactorConds.map(c => c.description).join('; '));
        Chat.addMessage('system', issues.length === 0
          ? 'Reactor diagnostics: All systems nominal.'
          : `Reactor diagnostics: ${issues.join('. ')}.`);
        Agents.logAction('Ran reactor diagnostics');
        InspectModal.close();
      });
    }
    Agents.logAction('Inspected Reactor');
    return true;
  },

  o2gen(sys) {
    const o2 = Ship.state.globalOxygen;
    const o2Cls = o2 > 70 ? 'inspect-ok' : o2 > 40 ? 'inspect-warn' : 'inspect-danger';
    const hasPower = Ship.state.powerRatio > 0.3;
    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    html += InspectModal.row('Health', sys.health + '%');
    html += InspectModal.row('Ship O2', o2.toFixed(0) + '%', o2Cls);
    html += InspectModal.row('Output Rate', sys.outputRate + ' units/s');
    html += InspectModal.row('Power', hasPower ? 'Sufficient' : 'Insufficient — output reduced', hasPower ? 'inspect-ok' : 'inspect-danger');
    if (sys.status === 'operational' && hasPower) {
      html += InspectModal.row('Generator', 'RUNNING', 'inspect-ok');
    } else if (sys.status === 'operational') {
      html += InspectModal.row('Generator', 'LOW POWER MODE', 'inspect-warn');
    } else {
      html += InspectModal.row('Generator', 'OFFLINE', 'inspect-danger');
    }
    // Actions for non-operational
    if (sys.status !== 'operational') {
      html += `<div style="margin-top:8px"><button class="inspect-action" id="o2-restart-btn">⟳ Restart Generator</button></div>`;
    }
    // Show conditions
    const conds = Ship.conditions.filter(c => c.system === 'o2gen');
    if (conds.length > 0) {
      for (const c of conds) {
        html += InspectModal.row('⚠ Alert', c.description, 'inspect-danger');
      }
    }
    html += `<div style="margin-top:8px">`;
    if (conds.length > 0) {
      html += `<button class="inspect-action" id="o2-purge-btn">⟳ Purge System</button>`;
    }
    html += `<button class="inspect-action" id="o2-diag-btn">📋 Run Diagnostics</button>`;
    html += `</div>`;
    html += `<div class="inspect-row" style="margin-top:4px;color:#666">${sys.description}</div>`;
    InspectModal.open('O2 GENERATOR', html, sys);
    const restartBtn = document.getElementById('o2-restart-btn');
    if (restartBtn) {
      restartBtn.addEventListener('click', () => {
        const result = Ship.actions.restart_system('o2gen');
        Chat.addMessage('system', result);
        Agents.logAction('Restarted O2 generator');
        InspectModal.close();
      });
    }
    const purgeBtn = document.getElementById('o2-purge-btn');
    if (purgeBtn) {
      purgeBtn.addEventListener('click', () => {
        const result = Ship.actions.purge_system('o2gen');
        Chat.addMessage('system', result);
        Agents.logAction('Purged O2 generator');
        InspectModal.close();
      });
    }
    const diagBtn = document.getElementById('o2-diag-btn');
    if (diagBtn) {
      diagBtn.addEventListener('click', () => {
        const issues = [];
        if (sys.status !== 'operational') issues.push(`Generator ${sys.status}`);
        if (!hasPower) issues.push('Insufficient power');
        if (o2 < 40) issues.push(`O2 critical: ${o2.toFixed(0)}%`);
        else if (o2 < 70) issues.push(`O2 low: ${o2.toFixed(0)}%`);
        if (conds.length > 0) issues.push(conds.map(c => c.description).join('; '));
        Chat.addMessage('system', issues.length === 0
          ? 'O2 generator diagnostics: All systems nominal.'
          : `O2 generator diagnostics: ${issues.join('. ')}.`);
        Agents.logAction('Ran O2 diagnostics');
        InspectModal.close();
      });
    }
    Agents.logAction('Inspected O2 Generator');
    return true;
  },

  // Viewport — cargo bay window to the outside
  viewport() {
    const desc = Ship.state.viewportDescription || 'Stars drift slowly past. Nothing unusual on visual.';
    let html = `<div class="inspect-row" style="color:#8cf;font-style:italic;margin-bottom:8px">${desc}</div>`;

    // Scanner contacts summary
    if (Ship.state.scannerContacts.length > 0) {
      html += '<div style="margin-top:6px;border-top:1px solid #333;padding-top:4px">';
      html += '<div class="inspect-row" style="color:#666">Scanner overlay:</div>';
      for (const c of Ship.state.scannerContacts) {
        html += `<div class="inspect-row"><span class="inspect-warn">${c.id}:</span> ${c.description}`;
        if (c.distance) html += ` (${c.distance})`;
        html += '</div>';
      }
      html += '</div>';
    }

    html += `<div style="margin-top:8px"><button class="inspect-action" id="viewport-observe-btn">Look carefully</button></div>`;
    InspectModal.open('VIEWPORT', html, { x: 470, y: 370 });

    const observeBtn = document.getElementById('viewport-observe-btn');
    if (observeBtn) {
      observeBtn.addEventListener('click', () => {
        Chat.addMessage('system', desc);
        Agents.logAction('Looked out viewport');
        InspectModal.close();
      });
    }
    return true;
  },

  scrubbers(sys) {
    const hasPower = Ship.state.powerRatio > 0.3;
    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    html += InspectModal.row('Health', sys.health + '%');
    html += InspectModal.row('Efficiency', (sys.efficiency || 100) + '%');
    html += InspectModal.row('Power', hasPower ? 'Sufficient' : 'Insufficient', hasPower ? 'inspect-ok' : 'inspect-danger');
    if (sys.status === 'operational' && hasPower) {
      html += InspectModal.row('Scrubbers', 'ACTIVE', 'inspect-ok');
    } else {
      html += InspectModal.row('Scrubbers', 'OFFLINE', 'inspect-danger');
    }
    if (sys.status !== 'operational') {
      html += `<div style="margin-top:8px"><button class="inspect-action" id="scrub-restart-btn">⟳ Restart Scrubbers</button></div>`;
    }
    const conds = Ship.conditions.filter(c => c.system === 'scrubbers');
    if (conds.length > 0) {
      for (const c of conds) {
        html += InspectModal.row('⚠ Alert', c.description, 'inspect-danger');
      }
    }
    html += `<div style="margin-top:8px">`;
    if (conds.length > 0) {
      html += `<button class="inspect-action" id="scrub-purge-btn">⟳ Purge System</button>`;
    }
    html += `<button class="inspect-action" id="scrub-diag-btn">📋 Run Diagnostics</button>`;
    html += `</div>`;
    html += `<div class="inspect-row" style="margin-top:4px;color:#666">${sys.description}</div>`;
    InspectModal.open('CO2 SCRUBBERS', html, sys);
    const restartBtn = document.getElementById('scrub-restart-btn');
    if (restartBtn) {
      restartBtn.addEventListener('click', () => {
        const result = Ship.actions.restart_system('scrubbers');
        Chat.addMessage('system', result);
        Agents.logAction('Restarted scrubbers');
        InspectModal.close();
      });
    }
    const purgeBtn = document.getElementById('scrub-purge-btn');
    if (purgeBtn) {
      purgeBtn.addEventListener('click', () => {
        const result = Ship.actions.purge_system('scrubbers');
        Chat.addMessage('system', result);
        Agents.logAction('Purged scrubbers');
        InspectModal.close();
      });
    }
    const diagBtn = document.getElementById('scrub-diag-btn');
    if (diagBtn) {
      diagBtn.addEventListener('click', () => {
        const issues = [];
        if (sys.status !== 'operational') issues.push(`Scrubbers ${sys.status}`);
        if (!hasPower) issues.push('Insufficient power');
        if (conds.length > 0) issues.push(conds.map(c => c.description).join('; '));
        Chat.addMessage('system', issues.length === 0
          ? 'Scrubber diagnostics: All systems nominal.'
          : `Scrubber diagnostics: ${issues.join('. ')}.`);
        Agents.logAction('Ran scrubber diagnostics');
        InspectModal.close();
      });
    }
    Agents.logAction('Inspected CO2 Scrubbers');
    return true;
  },
};
