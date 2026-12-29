/* Синтезированные звуки и голос диктора — без внешних файлов, работает офлайн.
 * Музыка автоматически приглушается (ducking), пока говорит диктор.
 */
window.KITCHEN = window.KITCHEN || {};

KITCHEN.Audio = (function () {
  const K = KITCHEN;
  let ctx = null;
  let musicBus = null;
  let muted = false;
  let voiceEnabled = true;
  let musicMode = 'none'; // none | calm | happy
  let musicTimer = 0;
  let musicStep = 0;
  let speaking = false;
  let voiceToken = 0;
  let voiceSafety = null;
  let traceNodes = null;
  let ruVoice = null;

  function pickVoice() {
    if (ruVoice) return ruVoice;
    if (!('speechSynthesis' in window)) return null;
    const list = window.speechSynthesis.getVoices() || [];
    ruVoice = list.find(function (v) { return /^ru/i.test(v.lang || ''); }) || null;
    return ruVoice;
  }
  if ('speechSynthesis' in window) {
    window.speechSynthesis.onvoiceschanged = function () { ruVoice = null; pickVoice(); };
  }

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      musicBus = ctx.createGain();
      musicBus.gain.value = 0.55;
      musicBus.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function applyDuck() {
    if (!ctx || !musicBus) return;
    const target = muted ? 0 : (speaking ? K.MUSIC_DUCK : 0.55);
    musicBus.gain.setTargetAtTime(target, ctx.currentTime, 0.16);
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
    const vol = opts.vol == null ? 0.13 : opts.vol;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(vol, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(opts.bus === 'music' ? musicBus : c.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function noise(dur, vol, filterFreq, delay) {
    if (muted) return;
    const c = ensure();
    if (!c) return;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq || 1600;
    const gain = c.createGain();
    gain.gain.value = vol == null ? 0.09 : vol;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(c.destination);
    src.start(c.currentTime + (delay || 0));
  }

  function melody(notes, step, opts) {
    notes.forEach(function (n, i) {
      tone(n, step * 0.9, Object.assign({ delay: i * step, type: 'triangle', vol: 0.13 }, opts || {}));
    });
  }

  const api = {
    unlock: function () { ensure(); },
    setMuted: function (v) {
      muted = !!v;
      if (muted) { api.traceStop(); api.stopVoice(); }
      applyDuck();
    },
    isMuted: function () { return muted; },
    setVoiceEnabled: function (v) {
      voiceEnabled = !!v;
      if (!voiceEnabled) api.stopVoice();
    },
    isVoiceEnabled: function () { return voiceEnabled; },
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
        // Спокойная акустическая арпеджио-мелодия без резких ударных.
        const notes = [392.0, 523.25, 659.25, 523.25, 440.0, 587.33, 698.46, 587.33];
        tone(notes[musicStep % notes.length], 0.46, { type: 'sine', vol: 0.075, bus: 'music' });
        musicTimer = 0.56;
      } else if (musicMode === 'happy') {
        const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25];
        tone(notes[musicStep % notes.length], 0.3, { type: 'triangle', vol: 0.09, bus: 'music' });
        musicTimer = 0.36;
      }
      musicStep++;
    },
    vibrate: function (ms) {
      try { if (navigator.vibrate) navigator.vibrate(ms == null ? 12 : ms); } catch (e) {}
    },

    // --- Голос диктора ---
    speak: function (text) {
      if (!K.USE_VOICE || !voiceEnabled || muted || !text) return;
      if (!('speechSynthesis' in window)) return;
      const token = ++voiceToken;
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'ru-RU';
        u.rate = K.VOICE_RATE;
        u.pitch = K.VOICE_PITCH;
        u.volume = 1;
        const v = pickVoice();
        if (v) u.voice = v;
        speaking = true;
        applyDuck();
        let done = false;
        const finish = function () {
          if (done || token !== voiceToken) return;
          done = true;
          speaking = false;
          applyDuck();
          if (voiceSafety) { clearTimeout(voiceSafety); voiceSafety = null; }
        };
        u.onend = finish;
        u.onerror = finish;
        window.speechSynthesis.speak(u);
        // На случай, если браузер не пришлёт onend.
        voiceSafety = setTimeout(finish, Math.max(2600, text.length * 230 + 1600));
      } catch (e) {
        speaking = false;
        applyDuck();
      }
    },
    stopVoice: function () {
      voiceToken++;
      speaking = false;
      if (voiceSafety) { clearTimeout(voiceSafety); voiceSafety = null; }
      try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch (e) {}
      applyDuck();
    },

    // --- Звуковые эффекты ---
    touch: function () {
      // Мягкий «пуп» на каждое касание.
      tone(520, 0.08, { type: 'sine', to: 680, vol: 0.11 });
      api.vibrate(10);
    },
    shimmer: function () {
      // Искра за пальцем при обводке.
      tone(980 + Math.random() * 420, 0.07, { type: 'sine', vol: 0.035 });
    },
    traceStart: function () {
      if (muted) return;
      const c = ensure();
      if (!c) return;
      api.traceStop();
      const now = c.currentTime;
      const osc = c.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 520;
      const lfo = c.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 5.5;
      const lfoGain = c.createGain();
      lfoGain.gain.value = 42;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.03, now + 0.08);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(now); lfo.start(now);
      traceNodes = { osc: osc, lfo: lfo, g: g };
    },
    traceStop: function () {
      if (!traceNodes || !ctx) return;
      const n = traceNodes;
      traceNodes = null;
      try {
        const now = ctx.currentTime;
        n.g.gain.cancelScheduledValues(now);
        n.g.gain.setValueAtTime(Math.max(0.0001, n.g.gain.value), now);
        n.g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
        n.osc.stop(now + 0.14);
        n.lfo.stop(now + 0.14);
      } catch (e) {}
    },
    ding: function () {
      // Яркий перезвон «Дзынь!» при завершении цифры.
      melody([784, 1046.5, 1318.5], 0.085, { type: 'sine', vol: 0.14 });
      tone(1568, 0.5, { type: 'sine', vol: 0.07, delay: 0.17 });
      api.vibrate(22);
    },
    pop: function () {
      // «Чпок» при тапе по печенью или предмету.
      tone(620, 0.09, { type: 'sine', to: 900, vol: 0.13 });
      api.vibrate(10);
    },
    plop: function () {
      // Мягкий «пуп» при приземлении на тарелку.
      tone(380, 0.12, { type: 'sine', to: 560, vol: 0.14 });
      tone(880, 0.09, { type: 'triangle', vol: 0.07, delay: 0.08 });
      api.vibrate(14);
    },
    rollOff: function () {
      // Печенье скатывается со стола: мягкий перекат и «бульк».
      tone(520, 0.45, { type: 'sine', to: 190, vol: 0.075 });
      noise(0.35, 0.045, 900, 0.1);
    },
    gentle: function () {
      // Мягкая направляющая подсказка без звука ошибки.
      tone(560, 0.14, { type: 'sine', vol: 0.08 });
      tone(660, 0.18, { type: 'sine', vol: 0.07, delay: 0.13 });
    },
    chew: function () {
      // Довольное «ам-ням»: мягкие чмокающие звуки.
      noise(0.14, 0.075, 700, 0);
      tone(230, 0.13, { type: 'sine', to: 150, vol: 0.11, delay: 0.02 });
      noise(0.13, 0.07, 620, 0.32);
      tone(210, 0.14, { type: 'sine', to: 135, vol: 0.11, delay: 0.34 });
      tone(480, 0.2, { type: 'sine', to: 620, vol: 0.06, delay: 0.62 });
    },
    bubble: function () {
      tone(420, 0.28, { type: 'sine', to: 980, vol: 0.07 });
      tone(740, 0.12, { type: 'sine', vol: 0.05, delay: 0.24 });
    },
    happy: function () {
      melody([523.25, 659.25, 783.99, 1046.5, 1318.5], 0.11, { type: 'triangle', vol: 0.15 });
    },
    gateClick: function () {
      tone(760, 0.09, { type: 'triangle', vol: 0.11, to: 980 });
      api.vibrate(12);
    },
  };
  return api;
})();
