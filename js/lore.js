// Ship records and captain's diary — narrative data separate from simulation

const ShipRecords = {
  vessel: {
    name: 'MSV Verdant',
    class: 'Cygnus-IV Light Freighter',
    registry: 'TRN-4471',
    crew_complement: 1,
    ai_systems: ['ARIA (bridge AI)', 'REX (maintenance droid)'],
    commission_date: '2187-03-14',
    last_refit: '2191-08-02',
  },
  mission: {
    id: 'HLG-2193-0477',
    type: 'Colony resupply',
    origin: 'Ceres Station, Belt',
    destination: 'Kepler-442b Colony ("New Verdant")',
    departure: '2193-01-15 06:00 UTC',
    eta_original: '2193-04-22',
    cargo_manifest: [
      'Medical supplies (2.4 tonnes)',
      'Hydroponic seed stock (0.8 tonnes)',
      'Replacement atmospheric processors (3 units)',
      'Personal effects for colonists (1.1 tonnes)',
    ],
    priority: 'Standard — no hazardous materials',
  },
  navigation_log: [
    { date: '2193-01-15', entry: 'Departed Ceres Station. All systems nominal.' },
    { date: '2193-01-28', entry: 'Passed Jupiter orbit. Minor course correction applied.' },
    { date: '2193-02-14', entry: 'Entered deep transit phase. Captain entered cryo.' },
    { date: '2193-03-01', entry: 'ARIA flagged anomalous readings from sector 7G. Logged for review.' },
    { date: '2193-03-04', entry: 'Minor sensor fluctuation during automated systems check. Within tolerances.' },
    { date: '2193-03-05', entry: 'Multiple system alerts triggered emergency cryo revival. Captain awake.' },
  ],
  maintenance_log: [
    { date: '2191-08-02', entry: 'Full refit at Ceres drydock. Reactor core replaced. O2 gen filters swapped.' },
    { date: '2192-11-30', entry: 'Scrubber membrane replaced — minor wear detected during inspection.' },
    { date: '2193-01-10', entry: 'Pre-departure inspection. All systems passed. REX calibrated.' },
    { date: '2193-02-20', entry: 'ARIA: Automated maintenance cycle. Reactor harmonics slightly elevated — logged for next port inspection.' },
  ],
  comms_log: [
    { date: '2193-01-15', from: 'Ceres Control', message: 'MSV Verdant, you are clear for departure. Safe travels, Captain.' },
    { date: '2193-01-28', from: 'Belt Relay 7', message: 'Automated beacon. Next relay: Mars Orbital. Signal strength nominal.' },
    { date: '2193-02-14', from: 'ARIA', message: 'Automated check-in transmitted to Ceres. No response expected for 14 days.' },
    { date: '2193-03-01', from: 'Unknown', message: '[SIGNAL FRAGMENT] ...do not approach sector 7G... repeat... do not...' },
    { date: '2193-03-05', from: 'ARIA', message: 'Emergency beacon activated. No response received. Comms range may be exceeded.' },
  ],
  captains_diary: [
    {
      date: '2193-01-15',
      entry: `Departure day. Watched Ceres shrink to a dot. Five months solo with an AI and a droid. ARIA seems competent. REX asked me three times if I'd packed enough thermal paste. Three times.`,
    },
    {
      date: '2193-02-05',
      entry: `Past Jupiter. Ship runs itself. Found a bottle of Ganymede whiskey in the cargo bay — not on the manifest. Someone at Ceres slipped it in. Drank half watching the stars. ARIA asked if I was "experiencing emotional distress." I told her I was experiencing good whiskey.`,
    },
    {
      date: '2193-02-13',
      entry: `Last entry before the freeze. REX gave me a 40-minute "pre-cryogenic safety briefing." Told him ARIA's the one in charge. He looked genuinely offended.\n\nSee you on the other side. If anyone reads this and I didn't wake up — tell Elena I was going to call.`,
    },
  ],
};
