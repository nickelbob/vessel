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
    { date: '2193-03-01', entry: 'ARIA detected anomalous readings from sector 7G. Adjusted course +0.3 degrees.' },
    { date: '2193-03-04', entry: 'Coolant pressure fluctuation logged. Within tolerances. Monitoring.' },
    { date: '2193-03-05', entry: 'Navigation fault triggered emergency cryo revival. Captain awake. Multiple system alerts.' },
  ],
  maintenance_log: [
    { date: '2191-08-02', entry: 'Full refit at Ceres drydock. Reactor core replaced. Coolant lines flushed.' },
    { date: '2192-11-30', entry: 'Coolant pump gasket replaced — minor wear detected during inspection.' },
    { date: '2193-01-10', entry: 'Pre-departure inspection. All systems passed. REX calibrated.' },
    { date: '2193-02-20', entry: 'ARIA: Automated maintenance cycle. Noted slight vibration in coolant pump housing — logged for next port inspection.' },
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
      date: '2193-01-10',
      entry: `Pre-flight. Five months solo on a freighter. Could be worse — could be stuck on Ceres watching the ice miners drink themselves blind. At least the Verdant's quiet. ARIA seems competent. REX is... REX. He asked me three times if I'd packed enough thermal paste. Three times.`,
    },
    {
      date: '2193-01-15',
      entry: `Departure day. Watched Ceres shrink to a dot. Strange feeling. Dr. Vasquez waved me off from the observation deck — or I imagined she did. Probably shouldn't have left things the way I did. Told her I'd be back in four months. She said "sure you will" in that voice. You know the one.`,
    },
    {
      date: '2193-01-22',
      entry: `Week one. Ship runs itself. ARIA handles nav, REX handles maintenance, I handle... staring at bulkheads? Read through the colony manifest. These people are waiting on atmospheric processors. Their kids are breathing recycled air from machines older than I am. No pressure.`,
    },
    {
      date: '2193-01-28',
      entry: `Passed Jupiter. Always feels like crossing a threshold. Everything past here is just... dark and far. Called Elena on the tightbeam. 14-minute delay each way. She laughed at something I said 28 minutes ago. Relativity is hell on timing.`,
    },
    {
      date: '2193-02-05',
      entry: `Found a bottle of Ganymede whiskey in the cargo bay. Not on the manifest. Someone at Ceres must have slipped it in. Drank half watching the stars. ARIA asked if I was "experiencing emotional distress." I told her I was experiencing good whiskey. She didn't get it. AIs never do.`,
    },
    {
      date: '2193-02-10',
      entry: `Been thinking about the Vasquez thing. She said the problem isn't that I leave — everyone leaves. The problem is I'm relieved when I do. Maybe she's right. Maybe that's why I take solo runs. Easier to miss someone than to be with them. Christ. Going to cryo soon. Can't overthink in cryo.`,
    },
    {
      date: '2193-02-13',
      entry: `Last entry before the freeze. Everything's nominal. REX gave me a "pre-cryogenic safety briefing" that lasted 40 minutes. I think he's nervous about being in charge. Told him ARIA's the one in charge. He looked offended. Genuinely offended. Didn't know droids could do that.\n\nSee you on the other side, I guess. If anyone reads this and I didn't wake up — tell Elena I was going to call. I was always going to call.`,
    },
    {
      date: '2193-03-05',
      entry: `Woke up. Emergency revival. Alarms. Ice still in my eyelashes. Something's wrong with the ship. ARIA's talking but I can't focus yet. Head feels like concrete. Need to move.\n\nMore later. If there is a later.`,
    },
  ],
};
