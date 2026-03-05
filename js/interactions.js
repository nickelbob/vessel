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
      // Tighten valve — action, so chat message
      sys.leakRate = Math.max(0.5, sys.leakRate - 0.8);
      Chat.addMessage('system', `Tightened valve. Leak rate reduced to ${sys.leakRate.toFixed(1)}/s. A coolant canister would fully seal it.`);
      return true;
    }
    // Inspect
    const lvl = Ship.state.coolantLevel;
    const cls = lvl > 60 ? 'inspect-ok' : lvl > 30 ? 'inspect-warn' : 'inspect-danger';
    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    html += InspectModal.row('Coolant Level', lvl.toFixed(0) + '%', cls);
    html += InspectModal.row('Leak', sys.leaking ? `YES (${sys.leakRate.toFixed(1)}/s)` : 'None', sys.leaking ? 'inspect-danger' : 'inspect-ok');
    html += `<div class="inspect-row" style="margin-top:4px;color:#666">${sys.description}</div>`;
    InspectModal.open('COOLANT PUMP', html, sys);
    return true;
  },

  hull_patch(sys, player) {
    const cargo = Ship.getRoomById('cargo');
    if (cargo.hull < 100 || sys.status === 'damaged') {
      const sealant = player.inventory.find(i => i.id === 'sealant');
      if (sealant) {
        cargo.hull = Math.min(100, cargo.hull + 50);
        sys.status = 'operational';
        player.inventory = player.inventory.filter(i => i !== sealant);
        Ship.removeConditionsForSystem('hull_patch');
        Chat.addMessage('system', `Hull breach sealed! Cargo Bay hull: ${cargo.hull.toFixed(0)}%.`);
        Agents.logAction('Sealed hull breach in Cargo Bay');
        return true;
      }
    }
    // Inspect
    const hullPct = cargo.hull;
    const cls = hullPct > 80 ? 'inspect-ok' : hullPct > 50 ? 'inspect-warn' : 'inspect-danger';
    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    html += InspectModal.row('Hull Integrity', hullPct.toFixed(0) + '%', cls);
    if (cargo.hull < 100) {
      html += InspectModal.row('Action Needed', 'Hull Sealant required', 'inspect-warn');
    }
    html += `<div class="inspect-row" style="margin-top:4px;color:#666">${sys.description}</div>`;
    InspectModal.open('HULL PANEL', html, sys);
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
    // Inspect — nav computer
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
    if (sys.status === 'degraded') {
      html += InspectModal.row('Action Needed', '30-Amp Fuse replacement', 'inspect-warn');
    }
    // Recent nav log
    const recent = Ship.records.navigation_log.slice(-2);
    html += '<div style="margin-top:6px;border-top:1px solid #333;padding-top:4px">';
    for (const entry of recent) {
      html += `<div class="inspect-row"><span class="inspect-label">${entry.date}</span> ${entry.entry}</div>`;
    }
    html += '</div>';
    InspectModal.open('NAV COMPUTER', html, sys);
    Agents.logAction('Checked navigation computer');
    return true;
  },

  comms(sys) {
    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    html += InspectModal.row('Signal', Ship.state.powerRatio > 0.5 ? 'Nominal' : 'Weak', Ship.state.powerRatio > 0.5 ? 'inspect-ok' : 'inspect-warn');
    // Recent comms
    html += '<div style="margin-top:6px;border-top:1px solid #333;padding-top:4px">';
    const recent = Ship.records.comms_log.slice(-3);
    for (const entry of recent) {
      const fromCls = entry.from === 'Unknown' ? 'inspect-warn' : 'inspect-label';
      html += `<div class="inspect-row"><span class="${fromCls}">[${entry.date}] ${entry.from}:</span> ${entry.message}</div>`;
    }
    html += '</div>';
    InspectModal.open('COMMS ARRAY', html, sys);
    Agents.logAction('Checked comms array');
    return true;
  },

  medbay_station(sys, player) {
    if (player.health < 100 && sys.status === 'operational' && Ship.state.powerRatio > 0.3) {
      player.health = Math.min(100, player.health + 30);
      Chat.addMessage('system', `Medical treatment applied. Health: ${player.health.toFixed(0)}%.`);
      return true;
    }
    // Inspect
    let html = InspectModal.row('Status', sys.status, InspectModal.statusClass(sys.status));
    html += InspectModal.row('Power', Ship.state.powerRatio > 0.3 ? 'Sufficient' : 'Insufficient', Ship.state.powerRatio > 0.3 ? 'inspect-ok' : 'inspect-danger');
    html += InspectModal.row('Your Health', player.health.toFixed(0) + '%', player.health > 70 ? 'inspect-ok' : player.health > 30 ? 'inspect-warn' : 'inspect-danger');
    if (player.health >= 100) {
      html += `<div class="inspect-row" style="color:#666">No treatment needed.</div>`;
    } else if (Ship.state.powerRatio <= 0.3) {
      html += InspectModal.row('Problem', 'Insufficient power for treatment', 'inspect-danger');
    }
    html += `<div class="inspect-row" style="margin-top:4px;color:#666">${sys.description}</div>`;
    InspectModal.open('MED STATION', html, sys);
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
    if (Ship.conditions.some(c => c.system === 'reactor')) {
      html += InspectModal.row('Warning', 'Anomalous readings detected', 'inspect-danger');
    }
    html += `<div class="inspect-row" style="margin-top:4px;color:#666">${sys.description}</div>`;
    InspectModal.open('REACTOR', html, sys);
    Agents.logAction('Inspected Reactor');
    return true;
  },
};
