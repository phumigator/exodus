/* Монстрик-Считайка: Волшебная Кухня — интерактивный прототип v0.2.
 * Один экран 1280x720 масштабируется под любой планшет, как в «Помощниках города».
 * Каждый раунд: случайное число 1..9 → обводка цифры → перенос любых фруктов
 * из корзины на тарелку (счёт / добавление / вычитание) → награда Дракончика.
 * Без текста для ребёнка, без таймеров и проигрыша: всё через голос и анимацию.
 */
(function () {
  const K = KITCHEN;
  const P = K.PALETTE;
  const L = K.LAYOUT;
  const A = K.Audio;
  const W = K.WORDS;
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  let scale = 1, ox = 0, oy = 0;
  let uid = 1;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth, h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    scale = Math.min(w / K.VW, h / K.VH);
    ox = (w - K.VW * scale) / 2;
    oy = (h - K.VH * scale) / 2;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);

  function toVirtual(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    return { x: (clientX - r.left - ox) / scale, y: (clientY - r.top - oy) / scale };
  }

  const G = {
    state: 'INTRO', // INTRO | TRACE | COLLECT | FEED | REWARD
    round: null,
    lastDigit: 0,
    roundNumber: 0,
    stateTime: 0,
    totalTime: 0,
    trace: null,
    plateItems: [],
    basketItems: [],
    rolling: null,
    particles: [],
    confetti: [],
    bubbles: [],
    drag: null,
    plateDrag: null,
    platePos: { x: L.plate.x, y: L.plate.y },
    monster: { shake: 0, paw: 0, mood: 'idle', eatT: 0 },
    collectReady: false,
    hintCooldown: 0,
    gate: { open: false, step: 0, shake: 0 },
    parentPanel: false,
    activePoint: { x: L.plate.x, y: L.plate.y },
    timers: [],
  };

  const round = function () { return G.round; };

  function schedule(t, fn) { G.timers.push({ t: t, fn: fn }); }
  function updateTimers(dt) {
    const due = [];
    for (let i = G.timers.length - 1; i >= 0; i--) {
      G.timers[i].t -= dt;
      if (G.timers[i].t <= 0) { due.push(G.timers[i]); G.timers.splice(i, 1); }
    }
    due.forEach(function (q) { q.fn(); });
  }

  // ---------- Геометрия цифр (прощающая обводка) ----------

  function catmull(p0, p1, p2, p3, t) {
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
      + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  }

  function buildDigit(digit) {
    const cx = L.digit.cx, cy = L.digit.cy, s = L.digit.scale;
    const mapPt = function (p) { return { x: cx + (p[0] - 53) * s, y: cy + (p[1] - 82) * s, covered: false }; };
    const strokes = K.DIGIT_STROKES[digit].map(function (st) {
      const ext = [st[0]].concat(st).concat([st[st.length - 1]]);
      const out = [];
      for (let i = 1; i < ext.length - 2; i++) {
        const p0 = ext[i - 1], p1 = ext[i], p2 = ext[i + 1], p3 = ext[i + 2];
        const dist = Math.hypot((p2[0] - p1[0]) * s, (p2[1] - p1[1]) * s);
        const steps = Math.max(4, Math.ceil(dist / 8));
        for (let j = 0; j < steps; j++) {
          const t = j / steps;
          out.push(mapPt([
            catmull(p0[0], p1[0], p2[0], p3[0], t),
            catmull(p0[1], p1[1], p2[1], p3[1], t),
          ]));
        }
      }
      out.push(mapPt(st[st.length - 1]));
      return out;
    });
    // Плоский список точек ссылается на те же объекты, что и штрихи:
    // отметка покрытия сразу видна и при отрисовке штриха.
    const pts = [];
    strokes.forEach(function (st) {
      st.forEach(function (p) { pts.push(p); });
    });
    return { strokes: strokes, pts: pts, covered: 0, travel: 0, drawing: false, done: false, doneT: 0, trail: [] };
  }

  function markTrace(x0, y0, x1, y1) {
    const tr = G.trace;
    if (!tr || tr.done) return;
    const r = L.digit.hitRadius;
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.ceil(dist / 11));
    for (let s = 0; s <= steps; s++) {
      const px = x0 + (x1 - x0) * (s / steps);
      const py = y0 + (y1 - y0) * (s / steps);
      tr.trail.push({ x: px, y: py, life: 0.55 });
      if (tr.trail.length > 90) tr.trail.shift();
      for (let i = 0; i < tr.pts.length; i++) {
        const q = tr.pts[i];
        if (!q.covered && Math.hypot(q.x - px, q.y - py) <= r) {
          q.covered = true;
          tr.covered++;
          if (Math.random() < 0.22) addDust(px, py, 1, P.dust);
        }
      }
    }
    tr.travel += dist;
    if (Math.random() < 0.6) A.shimmer();
    if (tr.covered / tr.pts.length >= L.digit.minCoverage && tr.travel >= 60) completeTrace();
  }

  function completeTrace() {
    const tr = G.trace;
    if (!tr || tr.done) return;
    tr.done = true;
    tr.doneT = 0;
    tr.drawing = false;
    A.traceStop();
    A.ding();
    G.monster.mood = 'happy';
    const w = round().digitWord;
    A.speak(w.charAt(0).toUpperCase() + w.slice(1) + '!');
    addBurst(L.digit.cx, L.digit.cy, '#ffd43b');
    schedule(1.55, startCollect);
  }

  // ---------- Фрукты, корзина и тарелка ----------

  function fruitPhrase(n) {
    const form = n === 1 ? 'фрукт' : (n >= 2 && n <= 4 ? 'фрукта' : 'фруктов');
    return W.digits[n - 1] + ' ' + form;
  }

  function makeRound(forcedDigit) {
    let digit = forcedDigit || (1 + Math.floor(Math.random() * 9));
    if (!forcedDigit && digit === G.lastDigit) digit = (digit % 9) + 1;
    G.lastDigit = digit;

    // Все три варианта этапа 2 из GDD выбираются случайно.
    const modes = ['count', 'add', 'subtract'];
    let mode = modes[Math.floor(Math.random() * modes.length)];
    if (mode === 'add' && digit === 1) mode = 'count';      // нечего добавлять к 1
    if (mode === 'subtract' && digit === 9) mode = 'count'; // чтобы на тарелке было ≤ 9

    const r = {
      digit: digit, digitWord: W.digits[digit - 1], mode: mode,
      initial: 0, drop: 0, target: digit, feed: W.feed,
    };
    if (mode === 'add') {
      r.initial = 1 + Math.floor(Math.random() * (digit - 1));
      r.intro = 'На тарелке ' + fruitPhrase(r.initial) + '. Добавь ещё ' + fruitPhrase(digit - r.initial) + '!';
      r.hint = 'Положи фрукты на тарелку!';
      r.counts = W.counts.slice(r.initial, digit);
      r.done = 'Было ' + fruitPhrase(r.initial) + ', стало ' + fruitPhrase(digit) + '!';
    } else if (mode === 'subtract') {
      r.initial = digit + 1;
      r.drop = 1;
      r.intro = 'На тарелке ' + fruitPhrase(r.initial);
      r.dropLine = 'Ой, один фрукт упал!';
      r.afterDrop = 'Сколько осталось? Посчитай!';
      r.hint = 'Посчитай фрукты!';
      r.counts = W.subCounts.slice(0, digit);
      r.done = 'Осталось ' + fruitPhrase(digit) + '!';
    } else {
      r.intro = 'Положи на тарелку ' + fruitPhrase(digit) + '!';
      r.hint = 'Любые фрукты подойдут!';
      r.counts = W.counts.slice(0, digit);
      r.done = fruitPhrase(digit) + '! Молодец!';
    }
    return r;
  }

  function makeItem(type, x, y, r) {
    return {
      id: uid++, type: type, x: x, y: y, homeX: x, homeY: y,
      r: r, onPlate: false, counted: false,
      bounce: 0, scale: 1, rot: 0, lift: 0,
    };
  }

  function randomFruit() {
    const types = Object.keys(K.FOOD);
    return types[Math.floor(Math.random() * types.length)];
  }

  // До 9 фруктов на тарелке: два ряда по 5, чтобы их было легко пересчитать.
  function plateSlot(i, n) {
    const perRow = 5;
    const row = Math.floor(i / perRow);
    const inRow = i % perRow;
    const cnt = Math.min(perRow, n - row * perRow);
    return {
      x: L.plate.x + (inRow - (cnt - 1) / 2) * 68,
      y: L.plate.y - 42 + row * 60,
    };
  }

  function relayoutPlate() {
    const n = G.plateItems.length;
    G.plateItems.forEach(function (it, i) {
      const s = plateSlot(i, n);
      it.homeX = s.x; it.homeY = s.y;
    });
  }

  function buildBasket() {
    // В корзине всегда перемешаны разные фрукты — подходит любой из них.
    const types = Object.keys(K.FOOD);
    const list = types.slice();
    while (list.length < L.basket.slots.length) list.push(randomFruit());
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = list[i]; list[i] = list[j]; list[j] = tmp;
    }
    G.basketItems = list.slice(0, L.basket.slots.length).map(function (type, i) {
      const s = L.basket.slots[i];
      return makeItem(type, s.x, s.y, L.basket.itemRadius);
    });
  }

  function startRound(forcedDigit) {
    G.roundNumber++;
    G.round = makeRound(forcedDigit);
    G.stateTime = 0;
    G.timers = [];
    A.stopVoice();
    A.traceStop();
    A.setMusic('calm');
    G.trace = buildDigit(round().digit);
    G.plateItems = [];
    G.basketItems = [];
    G.rolling = null;
    G.drag = null;
    G.plateDrag = null;
    G.platePos = { x: L.plate.x, y: L.plate.y };
    G.particles = [];
    G.confetti = [];
    G.bubbles = [];
    G.collectReady = false;
    G.hintCooldown = 0;
    G.monster = { shake: 0, paw: 0, mood: 'idle', eatT: 0 };
    G.state = 'TRACE';
    A.speak('Обведи пальчиком цифру ' + round().digitWord);
  }

  function startCollect() {
    G.state = 'COLLECT';
    G.stateTime = 0;
    G.timers = [];
    G.collectReady = false;
    G.hintCooldown = 0;
    const r = round();
    const pr = L.basket.itemRadius * L.basket.plateScale;
    for (let i = 0; i < r.initial; i++) {
      const it = makeItem(randomFruit(), L.plate.x, L.plate.y - 140, pr);
      it.onPlate = true;
      G.plateItems.push(it);
    }
    relayoutPlate();
    G.plateItems.forEach(function (it) { it.x = it.homeX; it.y = it.homeY; });
    A.speak(r.intro);
    if (r.mode === 'subtract') {
      // Один фрукт скатывается со стола и исчезает за краем экрана.
      schedule(2.2, function () {
        const fallen = G.plateItems.pop();
        if (!fallen) return;
        relayoutPlate();
        G.rolling = {
          item: fallen, t: 0,
          x0: fallen.x, y0: fallen.y,
          vx: 430, vy: 210, rot: 0,
        };
        A.rollOff();
        A.speak(r.dropLine);
        schedule(2.4, function () {
          G.rolling = null;
          G.collectReady = true;
          A.speak(r.afterDrop);
        });
      });
    } else {
      buildBasket();
      G.collectReady = true;
    }
  }

  function startFeed() {
    G.state = 'FEED';
    G.stateTime = 0;
    G.timers = [];
    G.drag = null;
    G.plateDrag = null;
    G.platePos = { x: L.plate.x, y: L.plate.y };
    G.monster.mood = 'expect';
    A.speak(round().feed);
  }

  function deliverPlate() {
    if (G.state !== 'FEED' && G.state !== 'COLLECT') return;
    const r = round();
    const n = G.plateItems.length;
    if (n === r.target) {
      startReward();
    } else if (n < r.target) {
      G.monster.shake = 1.1;
      G.monster.paw = 1.1;
      A.gentle();
      A.speak('Ой, не хватает! Давай добавим ещё!');
      G.state = 'COLLECT';
      G.stateTime = 0;
      G.collectReady = true;
      G.plateDrag = null;
      G.platePos = { x: L.plate.x, y: L.plate.y };
    } else {
      G.monster.shake = 1.1;
      G.monster.paw = 1.1;
      A.gentle();
      A.speak('Ой, слишком много! Уберём лишнее!');
      // Лишние фрукты мягко отскакивают обратно в корзину.
      const extra = G.plateItems.splice(r.target);
      extra.forEach(function (it, i) {
        it.onPlate = false;
        it.counted = false;
        it.r = L.basket.itemRadius;
        const s = L.basket.slots[i % L.basket.slots.length];
        it.homeX = s.x; it.homeY = s.y;
        it.bounce = 0.6;
        G.basketItems.push(it);
      });
      relayoutPlate();
      G.plateDrag = null;
      G.platePos = { x: L.plate.x, y: L.plate.y };
      schedule(0.9, startFeed);
    }
  }

  function startReward() {
    G.state = 'REWARD';
    G.stateTime = 0;
    G.timers = [];
    G.plateDrag = null;
    G.monster.mood = 'eat';
    G.monster.eatT = 0;
    A.setMusic('happy');
    A.chew();
    A.speak('Ням-ням! Вкусно! Ура!');
    addBurst(L.monster.x, L.monster.y + 40, '#ffd43b');
    schedule(0.9, function () {
      G.bubbles.push({ x: L.monster.x, y: L.monster.y - 72, r: 8, t: 0, hue: 0 });
      A.bubble();
    });
    schedule(3.1, function () { startRound(); });
  }

  // ---------- Частицы ----------

  function addDust(x, y, count, color) {
    for (let i = 0; i < (count || 1); i++) {
      G.particles.push({
        x: x + (Math.random() - 0.5) * 16,
        y: y + (Math.random() - 0.5) * 16,
        vx: (Math.random() - 0.5) * 70,
        vy: -25 - Math.random() * 65,
        r: 3 + Math.random() * 5,
        life: 0.45 + Math.random() * 0.45,
        max: 0.9,
        color: color || P.dust,
      });
    }
  }

  function addBurst(x, y, color) {
    const cols = ['#ff6b6b', '#ffd43b', '#74c0fc', '#69db7c', '#f783ac'];
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 90 + Math.random() * 180;
      G.confetti.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 70,
        size: 5 + Math.random() * 7, rot: Math.random() * 6,
        life: 1.4 + Math.random() * 0.9,
        color: color || cols[i % cols.length],
      });
    }
  }

  // ---------- Ввод ----------

  function hitBox(p, b) {
    return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
  }
  function hitCircle(p, x, y, r) { return Math.hypot(p.x - x, p.y - y) <= r; }
  function hitEllipse(p, cx, cy, rx, ry) {
    const dx = (p.x - cx) / rx, dy = (p.y - cy) / ry;
    return dx * dx + dy * dy <= 1;
  }
  function digitButton(i) {
    const pb = K.PARENT.panel;
    return { x: pb.x + 40 + (i % 3) * 108, y: pb.y + 240 + Math.floor(i / 3) * 74, w: 96, h: 62 };
  }

  function onPointerDown(p) {
    A.unlock();
    A.touch();
    G.activePoint = p;

    if (hitBox(p, L.gear)) {
      if (G.parentPanel) { G.parentPanel = false; }
      else { G.gate.open = true; G.gate.step = 0; G.gate.shake = 0; }
      return;
    }
    if (G.gate.open) {
      for (let i = 0; i < K.PARENT.buttons.length; i++) {
        const b = K.PARENT.buttons[i];
        if (hitBox(p, b)) {
          if (b.digit === K.PARENT.sequence[G.gate.step]) {
            G.gate.step++;
            A.gateClick();
            if (G.gate.step >= K.PARENT.sequence.length) {
              G.gate.open = false;
              G.parentPanel = true;
              A.happy();
            }
          } else {
            G.gate.step = 0;
            G.gate.shake = 0.4;
            A.gentle();
          }
          return;
        }
      }
      return;
    }
    if (G.parentPanel) {
      const pb = K.PARENT.panel;
      if (hitBox(p, { x: pb.x + pb.w - 72, y: pb.y + 14, w: 56, h: 56 })) {
        G.parentPanel = false; A.gateClick(); return;
      }
      if (hitBox(p, { x: pb.x + 40, y: pb.y + 70, w: 320, h: 64 })) {
        A.setMuted(!A.isMuted()); A.gateClick(); return;
      }
      if (hitBox(p, { x: pb.x + 40, y: pb.y + 148, w: 320, h: 64 })) {
        A.setVoiceEnabled(!A.isVoiceEnabled()); A.gateClick(); return;
      }
      for (let i = 0; i < 9; i++) {
        if (hitBox(p, digitButton(i))) { G.parentPanel = false; startRound(i + 1); return; }
      }
      if (hitBox(p, { x: pb.x + 40, y: pb.y + 465, w: 320, h: 56 })) {
        G.parentPanel = false;
        G.state = 'INTRO';
        G.stateTime = 0;
        A.stopVoice();
        A.setMusic('none');
        return;
      }
      return;
    }

    if (G.state === 'INTRO') {
      startRound();
      return;
    }

    if (G.state === 'TRACE') {
      const tr = G.trace;
      if (!tr || tr.done) return;
      // Шуршание включается только когда палец действительно у цифры.
      let near = false;
      for (let i = 0; i < tr.pts.length; i++) {
        if (Math.hypot(tr.pts[i].x - p.x, tr.pts[i].y - p.y) <= L.digit.hitRadius + 50) { near = true; break; }
      }
      if (!near) return;
      tr.drawing = true;
      A.traceStart();
      markTrace(p.x, p.y, p.x, p.y);
      return;
    }

    if (G.state === 'COLLECT') {
      const r = round();
      // Вариант В: тап по оставшимся фруктам считает их.
      if (r.mode === 'subtract' && G.collectReady) {
        for (let i = G.plateItems.length - 1; i >= 0; i--) {
          const it = G.plateItems[i];
          if (!it.counted && hitCircle(p, it.x, it.y, L.basket.hitRadius)) {
            it.counted = true;
            it.bounce = 0.55;
            A.pop();
            addBurst(it.x, it.y, '#ffd43b');
            const idx = G.plateItems.filter(function (q) { return q.counted; }).length;
            A.speak(r.counts[Math.min(idx - 1, r.counts.length - 1)] || 'Молодец!');
            if (idx >= G.plateItems.length) {
              schedule(0.9, function () { A.speak(r.done); });
              schedule(2.8, startFeed);
            }
            return;
          }
        }
      }
      // Взять любой фрукт из корзины.
      if (G.collectReady) {
        for (let i = G.basketItems.length - 1; i >= 0; i--) {
          const it = G.basketItems[i];
          if (hitCircle(p, it.x, it.y, L.basket.hitRadius)) {
            G.basketItems.splice(i, 1);
            G.drag = { item: it, startX: p.x, startY: p.y, dx: p.x - it.x, dy: p.y - it.y, moved: false };
            it.lift = 1;
            return;
          }
        }
      }
      // Тарелку можно потянуть к Дракончику и до конца сбора — тогда он мягко
      // подскажет «не хватает», если фруктов пока мало.
      if (G.collectReady && hitEllipse(p, G.platePos.x, G.platePos.y, L.plate.rx + 45, L.plate.ry + 55)) {
        G.plateDrag = { dx: p.x - G.platePos.x, dy: p.y - G.platePos.y, moved: false, startX: p.x, startY: p.y };
        A.pop();
        addDust(p.x, p.y, 3, '#ffffff');
        return;
      }
      if (G.collectReady && hitCircle(p, L.monster.x, L.monster.y, 175)) {
        deliverPlate();
        return;
      }
      // Мягкий отклик при нажатии на уже лежащий фрукт.
      if (hitEllipse(p, L.plate.x, L.plate.y, L.plate.rx + 30, L.plate.ry + 35)) {
        A.pop();
        addDust(p.x, p.y, 3, '#ffffff');
      }
      return;
    }

    if (G.state === 'FEED') {
      if (hitEllipse(p, G.platePos.x, G.platePos.y, L.plate.rx + 45, L.plate.ry + 55)) {
        G.plateDrag = { dx: p.x - G.platePos.x, dy: p.y - G.platePos.y, moved: false, startX: p.x, startY: p.y };
        return;
      }
      if (hitCircle(p, L.monster.x, L.monster.y, 175)) {
        deliverPlate();
      }
    }
  }

  function onPointerMove(p) {
    G.activePoint = p;
    if (G.state === 'TRACE' && G.trace && G.trace.drawing && !G.trace.done) {
      markTrace(G.lastTrace.x, G.lastTrace.y, p.x, p.y);
      G.lastTrace = { x: p.x, y: p.y };
    }
    if (G.drag) {
      const it = G.drag.item;
      if (Math.hypot(p.x - G.drag.startX, p.y - G.drag.startY) > 16) G.drag.moved = true;
      it.x = p.x - G.drag.dx;
      it.y = p.y - G.drag.dy;
    }
    if (G.plateDrag) {
      if (Math.hypot(p.x - G.plateDrag.startX, p.y - G.plateDrag.startY) > 16) G.plateDrag.moved = true;
      G.platePos.x = p.x - G.plateDrag.dx;
      G.platePos.y = p.y - G.plateDrag.dy;
    }
  }

  function onPointerUp(p) {
    if (G.state === 'TRACE' && G.trace && G.trace.drawing) {
      G.trace.drawing = false;
      A.traceStop();
    }
    if (G.drag) {
      const d = G.drag, it = d.item;
      G.drag = null;
      it.lift = 0;
      const onPlate = hitEllipse(p, L.plate.x, L.plate.y, L.basket.plateDropRx, L.basket.plateDropRy);
      // Тап по фрукту без перетаскивания тоже мягко отправляет его на тарелку.
      const send = onPlate || !d.moved;
      const r = round();
      if (send && G.plateItems.length < r.target) {
        it.onPlate = true;
        it.counted = false;
        it.r = L.basket.itemRadius * L.basket.plateScale;
        G.plateItems.push(it);
        relayoutPlate();
        A.plop();
        addBurst(p.x, p.y, '#ffe066');
        const idx = G.plateItems.length;
        const ci = Math.min(idx - r.initial - 1, r.counts.length - 1);
        A.speak(r.counts[Math.max(0, ci)] || 'Молодец!');
        if (idx >= r.target) {
          schedule(0.95, function () { A.speak(r.done); });
          schedule(2.8, startFeed);
        }
      } else {
        // Промах или лишний фрукт — мягко возвращается в корзину.
        it.r = L.basket.itemRadius;
        G.basketItems.push(it);
        it.bounce = 0.45;
        A.gentle();
        if (!send && G.hintCooldown <= 0) {
          A.speak('Положи на тарелку!');
          G.hintCooldown = 2.6;
        }
      }
    }
    if (G.plateDrag) {
      const d = G.plateDrag;
      G.plateDrag = null;
      const nearMonster = hitCircle({ x: G.platePos.x, y: G.platePos.y }, L.monster.x, L.monster.y + 60, L.feedDropRadius);
      if (nearMonster || (!d.moved && G.state === 'FEED')) {
        deliverPlate();
      } else if (d.moved) {
        // Не донесли до Дракончика — тарелка пружинит обратно на стол.
        A.gentle();
      }
    }
  }

  canvas.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    const p = toVirtual(e.clientX, e.clientY);
    G.lastTrace = { x: p.x, y: p.y };
    onPointerDown(p);
  });
  canvas.addEventListener('pointermove', function (e) {
    e.preventDefault();
    onPointerMove(toVirtual(e.clientX, e.clientY));
  });
  canvas.addEventListener('pointerup', function (e) {
    e.preventDefault();
    onPointerUp(toVirtual(e.clientX, e.clientY));
  });
  canvas.addEventListener('pointercancel', function (e) {
    e.preventDefault();
    onPointerUp(toVirtual(e.clientX, e.clientY));
  });
  canvas.addEventListener('touchstart', function (e) { e.preventDefault(); }, { passive: false });
  window.addEventListener('keydown', function (e) {
    if (e.key === 'r' || e.key === 'R') startRound();
    if (e.key === 'Escape') { G.gate.open = !G.gate.open; G.parentPanel = false; }
  });

  // ---------- Обновление ----------

  function update(dt) {
    G.totalTime += dt;
    G.stateTime += dt;
    if (G.hintCooldown > 0) G.hintCooldown -= dt;
    if (G.monster.shake > 0) G.monster.shake -= dt;
    if (G.monster.paw > 0) G.monster.paw -= dt;
    if (G.gate.shake > 0) G.gate.shake -= dt;
    updateTimers(dt);

    if (G.state === 'TRACE' && G.trace && G.trace.done) G.trace.doneT += dt;
    if (G.state === 'REWARD') {
      G.monster.eatT += dt;
      if (G.monster.eatT > 1.2 && G.monster.mood === 'eat') G.monster.mood = 'happy';
      // Тарелка плавно поднимается ко рту Дракончика, угощения исчезают по одному.
      G.platePos.x += (L.monster.x - 125 - G.platePos.x) * Math.min(1, dt * 4);
      G.platePos.y += (L.monster.y + 110 - G.platePos.y) * Math.min(1, dt * 4);
      G.plateItems.forEach(function (it, i) {
        if (G.monster.eatT > 0.35 + i * 0.12) it.scale = Math.max(0, it.scale - dt * 5);
      });
    } else if (G.state !== 'FEED') {
      G.platePos.x += (L.plate.x - G.platePos.x) * Math.min(1, dt * 9);
      G.platePos.y += (L.plate.y - G.platePos.y) * Math.min(1, dt * 9);
    }

    // Плавное приземление фруктов на тарелку / возврат в корзину.
    const allItems = G.plateItems.concat(G.basketItems);
    allItems.forEach(function (it) {
      it.x += (it.homeX - it.x) * Math.min(1, dt * 11);
      it.y += (it.homeY - it.y) * Math.min(1, dt * 11);
      if (it.bounce > 0) it.bounce = Math.max(0, it.bounce - dt * 1.8);
    });

    if (G.rolling) {
      const q = G.rolling;
      q.t += dt;
      q.item.x = q.x0 + q.vx * q.t;
      q.item.y = q.y0 + q.vy * q.t + 320 * q.t * q.t;
      q.item.rot += dt * 7;
    }

    if (G.trace) {
      G.trace.trail.forEach(function (q) { q.life -= dt; });
      G.trace.trail = G.trace.trail.filter(function (q) { return q.life > 0; });
    }

    for (let i = G.particles.length - 1; i >= 0; i--) {
      const q = G.particles[i];
      q.x += q.vx * dt; q.y += q.vy * dt; q.life -= dt;
      if (q.life <= 0) G.particles.splice(i, 1);
    }
    for (let i = G.confetti.length - 1; i >= 0; i--) {
      const q = G.confetti[i];
      q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 280 * dt; q.rot += 4 * dt; q.life -= dt;
      if (q.life <= 0 || q.y > K.VH + 40) G.confetti.splice(i, 1);
    }
    for (let i = G.bubbles.length - 1; i >= 0; i--) {
      const b = G.bubbles[i];
      b.t += dt; b.y -= 70 * dt; b.r += 26 * dt; b.hue += 120 * dt;
      if (b.t > 2.1) { addBurst(b.x, b.y, '#ffd43b'); G.bubbles.splice(i, 1); }
    }
    A.update(dt);
  }

  // ---------- Отрисовка ----------

  function rr(x, y, w, h, r, fill, stroke, lw) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 3; ctx.stroke(); }
  }
  function circle(x, y, r, fill, stroke, lw) {
    if (r <= 0) return;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 3; ctx.stroke(); }
  }
  function ellipse(x, y, rx, ry, fill, stroke, lw) {
    if (rx <= 0 || ry <= 0) return;
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 3; ctx.stroke(); }
  }
  function lin(x0, y0, x1, y1, stops) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    stops.forEach(function (s) { g.addColorStop(s[0], s[1]); });
    return g;
  }
  function rad(x0, y0, r0, x1, y1, r1, stops) {
    const g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
    stops.forEach(function (s) { g.addColorStop(s[0], s[1]); });
    return g;
  }
  function star(x, y, r, fill, stroke) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const rr2 = i % 2 === 0 ? r : r * 0.46;
      const px = x + Math.cos(a) * rr2, py = y + Math.sin(a) * rr2;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
  }
  function label(text, x, y, size, color) {
    ctx.font = 'bold ' + size + 'px "Comic Sans MS", "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color || P.outline;
    ctx.fillText(text, x, y);
  }

  function drawBackground() {
    ctx.fillStyle = lin(0, 0, 0, 560, [[0, P.wallTop], [1, P.wallBottom]]);
    ctx.fillRect(0, 0, K.VW, K.VH);
    // Мягкие полосы на стене (низкий контраст, не отвлекают).
    for (let i = 0; i < 5; i++) {
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(0, 60 + i * 100, K.VW, 34);
    }
    // Окно слева.
    rr(70, 70, 240, 175, 26, '#fffaf0', '#e8c39e', 6);
    rr(84, 84, 212, 147, 18, lin(0, 84, 0, 231, [[0, '#a5dcf8'], [1, '#e3f6ff']]));
    circle(248, 126, 26, '#ffe066');
    ellipse(140, 128, 34, 16, 'rgba(255,255,255,0.85)');
    ellipse(165, 122, 24, 13, 'rgba(255,255,255,0.85)');
    ctx.strokeStyle = '#e8c39e'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(190, 84); ctx.lineTo(190, 231); ctx.moveTo(84, 158); ctx.lineTo(296, 158); ctx.stroke();

    // Полочка с баночками прямо под окном (декор, без текста).
    rr(70, 318, 240, 18, 8, P.shelf, P.shelfDark, 3);
    [115, 172, 229, 286].forEach(function (x, i) {
      const cols = ['#ffd8a8', '#b2f2bb', '#ffc9c9', '#d0bfff'];
      const h = 54 - (i % 2) * 10;
      rr(x - 20, 318 - h, 40, h, 10, cols[i], '#e8c39e', 3);
      rr(x - 23, 318 - h - 6, 46, 12, 5, P.shelfDark);
    });

    // Гирлянда из пастельных флажков.
    ctx.strokeStyle = 'rgba(200,160,120,0.5)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, 36); ctx.quadraticCurveTo(640, 92, 1280, 36); ctx.stroke();
    const flagCols = ['#ffd6a5', '#b2f2bb', '#ffc9c9', '#d0bfff', '#a5d8ff'];
    for (let i = 0; i < 12; i++) {
      const x = 70 + i * 105;
      const y = 36 + 28 * Math.sin((x / 1280) * Math.PI);
      ctx.fillStyle = flagCols[i % flagCols.length];
      ctx.beginPath();
      ctx.moveTo(x - 20, y); ctx.quadraticCurveTo(x, y + 34, x + 20, y);
      ctx.closePath(); ctx.fill();
    }

    // Мягкое свечение в центре сцены.
    ctx.fillStyle = rad(L.digit.cx, L.digit.cy, 10, L.digit.cx, L.digit.cy, 280,
      [[0, 'rgba(255,255,255,0.55)'], [1, 'rgba(255,255,255,0)']]);
    ctx.fillRect(360, 0, 660, 520);

    // Стол.
    rr(-10, 520, K.VW + 20, 210, 0, lin(0, 520, 0, 720, [[0, P.table], [1, P.tableFront]]));
    rr(-10, 520, K.VW + 20, 16, 0, 'rgba(255,255,255,0.35)');
    ctx.strokeStyle = P.tableEdge; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(0, 535); ctx.lineTo(K.VW, 535); ctx.stroke();

    // Корзина для фруктов слева на столе.
    const B = L.basket;
    ctx.lineCap = 'round';
    ctx.strokeStyle = P.basketDark; ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(B.cx - B.rx + 40, B.rimY - 4);
    ctx.quadraticCurveTo(B.cx, B.rimY - 210, B.cx + B.rx - 40, B.rimY - 4);
    ctx.stroke();
    ctx.fillStyle = P.basket; ctx.strokeStyle = P.basketDark; ctx.lineWidth = 5; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(B.cx - B.rx, B.rimY);
    ctx.lineTo(B.cx - B.rx + 28, B.rimY + B.height);
    ctx.quadraticCurveTo(B.cx, B.rimY + B.height + 26, B.cx + B.rx - 28, B.rimY + B.height);
    ctx.lineTo(B.cx + B.rx, B.rimY);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    // Плетёные полосы.
    ctx.strokeStyle = 'rgba(140, 91, 50, 0.35)'; ctx.lineWidth = 4;
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.moveTo(B.cx - B.rx + 10 + k * 5, B.rimY + 30 + k * 28);
      ctx.quadraticCurveTo(B.cx, B.rimY + 44 + k * 28, B.cx + B.rx - 10 - k * 5, B.rimY + 30 + k * 28);
      ctx.stroke();
    }
    ellipse(B.cx, B.rimY, B.rx, B.ry, P.basketInside, P.basketDark, 5);
  }

  function drawDragon() {
    const m = G.monster;
    const x = L.monster.x + (m.shake > 0 ? Math.sin(m.shake * 32) * 11 : 0);
    const y = L.monster.y;
    const t = G.totalTime;
    const breath = Math.sin(t * 2.5) * 0.018;
    const eatPulse = m.mood === 'eat' ? Math.sin(t * 13) * 0.035 : 0;
    const dance = m.mood === 'happy' ? Math.sin(t * 6) * 0.03 : 0;
    const sx = 1 + breath + eatPulse + dance;
    const sy = 1 - breath - eatPulse - dance;
    const happy = m.mood === 'happy' || m.mood === 'eat';

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sx, sy);

    // Мягкая тень под лапками.
    ellipse(0, 182, 132, 22, 'rgba(120, 78, 48, 0.16)');

    // Хвост: изгибается из-за спины справа и покачивается.
    const tailSway = Math.sin(t * 3) * 12;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    [[40, P.outline], [28, P.dragonDark], [18, P.dragon]].forEach(function (q) {
      ctx.strokeStyle = q[1]; ctx.lineWidth = q[0];
      ctx.beginPath();
      ctx.moveTo(48, 138);
      ctx.quadraticCurveTo(128, 160, 160 + tailSway, 102);
      ctx.stroke();
    });
    // Кончик хвоста с маленьким плавником.
    ctx.save();
    ctx.translate(164 + tailSway, 94);
    ctx.rotate(0.85 + tailSway * 0.012);
    ctx.fillStyle = P.dragonWing; ctx.strokeStyle = P.outline; ctx.lineWidth = 4; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-4, 2);
    ctx.quadraticCurveTo(14, -12, 32, -24);
    ctx.quadraticCurveTo(24, -6, 28, 10);
    ctx.quadraticCurveTo(12, 4, 0, 14);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();

    // Большие крылья за спиной: перепонки с «пальцами», мягко машут.
    const flap = Math.sin(t * (m.mood === 'happy' ? 8 : 2.6)) * 14;
    [-1, 1].forEach(function (side) {
      ctx.save();
      ctx.translate(side * 30, -34);
      ctx.scale(side, 1);
      ctx.rotate((m.mood === 'happy' ? -0.10 : 0) + flap * 0.006);
      const tipX = 160, tipY = -190 - flap;
      const outerX = tipX - 6, outerY = -82 - flap * 0.5;
      const notchX = tipX - 50, notchY = -42 - flap * 0.3;
      ctx.fillStyle = lin(30, -40, 160, -170, [[0, P.dragonWing], [1, P.dragonWingDark]]);
      ctx.strokeStyle = P.outline; ctx.lineWidth = 5; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 10);
      ctx.quadraticCurveTo(60, -92, tipX, tipY);
      ctx.quadraticCurveTo(tipX - 18, tipY + 60, outerX, outerY);
      ctx.quadraticCurveTo(tipX - 40, outerY - 18, notchX, notchY);
      ctx.quadraticCurveTo(96, -58, 80, -12);
      ctx.quadraticCurveTo(52, -30, 0, 10);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      // Перепончатые «спицы».
      ctx.strokeStyle = P.dragonWingDark; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(6, 2); ctx.quadraticCurveTo(66, -92, tipX - 6, tipY + 10);
      ctx.moveTo(8, 0); ctx.quadraticCurveTo(74, -64, outerX - 4, outerY + 2);
      ctx.moveTo(8, 0); ctx.quadraticCurveTo(66, -38, notchX + 2, notchY + 2);
      ctx.moveTo(8, 0); ctx.lineTo(80, -12);
      ctx.stroke();
      // Коготь на сгибе крыла.
      circle(tipX - 4, tipY + 8, 8, P.dragonHorn, P.outline, 3);
      // Светлое пятнышко на перепонке.
      ellipse(98, -98, 18, 30, 'rgba(255,255,255,0.13)');
      ctx.restore();
    });

    // Задние лапки-«подушечки» по бокам и пятнышки на них.
    [-1, 1].forEach(function (side) {
      const step = m.mood === 'happy' ? Math.sin(t * 8 + side) * 6 : 0;
      ellipse(side * 78, 132 + step, 46, 44, P.dragon, P.outline, 5);
      ellipse(side * 84, 124 + step, 24, 26, P.dragonDark);
      circle(side * 90, 114 + step, 8, P.dragonSpot);
      circle(side * 70, 142 + step, 6, P.dragonSpot);
    });

    // Туловище грушевидной формы.
    ellipse(0, 98, 92, 86, P.dragon, P.outline, 6);
    ellipse(-58, 72, 22, 40, 'rgba(255,255,255,0.16)');

    // Кремовый животик с поперечными складочками.
    ctx.save();
    ctx.beginPath(); ctx.ellipse(0, 104, 58, 72, 0, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = P.dragonBelly; ctx.fillRect(-70, 24, 140, 170);
    ctx.strokeStyle = P.dragonBellyLine; ctx.lineWidth = 5; ctx.lineCap = 'round';
    for (let by = 44; by <= 160; by += 27) {
      ctx.beginPath(); ctx.moveTo(-66, by + 8); ctx.quadraticCurveTo(0, by - 10, 66, by + 8); ctx.stroke();
    }
    ctx.restore();
    ellipse(0, 104, 58, 72, null, P.dragonBellyLine, 4);

    // Пятнышки-чешуйки на боках.
    circle(-68, 96, 12, P.dragonSpot);
    circle(72, 88, 10, P.dragonSpot);
    circle(-56, 150, 7, P.dragonSpot);
    circle(62, 152, 8, P.dragonSpot);

    // Шипы на загривке (за шеей).
    [[46, 14, 0.9], [54, 42, 1.05]].forEach(function (sp) {
      ctx.save();
      ctx.translate(sp[0], sp[1]); ctx.rotate(sp[2]);
      ctx.fillStyle = P.dragonWing; ctx.strokeStyle = P.outline; ctx.lineWidth = 4; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-10, 8); ctx.quadraticCurveTo(0, -14, 0, -26); ctx.quadraticCurveTo(8, -8, 10, 8); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
    });

    // Длинная шея с кремовой полоской-животиком.
    function neckPath() {
      ctx.beginPath();
      ctx.moveTo(-48, -76);
      ctx.quadraticCurveTo(-42, 10, -64, 66);
      ctx.lineTo(64, 66);
      ctx.quadraticCurveTo(42, 10, 48, -76);
      ctx.closePath();
    }
    neckPath(); ctx.fillStyle = P.dragon; ctx.fill();
    ctx.save(); neckPath(); ctx.clip();
    ellipse(0, 10, 30, 74, P.dragonBelly);
    ctx.strokeStyle = P.dragonBellyLine; ctx.lineWidth = 5; ctx.lineCap = 'round';
    [-24, 2, 28].forEach(function (by) {
      ctx.beginPath(); ctx.moveTo(-40, by + 8); ctx.quadraticCurveTo(0, by - 8, 40, by + 8); ctx.stroke();
    });
    ctx.restore();
    neckPath(); ctx.strokeStyle = P.outline; ctx.lineWidth = 6; ctx.lineJoin = 'round'; ctx.stroke();

    // Ушки-плавники за щёчками.
    [-1, 1].forEach(function (side) {
      ctx.save();
      ctx.translate(side * 98, -134); ctx.scale(side, 1);
      ctx.fillStyle = P.dragonWing; ctx.strokeStyle = P.outline; ctx.lineWidth = 4; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-6, 18);
      ctx.quadraticCurveTo(26, 8, 40, -16);
      ctx.quadraticCurveTo(22, -8, 18, -28);
      ctx.quadraticCurveTo(8, -14, -2, -28);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    });

    // Огромная голова и светлая мордочка.
    ellipse(0, -140, 108, 100, P.dragon, P.outline, 6);
    ellipse(-34, -208, 44, 20, 'rgba(255,255,255,0.18)');
    ellipse(0, -96, 72, 46, 'rgba(214, 240, 170, 0.72)');
    // Чешуйки на щёчках.
    circle(-86, -92, 12, P.dragonSpot);
    circle(86, -92, 11, P.dragonSpot);
    circle(-72, -68, 6, P.dragonSpot);
    circle(74, -64, 5, P.dragonSpot);

    // Большие глаза с зелёной радужкой, следят за пальчиком ребёнка.
    const lookX = Math.max(-11, Math.min(11, (G.activePoint.x - x) / 42));
    const lookY = Math.max(-9, Math.min(9, (G.activePoint.y - y) / 42));
    [-1, 1].forEach(function (side) {
      const ex = side * 44, ey = -158;
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(side * 0.10);
      ellipse(0, 0, 36, 40, '#ffffff', P.outline, 5);
      if (happy) {
        // Довольные зажмуренные глазки.
        ctx.strokeStyle = P.outline; ctx.lineWidth = 7; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(0, 10, 20, Math.PI * 1.12, Math.PI * 1.88); ctx.stroke();
      } else {
        // Радужка, зрачок и блики.
        const ix = lookX * 0.8, iy = 6 + lookY * 0.8;
        ctx.save();
        ctx.beginPath(); ctx.ellipse(0, 0, 33, 37, 0, 0, Math.PI * 2); ctx.clip();
        circle(ix, iy, m.mood === 'expect' ? 21 : 19, P.dragonIris, P.outline, 3);
        circle(ix, iy, 11, P.outline);
        circle(ix - 7, iy - 8, 6, '#ffffff');
        circle(ix + 7, iy + 7, 3, 'rgba(255,255,255,0.7)');
        ctx.restore();
        ellipse(0, 0, 36, 40, null, P.outline, 5);
      }
      ctx.restore();
      // Бровки.
      ctx.strokeStyle = P.dragonWingDark; ctx.lineWidth = 6; ctx.lineCap = 'round';
      const lift = m.mood === 'expect' ? -8 : 0;
      ctx.beginPath();
      ctx.moveTo(ex - 26, ey - 42 + lift);
      ctx.quadraticCurveTo(ex, ey - 56 + lift, ex + 26, ey - 46 + lift);
      ctx.stroke();
    });

    // Ноздри.
    ellipse(-14, -94, 5, 4, P.outline);
    ellipse(14, -94, 5, 4, P.outline);

    // Румянец.
    const cheekR = m.mood === 'eat' ? 26 : 18;
    ellipse(-82, -62, cheekR, cheekR * 0.65, 'rgba(255, 157, 176, 0.45)');
    ellipse(82, -62, cheekR, cheekR * 0.65, 'rgba(255, 157, 176, 0.45)');

    // Рот: улыбка с маленьким клычком, открывается, когда Дракончик кушает.
    if (m.mood === 'eat') {
      ellipse(0, -72, 36, 30, P.dragonMouth, P.outline, 5);
      ellipse(0, -58, 22, 12, P.dragonTongue);
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = P.outline; ctx.lineWidth = 3; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(-16, -94); ctx.lineTo(-8, -80); ctx.lineTo(0, -94); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else if (m.mood === 'expect') {
      ellipse(0, -72, 15, 19 + Math.sin(t * 5) * 3, P.dragonMouth, P.outline, 5);
    } else if (m.paw > 0) {
      ellipse(0, -68, 14, 9, P.dragonMouth, P.outline, 4);
    } else {
      ctx.strokeStyle = P.outline; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-36, -86); ctx.quadraticCurveTo(0, -42, 36, -86); ctx.stroke();
      // Маленький клычок.
      ctx.fillStyle = '#ffffff'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(10, -68); ctx.lineTo(15, -55); ctx.lineTo(20, -68); ctx.closePath(); ctx.fill(); ctx.stroke();
    }

    // Рожки на макушке.
    [-1, 1].forEach(function (side) {
      const sway = Math.sin(t * 3 + side) * 2;
      ctx.save();
      ctx.translate(side * 46, -226);
      ctx.rotate(side * 0.42 + sway * 0.01);
      ctx.fillStyle = P.dragonHorn; ctx.strokeStyle = P.outline; ctx.lineWidth = 4; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-15, 14);
      ctx.quadraticCurveTo(-7, -16, 4, -36);
      ctx.quadraticCurveTo(12, -10, 15, 12);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    });

    // Гребешок из трёх мягких шипов между рожками.
    [[-17, 14, -0.35], [0, 19, 0], [17, 14, 0.35]].forEach(function (sp) {
      ctx.save();
      ctx.translate(sp[0], -232); ctx.rotate(sp[2]);
      ctx.fillStyle = P.dragonWing; ctx.strokeStyle = P.outline; ctx.lineWidth = 4; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(-10, 8);
      ctx.quadraticCurveTo(-4, -sp[1] - 6, 0, -sp[1] - 14);
      ctx.quadraticCurveTo(6, -sp[1] - 2, 10, 8);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    });

    // Передние лапки с пальчиками (стоят на столе).
    [-1, 1].forEach(function (side) {
      const step = m.mood === 'happy' ? Math.sin(t * 8 + side * 1.4) * 7 : 0;
      ellipse(side * 60, 166 + step, 44, 24, P.dragon, P.outline, 5);
      [-22, 0, 22].forEach(function (tx) {
        ellipse(side * 60 + tx, 176 + step, 8, 7, P.dragonLight, P.outline, 2);
      });
    });

    // Ручки: при награде правая машет, при мягкой коррекции левая закрывает рот.
    [-1, 1].forEach(function (side) {
      if (side < 0 && m.paw > 0) {
        ctx.strokeStyle = P.outline; ctx.lineWidth = 30; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-82, 48); ctx.quadraticCurveTo(-98, -14, -10, -66); ctx.stroke();
        ctx.strokeStyle = P.dragonDark; ctx.lineWidth = 20;
        ctx.beginPath(); ctx.moveTo(-82, 48); ctx.quadraticCurveTo(-98, -14, -10, -66); ctx.stroke();
        circle(-8, -68, 20, P.dragon, P.outline, 4);
        [-8, 0, 8].forEach(function (fx) { circle(-8 + fx, -82, 5, P.dragonLight, P.outline, 2); });
        return;
      }
      const raised = side > 0 && m.mood === 'happy';
      const shX = side * 70, shY = 40;
      const ctrlX = side * 112, ctrlY = raised ? 32 : 86;
      const hx = raised ? 128 + Math.sin(t * 10) * 14 : side * 56;
      const hy = raised ? 16 + Math.cos(t * 10) * 8 : 128 + (m.mood === 'happy' ? Math.sin(t * 8 + side) * 14 : 0);
      ctx.strokeStyle = P.outline; ctx.lineWidth = 28; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(shX, shY); ctx.quadraticCurveTo(ctrlX, ctrlY, hx, hy); ctx.stroke();
      ctx.strokeStyle = P.dragon; ctx.lineWidth = 18;
      ctx.beginPath(); ctx.moveTo(shX, shY); ctx.quadraticCurveTo(ctrlX, ctrlY, hx, hy); ctx.stroke();
      circle(hx, hy, 18, P.dragon, P.outline, 4);
      [-9, 0, 9].forEach(function (fx) {
        circle(hx + fx * (raised ? 0.35 : 1), hy + (raised ? -12 : 12), 5, P.dragonLight, P.outline, 2);
      });
    });
    ctx.restore();

    // Радужный пузырь изо рта во время награды.
    G.bubbles.forEach(function (b) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - b.t / 2.1) * 0.9;
      circle(b.x, b.y, b.r, 'rgba(255,255,255,0.28)', 'rgba(255,255,255,0.85)', 3);
      for (let i = 0; i < 3; i++) {
        const rr2 = b.r - 6 - i * 7;
        if (rr2 <= 1) continue;
        ctx.strokeStyle = 'hsla(' + ((b.hue + i * 100) % 360) + ', 90%, 68%, 0.8)';
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(b.x, b.y, rr2, -2.6, -0.5); ctx.stroke();
      }
      ctx.restore();
    });
  }

  function drawDigitStroke(points, from, to, color, width) {
    if (to <= from + 1) return;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(points[from].x, points[from].y);
    for (let i = from + 1; i <= to; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.stroke();
    ctx.restore();
  }

  function drawTrace() {
    const tr = G.trace;
    if (!tr) return;
    const t = G.totalTime;
    if (tr.done) {
      // Цифра становится твёрдой, цветной и с пружинкой падает на тарелку.
      const p = Math.min(1, tr.doneT / 1.35);
      const ease = 1 - Math.pow(1 - p, 3);
      const bounce = 1 + Math.sin(Math.min(1, tr.doneT / 0.6) * Math.PI * 2.5) * 0.16 * (1 - p);
      const cy = L.digit.cy + (L.plate.y - 55 - L.digit.cy) * ease;
      ctx.save();
      ctx.translate(L.digit.cx, cy);
      ctx.scale(bounce * (1 - p * 0.18), bounce * (1 - p * 0.18));
      ctx.globalAlpha = Math.max(0, 1 - Math.max(0, p - 0.75) / 0.25);
      ctx.translate(-L.digit.cx, -L.digit.cy);
      tr.strokes.forEach(function (st) {
        drawDigitStroke(st, 0, st.length - 1, P.digitEdge, 34);
        drawDigitStroke(st, 0, st.length - 1, P.digitSolid, 26);
      });
      ctx.restore();
      return;
    }

    // Мерцающий полупрозрачный контур + ярко заполняемые участки.
    tr.strokes.forEach(function (st) {
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.globalAlpha = 0.55 + Math.sin(t * 4) * 0.12;
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 36;
      ctx.setLineDash([22, 16]); ctx.lineDashOffset = -t * 32;
      ctx.beginPath(); ctx.moveTo(st[0].x, st[0].y);
      for (let i = 1; i < st.length; i++) ctx.lineTo(st[i].x, st[i].y);
      ctx.stroke();
      ctx.globalAlpha = 0.65;
      ctx.strokeStyle = P.digitGlow; ctx.lineWidth = 22;
      ctx.stroke();
      ctx.restore();
      // Заполненная часть контура.
      for (let i = 1; i < st.length; i++) {
        if (st[i].covered || st[i - 1].covered) {
          ctx.strokeStyle = P.digitSolid; ctx.lineWidth = 26; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(st[i - 1].x, st[i - 1].y); ctx.lineTo(st[i].x, st[i].y); ctx.stroke();
        }
      }
    });

    // Светящаяся пыльца за пальцем.
    tr.trail.forEach(function (q) {
      ctx.globalAlpha = Math.max(0, q.life / 0.55) * 0.8;
      circle(q.x, q.y, 4 + q.life * 7, P.dust);
    });
    ctx.globalAlpha = 1;

    // Пульсирующая подсказка: откуда начать и куда вести пальчик.
    let next = null;
    for (let i = 0; i < tr.pts.length; i++) {
      if (!tr.pts[i].covered) { next = tr.pts[i]; break; }
    }
    if (next) {
      const pulse = 1 + Math.sin(t * 5) * 0.16;
      ctx.save();
      ctx.globalAlpha = 0.55 + Math.sin(t * 5) * 0.25;
      circle(next.x, next.y, 26 * pulse, 'rgba(255,224,102,0.5)', P.hint, 4);
      ctx.restore();
      star(next.x, next.y, 13 * pulse, '#ffe066', '#e8590c');
      // Небольшая искорка чуть дальше по контуру показывает направление.
      const idx = tr.pts.indexOf(next);
      const ahead = tr.pts[Math.min(tr.pts.length - 1, idx + 8)];
      if (ahead && ahead !== next) {
        const f = (t * 0.7) % 1;
        const sx = next.x + (ahead.x - next.x) * f;
        const sy = next.y + (ahead.y - next.y) * f;
        star(sx, sy, 8, '#ffffff');
      }
    }
  }

  function drawFood(type, x, y, r, rot, sc) {
    const f = K.FOOD[type] || K.FOOD.apple;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot || 0);
    ctx.scale(sc == null ? 1 : sc, sc == null ? 1 : sc);
    ctx.lineWidth = 4; ctx.strokeStyle = P.outline; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (type === 'apple') {
      circle(-r * 0.24, 0, r * 0.76, f.main, P.outline, 4);
      circle(r * 0.24, 0, r * 0.76, f.main, P.outline, 4);
      ellipse(0, r * 0.14, r * 0.88, r * 0.8, f.main);
      ctx.strokeStyle = P.outline;
      ctx.beginPath(); ctx.moveTo(0, -r * 0.62); ctx.quadraticCurveTo(r * 0.06, -r * 0.95, r * 0.16, -r * 1.05); ctx.stroke();
      ellipse(r * 0.44, -r * 0.86, r * 0.32, r * 0.16, f.leaf, P.outline, 3);
      ellipse(-r * 0.35, -r * 0.28, r * 0.18, r * 0.3, 'rgba(255,255,255,0.45)');
    } else if (type === 'strawberry') {
      ctx.beginPath();
      ctx.moveTo(-r * 0.72, -r * 0.42);
      ctx.quadraticCurveTo(-r * 0.85, r * 0.3, 0, r * 1.0);
      ctx.quadraticCurveTo(r * 0.85, r * 0.3, r * 0.72, -r * 0.42);
      ctx.quadraticCurveTo(0, -r * 0.72, -r * 0.72, -r * 0.42);
      ctx.closePath();
      ctx.fillStyle = f.main; ctx.fill(); ctx.stroke();
      [[-0.35, -0.05], [0.32, 0.0], [0, 0.32], [-0.18, 0.55], [0.22, 0.52]].forEach(function (s) {
        ellipse(s[0] * r, s[1] * r, r * 0.05, r * 0.09, '#ffe066');
      });
      [-1, 0, 1].forEach(function (i) {
        ellipse(i * r * 0.32, -r * 0.58, r * 0.26, r * 0.17, f.leaf, P.outline, 3);
      });
    } else if (type === 'banana') {
      ctx.beginPath();
      ctx.moveTo(-r * 0.75, -r * 0.55);
      ctx.quadraticCurveTo(-r * 0.15, r * 1.05, r * 0.85, r * 0.35);
      ctx.quadraticCurveTo(r * 0.1, r * 0.72, -r * 0.48, -r * 0.7);
      ctx.closePath();
      ctx.fillStyle = f.main; ctx.fill(); ctx.stroke();
      ctx.strokeStyle = f.dark; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-r * 0.4, -r * 0.35);
      ctx.quadraticCurveTo(0, r * 0.42, r * 0.62, r * 0.35); ctx.stroke();
      circle(-r * 0.72, -r * 0.62, r * 0.1, f.dark);
      circle(r * 0.84, r * 0.34, r * 0.09, f.dark);
    } else if (type === 'pear') {
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.8);
      ctx.quadraticCurveTo(r * 0.42, -r * 0.78, r * 0.4, -r * 0.28);
      ctx.quadraticCurveTo(r * 0.95, r * 0.2, r * 0.55, r * 0.78);
      ctx.quadraticCurveTo(0, r * 1.12, -r * 0.55, r * 0.78);
      ctx.quadraticCurveTo(-r * 0.95, r * 0.2, -r * 0.4, -r * 0.28);
      ctx.quadraticCurveTo(-r * 0.42, -r * 0.78, 0, -r * 0.8);
      ctx.closePath();
      ctx.fillStyle = f.main; ctx.fill(); ctx.stroke();
      ellipse(-r * 0.36, r * 0.35, r * 0.14, r * 0.28, 'rgba(255,255,255,0.45)');
      ctx.strokeStyle = P.outline; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(0, -r * 0.78); ctx.quadraticCurveTo(r * 0.05, -r * 0.98, r * 0.18, -r * 1.05); ctx.stroke();
      ellipse(r * 0.46, -r * 0.88, r * 0.3, r * 0.15, f.leaf, P.outline, 3);
    } else if (type === 'orange') {
      circle(0, 0, r * 0.88, f.main, P.outline, 4);
      circle(-r * 0.28, -r * 0.28, r * 0.18, 'rgba(255,255,255,0.35)');
      circle(0, -r * 0.88, r * 0.12, f.dark);
      ellipse(r * 0.36, -r * 0.92, r * 0.32, r * 0.16, f.leaf, P.outline, 3);
    }
    ctx.restore();
  }

  function drawItem(it) {
    const r = it.r;
    const pulse = it.bounce > 0 ? Math.sin(it.bounce * Math.PI * 2.2) * 0.16 : 0;
    const lift = it.lift ? 1.08 : 1;
    const sc = (it.scale == null ? 1 : it.scale) * (1 + pulse) * lift;
    if (sc <= 0.01) return;
    const y = it.y - (it.lift ? 18 : 0) - pulse * 10;

    // В варианте «вычитание» подсвечиваются оставшиеся фрукты, которые нужно посчитать.
    const rnd = round();
    const glow = G.state === 'COLLECT' && G.collectReady && it.onPlate
      && rnd && rnd.mode === 'subtract' && !it.counted;
    if (glow) {
      const a = 0.35 + Math.sin(G.totalTime * 4.5) * 0.2;
      ctx.save(); ctx.globalAlpha = a;
      circle(it.x, y, r + 12 + Math.sin(G.totalTime * 4.5) * 5, '#ffe066');
      ctx.restore();
    }
    ellipse(it.x, it.y + r * 0.78, r * 0.65, r * 0.18, 'rgba(120,78,48,0.14)');
    drawFood(it.type, it.x, y, r, it.rot, sc);
    if (it.counted) {
      star(it.x + r * 0.68, y - r * 0.68, 15, '#ffd43b', P.outline);
    }
  }

  function drawBasketGlow() {
    if (G.state !== 'COLLECT' || !G.collectReady) return;
    const r = round();
    ctx.save();
    ctx.globalAlpha = 0.3 + Math.sin(G.totalTime * 4.5) * 0.18;
    if (r && r.mode === 'subtract') {
      // В вычитании подсказка светится вокруг оставшихся фруктов на тарелке.
      ellipse(L.plate.x, L.plate.y, L.plate.rx + 22, L.plate.ry + 18, null, P.hint, 7);
    } else {
      const B = L.basket;
      ellipse(B.cx, B.rimY + 35, B.rx + 12, B.height * 0.74, null, P.hint, 7);
    }
    ctx.restore();
  }

  function drawPlate() {
    const x = G.platePos.x, y = G.platePos.y;
    ctx.save();
    ctx.translate(x, y);
    if (G.state === 'REWARD') ctx.rotate(-0.08);
    ellipse(0, 24, L.plate.rx + 6, L.plate.ry + 6, P.plateShadow);
    ellipse(0, 0, L.plate.rx, L.plate.ry, P.plateRim, P.outline, 4);
    ellipse(0, -6, L.plate.rx - 14, L.plate.ry - 10, P.plate);
    ctx.strokeStyle = 'rgba(255, 214, 165, 0.8)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(0, -8, L.plate.rx - 26, L.plate.ry - 16, 0, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    ctx.restore();

    const items = G.plateItems.slice().sort(function (a, b) { return a.y - b.y; });
    const oxp = x - L.plate.x, oyp = y - L.plate.y;
    items.forEach(function (it) {
      const px = it.x + oxp, py = it.y + oyp;
      if (G.drag && G.drag.item === it) return;
      drawItem({ x: px, y: py, r: it.r, type: it.type, bounce: it.bounce, rot: it.rot, scale: it.scale,
        counted: it.counted, lift: 0, onPlate: true });
    });
  }

  function drawFeedHint() {
    if (G.state !== 'FEED') return;
    const t = G.totalTime;
    const x0 = G.platePos.x + 150, y0 = G.platePos.y - 50;
    const x1 = L.monster.x - 120, y1 = L.monster.y + 105;
    ctx.save();
    ctx.globalAlpha = 0.5 + Math.sin(t * 4) * 0.22;
    ctx.strokeStyle = P.hint; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.setLineDash([16, 16]); ctx.lineDashOffset = -t * 40;
    ctx.beginPath(); ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) / 2, y0 - 95, x1, y1);
    ctx.stroke();
    ctx.setLineDash([]);
    // Стрелочка у Дракончика.
    ctx.beginPath(); ctx.moveTo(x1 - 22, y1 - 18); ctx.lineTo(x1, y1); ctx.lineTo(x1 - 26, y1 + 6); ctx.stroke();
    const f = (t * 0.55) % 1;
    const mx = (1 - f) * (1 - f) * x0 + 2 * (1 - f) * f * ((x0 + x1) / 2) + f * f * x1;
    const my = (1 - f) * (1 - f) * y0 + 2 * (1 - f) * f * (y0 - 95) + f * f * y1;
    star(mx, my, 16, '#ffe066', '#e8590c');
    ctx.restore();
    // Тарелка мягко пульсирует.
    ctx.save();
    ctx.globalAlpha = 0.25 + Math.sin(t * 5) * 0.15;
    ellipse(G.platePos.x, G.platePos.y, L.plate.rx + 16, L.plate.ry + 12, null, P.hint, 8);
    ctx.restore();
  }

  function drawParticles() {
    G.particles.forEach(function (q) {
      ctx.globalAlpha = Math.max(0, q.life / q.max);
      star(q.x, q.y, q.r * 1.6, q.color);
    });
    ctx.globalAlpha = 1;
    G.confetti.forEach(function (q) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, q.life);
      ctx.translate(q.x, q.y); ctx.rotate(q.rot);
      rr(-q.size / 2, -q.size / 2, q.size, q.size * 0.7, 2, q.color);
      ctx.restore();
    });
  }

  function drawGear() {
    const b = L.gear;
    ctx.save();
    ctx.globalAlpha = 0.55;
    circle(b.x + b.w / 2, b.y + b.h / 2, 22, '#fffaf0', P.outline, 3);
    ctx.strokeStyle = P.outline; ctx.lineWidth = 4; ctx.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(b.x + b.w / 2 + Math.cos(a) * 12, b.y + b.h / 2 + Math.sin(a) * 12);
      ctx.lineTo(b.x + b.w / 2 + Math.cos(a) * 18, b.y + b.h / 2 + Math.sin(a) * 18);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawGate() {
    ctx.fillStyle = 'rgba(40, 30, 36, 0.55)';
    ctx.fillRect(0, 0, K.VW, K.VH);
    rr(340, 130, 600, 430, 32, P.panel, P.outline, 5);
    label('Родителям', 640, 190, 34, P.outline);
    label('Нажмите цифры 2, 4, 6 по порядку', 640, 245, 24, '#6b5863');
    const shake = G.gate.shake > 0 ? Math.sin(G.gate.shake * 50) * 7 : 0;
    ctx.save(); ctx.translate(shake, 0);
    K.PARENT.buttons.forEach(function (b, i) {
      rr(b.x + 4, b.y + 6, b.w, b.h, 24, P.panelShadow);
      rr(b.x, b.y, b.w, b.h, 24, i < G.gate.step ? '#d3f9d8' : '#fff3d6', P.outline, 4);
      label(String(b.digit), b.x + b.w / 2, b.y + b.h / 2, 56, P.outline);
    });
    ctx.restore();
    for (let i = 0; i < K.PARENT.sequence.length; i++) {
      circle(590 + i * 50, 495, 12, i < G.gate.step ? P.good : '#dee2e6', P.outline, 2);
    }
  }

  function drawParentPanel() {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.fillRect(0, 0, K.VW, K.VH);
    const pb = K.PARENT.panel;
    rr(pb.x, pb.y, pb.w, pb.h, 26, '#ffffff', P.outline, 4);
    label('Родителям', pb.x + pb.w / 2, pb.y + 42, 30, P.outline);
    rr(pb.x + pb.w - 72, pb.y + 14, 56, 56, 16, '#ffe3e3', P.outline, 3);
    label('×', pb.x + pb.w - 44, pb.y + 42, 34, P.outline);
    const b1 = { x: pb.x + 40, y: pb.y + 70, w: 320, h: 64 };
    rr(b1.x, b1.y, b1.w, b1.h, 16, A.isMuted() ? '#ffe3e3' : '#d3f9d8', P.outline, 2);
    label(A.isMuted() ? 'Звук: выкл' : 'Звук: вкл', b1.x + b1.w / 2, b1.y + 32, 24, P.outline);
    const b2 = { x: pb.x + 40, y: pb.y + 148, w: 320, h: 64 };
    rr(b2.x, b2.y, b2.w, b2.h, 16, A.isVoiceEnabled() ? '#d3f9d8' : '#ffe3e3', P.outline, 2);
    label(A.isVoiceEnabled() ? 'Голос: вкл' : 'Голос: выкл', b2.x + b2.w / 2, b2.y + 32, 24, P.outline);
    label('Число (1–9):', pb.x + pb.w / 2, pb.y + 228, 22, '#6b5863');
    for (let i = 0; i < 9; i++) {
      const b = digitButton(i);
      rr(b.x, b.y, b.w, b.h, 14, round() && round().digit === i + 1 ? '#ffd43b' : '#f1f3f5', P.outline, 2);
      label(String(i + 1), b.x + b.w / 2, b.y + b.h / 2, 30, P.outline);
    }
    const b3 = { x: pb.x + 40, y: pb.y + 465, w: 320, h: 56 };
    rr(b3.x, b3.y, b3.w, b3.h, 16, '#ffe3e3', P.outline, 2);
    label('В начало', b3.x + b3.w / 2, b3.y + 28, 24, P.outline);
  }

  function drawIntro() {
    const t = G.totalTime;
    // Дракончик машет, большая пульсирующая звезда приглашает начать.
    const r = 46 + Math.sin(t * 4) * 6;
    circle(690, 430, r + 16, 'rgba(255, 212, 59, 0.28)');
    circle(690, 430, r, '#ffd43b', P.outline, 5);
    ctx.fillStyle = P.outline;
    ctx.beginPath();
    ctx.moveTo(674, 405); ctx.lineTo(716, 430); ctx.lineTo(674, 455); ctx.closePath();
    ctx.fill();
    star(770, 350, 18 + Math.sin(t * 5) * 3, '#ffe066', '#e8590c');
    star(610, 490, 14 + Math.sin(t * 5 + 1) * 3, '#ffc9c9', '#e8590c');
  }

  function render() {
    ctx.save();
    ctx.fillStyle = '#ffe8cc';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);
    ctx.beginPath(); ctx.rect(0, 0, K.VW, K.VH); ctx.clip();

    drawBackground();
    drawBasketGlow();
    drawDragon();
    drawPlate();
    if (G.state === 'INTRO') drawIntro();
    if (G.state === 'TRACE') drawTrace();
    if (G.state === 'COLLECT' || G.state === 'FEED') {
      G.basketItems.forEach(drawItem);
      if (G.drag) drawItem(G.drag.item);
    }
    if (G.rolling) drawItem(G.rolling.item);
    drawFeedHint();
    drawParticles();
    drawGear();
    if (G.gate.open) drawGate();
    if (G.parentPanel) drawParentPanel();
    ctx.restore();
  }

  let last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame); // даже при неожиданной ошибке цикл не замирает
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    render();
  }

  K.debug = G; // для отладки и подгонки баланса
  resize();
  requestAnimationFrame(frame);
})();
