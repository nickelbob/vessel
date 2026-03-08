// Ship ambient hum — procedurally generated with Web Audio API
const Ambience = {
  ctx: null,
  masterGain: null,
  playing: false,
  enabled: true,

  init() {
    // No-op — ambience starts on loading screen "Begin" click
  },

  createAmbience() {
    if (this.ctx) return; // already running
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.15;
    this.masterGain.connect(this.ctx.destination);

    // === Deep engine drone — foundation ===
    // Two detuned sines for a warm beating effect
    this.createTone(32, 'sine', 0.35);
    this.createTone(32.4, 'sine', 0.35);

    // Sub-bass body
    this.createTone(64, 'sine', 0.15);

    // === Mechanical harmonics — gives it texture without noise ===
    // Slightly overdriven triangle for metallic warmth
    this.createTone(96, 'triangle', 0.06);
    this.createTone(128, 'triangle', 0.03);

    // === Reactor pulse — slow throb ===
    this.createPulse(0.5, 48, 'sine', 0.12);

    // === Electrical hum — distant transformer ===
    this.createTone(60, 'sine', 0.04); // mains hum
    this.createTone(120, 'sine', 0.02); // second harmonic

    // === Very subtle air — heavily filtered, almost subliminal ===
    this.createFilteredNoise(200, 0.8, 0.025);

    this.playing = true;
  },

  createTone(freq, type, vol) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();

    osc.type = type;
    osc.frequency.value = freq;
    filter.type = 'lowpass';
    filter.frequency.value = Math.min(freq * 3, 300);
    filter.Q.value = 1;
    gain.gain.value = vol;

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start();
  },

  createPulse(rate, freq, type, vol) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.value = vol * 0.5; // base level

    lfo.type = 'sine';
    lfo.frequency.value = rate;
    lfoGain.gain.value = vol * 0.5; // modulation depth

    lfo.connect(lfoGain);
    lfoGain.connect(gain.gain);
    osc.connect(gain);
    gain.connect(this.masterGain);

    osc.start();
    lfo.start();
  },

  createFilteredNoise(freq, q, vol) {
    const bufferSize = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Brown noise — deeper, less harsh than white
    let last = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + (0.02 * white)) / 1.02;
      data[i] = last * 3.5;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq;
    filter.Q.value = q;

    const gain = this.ctx.createGain();
    gain.gain.value = vol;

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start();
  },

  suspend() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend();
  },

  resume() {
    if (this.ctx && this.enabled && this.ctx.state === 'suspended') this.ctx.resume();
  },

  setVolume(v) {
    if (this.masterGain) this.masterGain.gain.value = Math.max(0, Math.min(1, v));
  },

  toggle() {
    if (!this.ctx) return this.enabled;
    this.enabled = !this.enabled;
    if (this.enabled) {
      this.ctx.resume();
    } else {
      this.ctx.suspend();
    }
    return this.enabled;
  },
};
