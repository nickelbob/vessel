// Speech synthesis — ElevenLabs with browser TTS fallback
const Speech = {
  enabled: true,
  mode: 'unknown', // 'elevenlabs', 'browser', or 'off' — resolved on first speak
  audioQueue: [],
  playing: false,
  currentAudio: null,
  checkedElevenLabs: false,

  // Browser TTS fallback
  synth: window.speechSynthesis,
  voices: [],
  ariaVoice: null,
  rexVoice: null,
  browserReady: false,

  init() {
    // Set up browser TTS as fallback
    if (this.synth) {
      const loadVoices = () => {
        this.voices = this.synth.getVoices();
        if (this.voices.length === 0) return;
        this.browserReady = true;
        const english = this.voices.filter(v => v.lang.startsWith('en'));
        this.ariaVoice = english.find(v => /samantha/i.test(v.name))
          || english.find(v => /google.*uk.*female/i.test(v.name))
          || english.find(v => /female/i.test(v.name))
          || english[0] || this.voices[0];
        this.rexVoice = english.find(v => /daniel/i.test(v.name))
          || english.find(v => /google.*uk.*male/i.test(v.name))
          || english.find(v => /male/i.test(v.name) && !/female/i.test(v.name))
          || english[1] || english[0] || this.voices[0];
      };
      loadVoices();
      if (this.synth.onvoiceschanged !== undefined) {
        this.synth.onvoiceschanged = loadVoices;
      }
    }
  },

  cleanText(text) {
    return text
      .replace(/\[ACTION:[^\]]*\]/g, '')
      .replace(/\[TODO:[^\]]*\]/g, '')
      .replace(/\[REMOVE_TODO:[^\]]*\]/g, '')
      .replace(/\[PANEL:[^\]]*\][\s\S]*?\[\/PANEL\]/g, '')
      .replace(/\*[^*]+\*/g, '')
      .trim();
  },

  speak(type, text) {
    if (!this.enabled || !text) return;
    if (type !== 'ai' && type !== 'droid') return;

    const clean = this.cleanText(text);
    if (!clean) return;

    this.audioQueue.push({ type, text: clean });
    if (!this.playing) this.processQueue();
  },

  async processQueue() {
    if (this.audioQueue.length === 0) {
      this.playing = false;
      return;
    }
    this.playing = true;
    const { type, text } = this.audioQueue.shift();

    // Try ElevenLabs
    if (this.mode !== 'browser') {
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ character: type, text }),
        });

        if (res.status === 501) {
          // No API key — permanently fall back
          console.log('[Speech] No ElevenLabs key — using browser TTS');
          this.mode = 'browser';
        } else if (res.ok) {
          this.mode = 'elevenlabs';
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          await this.playAudio(url, type);
          this.processQueue();
          return;
        } else {
          console.warn('[Speech] ElevenLabs error:', res.status);
        }
      } catch (e) {
        console.warn('[Speech] ElevenLabs fetch failed:', e);
      }
    }

    // Fallback to browser TTS
    this.speakBrowser(type, text);
    this.playing = false;
    // Process remaining queue items
    if (this.audioQueue.length > 0) this.processQueue();
  },

  // Lazy-init audio context and shared reverb
  getAudioCtx() {
    if (!this._audioCtx) {
      this._audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    return this._audioCtx;
  },

  // Generate a ship-interior impulse response: short, metallic, tight reflections
  getReverbNode() {
    if (this._reverb) return this._reverb;
    const ctx = this.getAudioCtx();
    const rate = ctx.sampleRate;
    const length = rate * 0.4; // 0.4s decay — tight metal room
    const buffer = ctx.createBuffer(2, length, rate);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / rate;
        // Fast initial decay + slower tail for metallic space
        const envelope = Math.exp(-t * 6) * 0.6 + Math.exp(-t * 2) * 0.4;
        // Early reflections — discrete echoes off metal walls
        let sample = (Math.random() * 2 - 1) * envelope;
        // Add a few strong early reflections
        if (i === Math.floor(rate * 0.012)) sample += 0.3 * (ch === 0 ? 1 : -1);
        if (i === Math.floor(rate * 0.024)) sample += 0.2 * (ch === 0 ? -1 : 1);
        if (i === Math.floor(rate * 0.041)) sample += 0.15;
        data[i] = sample;
      }
    }

    const convolver = ctx.createConvolver();
    convolver.buffer = buffer;
    this._reverb = convolver;
    return convolver;
  },

  // Play ARIA audio through Web Audio with ship reverb
  async playAudio(url, type) {
    if (type === 'droid') return this.playRobotAudio(url);

    const ctx = this.getAudioCtx();
    try {
      const response = await fetch(url);
      const arrayBuf = await response.arrayBuffer();
      const audioBuf = await ctx.decodeAudioData(arrayBuf);
      URL.revokeObjectURL(url);

      const source = ctx.createBufferSource();
      source.buffer = audioBuf;
      // Dry/wet mix for reverb
      const dryGain = ctx.createGain();
      const wetGain = ctx.createGain();
      dryGain.gain.value = 0.92;
      wetGain.gain.value = 0.08;

      const reverb = this.getReverbNode();
      const outGain = ctx.createGain();
      outGain.gain.value = 1.0;

      // Chain: source → dry → out, source → reverb → wet → out
      source.connect(dryGain);
      dryGain.connect(outGain);
      source.connect(reverb);
      reverb.connect(wetGain);
      wetGain.connect(outGain);
      outGain.connect(ctx.destination);

      source.start();

      return new Promise((resolve) => {
        source.onended = () => {
          this.currentAudio = null;
          resolve();
        };
        this.currentAudio = { pause: () => source.stop() };
      });
    } catch {
      URL.revokeObjectURL(url);
      return;
    }
  },

  // Play audio through Web Audio with robot effect chain + reverb
  async playRobotAudio(url) {
    const ctx = this.getAudioCtx();
    try {
      const response = await fetch(url);
      const arrayBuf = await response.arrayBuffer();
      const audioBuf = await ctx.decodeAudioData(arrayBuf);
      URL.revokeObjectURL(url);

      const source = ctx.createBufferSource();
      source.buffer = audioBuf;
      // Bandpass filter — tinny speaker, narrower for more robotic tone
      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 1800;
      bandpass.Q.value = 1.5;

      // High shelf cut — remove remaining warmth
      const highCut = ctx.createBiquadFilter();
      highCut.type = 'highshelf';
      highCut.frequency.value = 4000;
      highCut.gain.value = -6;

      // Ring modulation — metallic robotic overtone
      const ringOsc = ctx.createOscillator();
      const ringGain = ctx.createGain();
      ringOsc.type = 'square';
      ringOsc.frequency.value = 50;
      ringGain.gain.value = 0.25;
      ringOsc.connect(ringGain);

      // Waveshaper — harder distortion for crunchier robot voice
      const shaper = ctx.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const x = (i / 128) - 1;
        curve[i] = Math.tanh(x * 2.5);
      }
      shaper.curve = curve;

      // Dry robot chain output
      const robotGain = ctx.createGain();
      robotGain.gain.value = 1.3;

      // Reverb wet path — minimal, it's a speaker not a room
      const reverb = this.getReverbNode();
      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.05;

      const outGain = ctx.createGain();
      outGain.gain.value = 1.0;

      // Chain: source → bandpass → highCut → shaper → robotGain → out
      //        robotGain → reverb → wetGain → out
      source.connect(bandpass);
      bandpass.connect(highCut);
      highCut.connect(shaper);
      shaper.connect(robotGain);
      ringGain.connect(robotGain.gain);
      robotGain.connect(outGain);
      robotGain.connect(reverb);
      reverb.connect(wetGain);
      wetGain.connect(outGain);
      outGain.connect(ctx.destination);

      ringOsc.start();
      source.start();

      return new Promise((resolve) => {
        source.onended = () => {
          ringOsc.stop();
          this.currentAudio = null;
          resolve();
        };
        this.currentAudio = { pause: () => { source.stop(); ringOsc.stop(); } };
      });
    } catch {
      URL.revokeObjectURL(url);
      return;
    }
  },

  speakBrowser(type, text) {
    if (!this.browserReady) return;
    this.synth.cancel();

    const utter = new SpeechSynthesisUtterance(text);
    if (type === 'ai') {
      utter.voice = this.ariaVoice;
      utter.rate = 0.95;
      utter.pitch = 1.1;
      utter.volume = 0.9;
    } else {
      utter.voice = this.rexVoice;
      utter.rate = 1.1;
      utter.pitch = 1.3;
      utter.volume = 0.85;
    }
    this.synth.speak(utter);
  },

  stop() {
    this.audioQueue = [];
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio = null;
    }
    this.playing = false;
    if (this.synth) this.synth.cancel();
  },

  toggle() {
    if (this.enabled) {
      this.enabled = false;
      this.stop();
    } else {
      this.enabled = true;
    }
    return this.enabled;
  },
};
