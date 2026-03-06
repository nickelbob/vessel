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
    // If leaking and player has canister, auto-apply it
    if (sys.leaking) {
      const canister = player.inventory.find(i => i.id === 'coolant_canister');
      if (canister) {
        Ship.state.coolantLevel = Math.min(100, Ship.state.coolantLevel + 50);
        sys.leaking = false;
        sys.leakRate = 0;
        player.inventory = player.inventory.filter(i => i !== canister);
        Ship.removeConditionsForSystem('coolant');
        Chat.addMessage('system', 'Coolant canister applied. Leak sealed. Coolant replenished to ' + Ship.state.coolantLevel.toFixed(0) + '%.');
        Agents.logAction('Sealed coolant leak with canister');
        return true;
      }
    }
    // Inspect panel
    const lvl = Ship.state.coolantLevel;
    const cls = lvl > 60 ? 'inspect-ok' : lvl > 30 ? 'inspect-warn' : 'inspect-danger';
    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    html += InspectModal.row('Coolant Level', lvl.toFixed(0) + '%', cls);
    html += InspectModal.row('Leak', sys.leaking ? `YES (${sys.leakRate.toFixed(1)}/s)` : 'None', sys.leaking ? 'inspect-danger' : 'inspect-ok');
    // Recovery status
    if (!sys.leaking && sys.status === 'operational' && Ship.state.powerRatio > 0.3) {
      if (lvl < 100) {
        html += InspectModal.row('Pump', 'REPLENISHING', 'inspect-ok');
      } else {
        html += InspectModal.row('Pump', 'NOMINAL', 'inspect-ok');
      }
    } else if (!sys.leaking) {
      html += InspectModal.row('Pump', 'OFFLINE — insufficient power', 'inspect-danger');
    }
    // Actions
    if (sys.leaking) {
      html += `<div style="margin-top:8px"><button class="inspect-action" id="coolant-tighten-btn">🔧 Tighten Valve</button></div>`;
      const hasCanister = player.inventory.find(i => i.id === 'coolant_canister');
      if (hasCanister) {
        html += `<div><button class="inspect-action" id="coolant-canister-btn">▶ Apply Coolant Canister</button></div>`;
      } else {
        html += InspectModal.row('Full Repair', 'Requires Coolant Canister', 'inspect-warn');
      }
    }
    html += `<div class="inspect-row" style="margin-top:4px;color:#666">${sys.description}</div>`;
    InspectModal.open('COOLANT PUMP', html, sys);
    // Wire up buttons
    const tightenBtn = document.getElementById('coolant-tighten-btn');
    if (tightenBtn) {
      tightenBtn.addEventListener('click', () => {
        sys.leakRate = Math.max(0.5, sys.leakRate - 0.8);
        Chat.addMessage('system', `Tightened valve. Leak rate reduced to ${sys.leakRate.toFixed(1)}/s.`);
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
          sys.leaking = false;
          sys.leakRate = 0;
          player.inventory = player.inventory.filter(i => i !== canister);
          Ship.removeConditionsForSystem('coolant');
          Chat.addMessage('system', 'Coolant canister applied. Leak sealed.');
          Agents.logAction('Sealed coolant leak with canister');
        }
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
    // O2 leak warning
    if (cargo.hull < 50) {
      html += InspectModal.row('Atmosphere', `O2 leaking — hull below 50%`, 'inspect-danger');
    }
    // Actions
    if (cargo.hull < 100 || sys.status === 'damaged') {
      const sealant = player.inventory.find(i => i.id === 'sealant');
      if (sealant) {
        html += `<div style="margin-top:8px"><button class="inspect-action" id="hull-seal-btn">▶ Apply Hull Sealant</button></div>`;
      } else {
        html += InspectModal.row('Repair', 'Requires Hull Sealant', 'inspect-warn');
      }
    } else {
      html += InspectModal.row('Integrity', 'No breaches detected', 'inspect-ok');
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
        }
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
    if (sys.status === 'degraded') {
      html += InspectModal.row('Action Needed', '30-Amp Fuse replacement', 'inspect-warn');
    }
    // Course correction button
    if (sys.status === 'operational' && drifting) {
      html += `<div style="margin-top:8px"><button class="inspect-action" id="nav-correct-btn">▶ Emergency Course Correction</button></div>`;
    }
    // Recent nav log
    const recent = Ship.records.navigation_log.slice(-2);
    html += '<div style="margin-top:6px;border-top:1px solid #333;padding-top:4px">';
    for (const entry of recent) {
      html += `<div class="inspect-row"><span class="inspect-label">${entry.date}</span> ${entry.entry}</div>`;
    }
    html += '</div>';
    InspectModal.open('NAV COMPUTER', html, sys);
    // Wire up course correction button
    const btn = document.getElementById('nav-correct-btn');
    if (btn) {
      btn.addEventListener('click', () => {
        Ship.state.driftSpeed = Math.max(0, Ship.state.driftSpeed - 2);
        Ship.state.driftDistance = Math.min(1000, Ship.state.driftDistance + 50);
        Chat.addMessage('system', `Emergency course correction applied. Drift speed reduced, distance recovered to ${Ship.state.driftDistance.toFixed(0)}m.`);
        Agents.logAction('Applied emergency course correction');
        InspectModal.close();
      });
    }
    Agents.logAction('Checked navigation computer');
    return true;
  },

  comms(sys) {
    const signalOk = Ship.state.powerRatio > 0.5 && sys.status === 'operational';
    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    html += InspectModal.row('Signal', signalOk ? 'Nominal' : 'Weak', signalOk ? 'inspect-ok' : 'inspect-warn');
    html += InspectModal.row('Power', Ship.state.powerRatio > 0.5 ? 'Sufficient' : 'Low — signal degraded', Ship.state.powerRatio > 0.5 ? 'inspect-ok' : 'inspect-warn');
    // Actions
    html += `<div style="margin-top:8px">`;
    html += `<button class="inspect-action" id="comms-scan-btn">📡 Scan Frequencies</button>`;
    html += `<button class="inspect-action" id="comms-distress-btn">🆘 Broadcast Distress</button>`;
    html += `</div>`;
    // Recent comms
    html += '<div style="margin-top:6px;border-top:1px solid #333;padding-top:4px">';
    const recent = Ship.records.comms_log.slice(-3);
    for (const entry of recent) {
      const fromCls = entry.from === 'Unknown' ? 'inspect-warn' : 'inspect-label';
      html += `<div class="inspect-row"><span class="${fromCls}">[${entry.date}] ${entry.from}:</span> ${entry.message}</div>`;
    }
    html += '</div>';
    InspectModal.open('COMMS ARRAY', html, sys);
    document.getElementById('comms-scan-btn').addEventListener('click', () => {
      if (!signalOk) {
        Chat.addMessage('system', 'Signal too weak to scan. Need more power to the comms array.');
      } else {
        Chat.addMessage('system', 'Scanning all frequencies... No new transmissions detected. The sector 7G signal fragment remains on file.');
        Agents.logAction('Scanned comms frequencies');
      }
      InspectModal.close();
    });
    document.getElementById('comms-distress-btn').addEventListener('click', () => {
      if (!signalOk) {
        Chat.addMessage('system', 'Insufficient signal strength to broadcast. Comms array needs more power.');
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
    Agents.logAction('Checked comms array');
    return true;
  },

  medbay_station(sys, player) {
    const hasPower = Ship.state.powerRatio > 0.3;
    const canHeal = player.health < 100 && sys.status === 'operational' && hasPower;
    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    html += InspectModal.row('Power', hasPower ? 'Sufficient' : 'Insufficient', hasPower ? 'inspect-ok' : 'inspect-danger');
    html += InspectModal.row('Your Health', player.health.toFixed(0) + '%', player.health > 70 ? 'inspect-ok' : player.health > 30 ? 'inspect-warn' : 'inspect-danger');
    if (canHeal) {
      html += `<div style="margin-top:8px"><button class="inspect-action" id="med-heal-btn">💉 Treat Injuries (+30%)</button></div>`;
    } else if (player.health >= 100) {
      html += `<div class="inspect-row" style="color:#666">No treatment needed.</div>`;
    } else if (!hasPower) {
      html += InspectModal.row('Problem', 'Insufficient power for treatment', 'inspect-danger');
    } else if (sys.status !== 'operational') {
      html += InspectModal.row('Problem', 'Med station offline', 'inspect-danger');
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
    if (reactorConds.length > 0) {
      html += `<button class="inspect-action" id="reactor-purge-btn">⟳ Purge Systems</button>`;
    }
    html += `</div>`;
    html += `<div class="inspect-row" style="margin-top:4px;color:#666">${sys.description}</div>`;
    InspectModal.open('REACTOR', html, sys);
    document.getElementById('reactor-pressure-btn').addEventListener('click', () => {
      const result = Ship.actions.reduce_reactor_pressure();
      Chat.addMessage('system', result);
      Agents.logAction('Reduced reactor pressure manually');
      InspectModal.close();
    });
    const purgeBtn = document.getElementById('reactor-purge-btn');
    if (purgeBtn) {
      purgeBtn.addEventListener('click', () => {
        const result = Ship.actions.purge_system('reactor');
        Chat.addMessage('system', result);
        Agents.logAction('Purged reactor systems');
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
      html += `<div style="margin-top:4px"><button class="inspect-action" id="o2-purge-btn">⟳ Purge System</button></div>`;
    }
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
    Agents.logAction('Inspected O2 Generator');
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
      html += `<div style="margin-top:4px"><button class="inspect-action" id="scrub-purge-btn">⟳ Purge System</button></div>`;
    }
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
    Agents.logAction('Inspected CO2 Scrubbers');
    return true;
  },
};
