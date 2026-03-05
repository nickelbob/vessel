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
      sys.leakRate = Math.max(0.5, sys.leakRate - 0.8);
      Chat.addMessage('system', `Tightened valve. Leak rate reduced to ${sys.leakRate.toFixed(1)}/s. A coolant canister would fully seal it.`);
      return true;
    }
    Chat.addMessage('system', `Coolant Pump: operational. Level: ${Ship.state.coolantLevel.toFixed(0)}%.`);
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
      Chat.addMessage('system', 'Hull breach active. Need hull sealant to repair.');
      return true;
    }
    Chat.addMessage('system', 'Hull Panel: intact.');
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
      Chat.addMessage('system', `Navigation degraded (${sys.health}% health). Might need a replacement fuse.`);
      return true;
    }
    const m = Ship.records.mission;
    const drift = Ship.state.driftSpeed > 0.1
      ? `DRIFT WARNING: ${Ship.state.driftDistance.toFixed(0)}m to asteroid field, closing at ${Ship.state.driftSpeed.toFixed(1)}m/s`
      : `Course stable. ${Ship.state.driftDistance.toFixed(0)}m to nearest hazard.`;
    Chat.addMessage('system', `[NAV COMPUTER] ${m.origin} → ${m.destination} | ${drift}`);
    const recent = Ship.records.navigation_log.slice(-2);
    for (const entry of recent) {
      Chat.addMessage('system', `[NAV LOG ${entry.date}] ${entry.entry}`);
    }
    Agents.logAction('Checked navigation computer');
    return true;
  },

  comms(sys) {
    Chat.addMessage('system', `[COMMS ARRAY] Status: ${sys.status} | Signal strength: ${Ship.state.powerRatio > 0.5 ? 'nominal' : 'weak'}`);
    const recent = Ship.records.comms_log.slice(-3);
    for (const entry of recent) {
      Chat.addMessage('system', `[COMMS ${entry.date}] ${entry.from}: ${entry.message}`);
    }
    Agents.logAction('Checked comms array');
    return true;
  },

  medbay_station(sys, player) {
    if (player.health < 100 && sys.status === 'operational' && Ship.state.powerRatio > 0.3) {
      player.health = Math.min(100, player.health + 30);
      Chat.addMessage('system', `Medical treatment applied. Health: ${player.health.toFixed(0)}%.`);
      return true;
    }
    if (player.health >= 100) {
      Chat.addMessage('system', 'Medical Station: No treatment needed.');
    } else {
      Chat.addMessage('system', 'Medical Station: Insufficient power for treatment.');
    }
    return true;
  },

  reactor(sys) {
    let info = `[REACTOR] Status: ${sys.status} | Health: ${sys.health}%`;
    info += ` | Temp: ${Ship.state.reactorTemp.toFixed(0)}°C | Output: ${sys.powerOutput.toFixed(0)}%`;
    if (Ship.conditions.some(c => c.system === 'reactor')) {
      info += ' | WARNING: Anomalous readings detected';
    }
    if (sys.description) info += ` — ${sys.description}`;
    Chat.addMessage('system', info);
    Agents.logAction('Inspected Reactor');
    return true;
  },
};
