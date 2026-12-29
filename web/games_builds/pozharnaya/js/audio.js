/* Синтезированные звуки на Web Audio API — без внешних файлов, работает офлайн. */
window.FIRE = window.FIRE || {};

FIRE.Audio = (function () {
  let ctx = null;
  let muted = false;
  let musicTimer = 0;
  let musicStep = 0;
  let musicMode = 'none'; // none | calm | sad

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, dur, opts) {
    if (muted) return;
    const c = ensure();
    if (!c) return;
    opts = opts || {};
    const now = c.currentTime + (opts.delay || 0);
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(freq, now);
    if (opts.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), now + dur);
    const vol = opts.vol == null ? 0.14 : opts.vol;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(vol, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function noise(dur, vol, filterFreq) {
    if (muted) return;
    const c = ensure();
    if (!c) return;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq || 1200;
    const gain = c.createGain();
    gain.gain.value = vol == null ? 0.12 : vol;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(c.destination);
    src.start();
  }

  function melody(notes, step, opts) {
    notes.forEach(function (n, i) {
      tone(n, step * 0.9, Object.assign({ delay: i * step, type: 'triangle', vol: 0.12 }, opts || {}));
    });
  }

  const api = {
    unlock: ensure,
    setMuted: function (v) { muted = !!v; },
    isMuted: function () { return muted; },
    setMusic: function (mode) {
      if (musicMode !== mode) {
        musicMode = mode;
        musicTimer = 0;
        musicStep = 0;
      }
    },
    update: function (dt) {
      if (muted || musicMode === 'none') return;
      musicTimer -= dt;
      if (musicTimer > 0) return;
      if (musicMode === 'calm') {
        const notes = [523.25, 659.25, 783.99, 659.25, 587.33, 698.46, 880, 698.46];
        tone(notes[musicStep % notes.length], 0.32, { type: 'sine', vol: 0.045 });
        musicTimer = 0.42;
      } else if (musicMode === 'sad') {
        const notes = [440, 392, 349.23, 293.66];
        tone(notes[musicStep % notes.length], 0.45, { type: 'triangle', vol: 0.07 });
        musicTimer = 0.5;
      }
      musicStep++;
    },
    click: function () { tone(660, 0.09, { type: 'triangle', vol: 0.1 }); },
    locked: function () {
      tone(280, 0.12, { type: 'square', vol: 0.06 });
      tone(220, 0.16, { type: 'square', vol: 0.06, delay: 0.12 });
    },
    siren: function () {
      tone(620, 0.22, { type: 'sine', to: 880, vol: 0.06 });
      tone(880, 0.22, { type: 'sine', to: 620, vol: 0.06, delay: 0.22 });
    },
    ladder: function () {
      noise(0.12, 0.08, 2400);
      melody([330, 392, 440, 523], 0.09, { type: 'triangle', vol: 0.09 });
    },
    rescue: function () {
      melody([523.25, 659.25, 783.99, 1046.5], 0.11, { type: 'triangle', vol: 0.14 });
    },
    selectTool: function () { tone(740, 0.11, { type: 'triangle', vol: 0.11, to: 980 }); },
    water: function () { noise(0.45, 0.1, 2200); tone(420, 0.3, { to: 260, vol: 0.05 }); },
    extinguish: function () {
      noise(0.25, 0.09, 1400);
      tone(880, 0.14, { type: 'sine', vol: 0.1 });
      tone(1174.66, 0.16, { type: 'sine', vol: 0.1, delay: 0.1 });
    },
    success: function () {
      melody([523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5], 0.13, { type: 'triangle', vol: 0.16 });
    },
    fail: function () {
      melody([440, 392, 349.23, 293.66, 261.63], 0.24, { type: 'triangle', vol: 0.13 });
    },
    firework: function () {
      noise(0.28, 0.08, 3200);
      tone(1200, 0.08, { type: 'sine', vol: 0.05, to: 500 });
    },
    stopCar: function () {
      tone(760, 0.14, { type: 'triangle', vol: 0.11 });
      tone(620, 0.18, { type: 'triangle', vol: 0.09, delay: 0.1 });
    },
    cuff: function () {
      noise(0.08, 0.1, 3800);
      tone(980, 0.09, { type: 'square', vol: 0.06, delay: 0.08 });
      tone(1320, 0.11, { type: 'triangle', vol: 0.1, delay: 0.16 });
    },
    mistake: function () {
      tone(330, 0.18, { type: 'triangle', vol: 0.1 });
      tone(262, 0.24, { type: 'triangle', vol: 0.1, delay: 0.16 });
    },
    ambulanceSiren: function () {
      // Мягкий «виу-виу» без резких перепадов
      tone(540, 0.42, { type: 'sine', to: 690, vol: 0.045 });
      tone(690, 0.42, { type: 'sine', to: 540, vol: 0.045, delay: 0.42 });
    },
    spray: function () { noise(0.55, 0.07, 4200); },
    patch: function () {
      tone(480, 0.07, { type: 'sine', to: 720, vol: 0.11 });
      tone(660, 0.14, { type: 'triangle', vol: 0.12, delay: 0.06 });
    },
    whimper: function () {
      tone(400, 0.18, { type: 'sine', to: 330, vol: 0.05 });
      tone(360, 0.22, { type: 'sine', to: 300, vol: 0.045, delay: 0.2 });
    },
    happyChord: function () {
      melody([523.25, 659.25, 783.99, 1046.5], 0.09, { type: 'triangle', vol: 0.11 });
    },
    injection: function () {
      // Добрый «укольчик»: короткий «пик» и искорка, без страха
      tone(880, 0.07, { type: 'triangle', vol: 0.09 });
      tone(1174.66, 0.1, { type: 'sine', vol: 0.08, delay: 0.07 });
      tone(1567.98, 0.14, { type: 'sine', vol: 0.06, delay: 0.15 });
    },
    bandage: function () {
      // Мягкое «вжж» бинта и весёлый аккорд
      noise(0.2, 0.05, 1700);
      tone(520, 0.14, { type: 'sine', vol: 0.07, to: 760 });
      tone(659.25, 0.1, { type: 'triangle', vol: 0.09, delay: 0.18 });
      tone(880, 0.14, { type: 'triangle', vol: 0.09, delay: 0.28 });
    },
    garbageBeep: function () {
      // Мягкое «бип-бип» — не резкое
      tone(520, 0.11, { type: 'triangle', vol: 0.07 });
      tone(520, 0.14, { type: 'triangle', vol: 0.07, delay: 0.17 });
    },
    claw: function () {
      // Добрый механический «клац»
      noise(0.05, 0.07, 3200);
      tone(880, 0.05, { type: 'triangle', vol: 0.07 });
      tone(560, 0.1, { type: 'triangle', vol: 0.1, to: 430, delay: 0.05 });
    },
    broom: function () {
      // «Вжух» волшебной метёлки
      noise(0.36, 0.07, 3200);
      tone(620, 0.3, { type: 'sine', vol: 0.05, to: 1500 });
      tone(1320, 0.1, { type: 'triangle', vol: 0.07, delay: 0.24 });
    },
    press: function () {
      // Довольное «ух-х-х» уплотнения мусора
      noise(0.42, 0.07, 520);
      tone(220, 0.5, { type: 'sine', vol: 0.12, to: 75 });
      tone(392, 0.16, { type: 'triangle', vol: 0.08, delay: 0.4 });
      tone(523.25, 0.16, { type: 'triangle', vol: 0.08, delay: 0.5 });
    },
    brr: function () {
      // Ёжик морщит носик: мягкое «брр-р»
      tone(165, 0.07, { type: 'triangle', vol: 0.07 });
      tone(135, 0.08, { type: 'triangle', vol: 0.06, delay: 0.07 });
      tone(165, 0.07, { type: 'triangle', vol: 0.07, delay: 0.15 });
      tone(125, 0.12, { type: 'triangle', vol: 0.05, delay: 0.22, to: 100 });
    },
    flyBuzz: function () {
      // Забавное жужжание мухи
      tone(180, 0.16, { type: 'sawtooth', vol: 0.022, to: 230 });
      tone(225, 0.14, { type: 'sawtooth', vol: 0.018, to: 175, delay: 0.17 });
    },
  };
  return api;
})();
