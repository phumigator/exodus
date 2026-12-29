/* Пожарная машина — первая играбельная сборка v0.1.
 * Управление: касание/клик. Один экран 1280x720 масштабируется под любой планшет.
 */
(function () {
  const C = FIRE;
  const P = C.PALETTE;
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  let scale = 1, ox = 0, oy = 0;

  // Спрайт пожарной машины в стиле референса (если файла нет — рисуем векторную).
  const truckImg = new Image();
  let truckReady = false;
  truckImg.onload = function () { truckReady = true; };
  if (C.USE_TRUCK_SPRITE) truckImg.src = 'assets/truck.png';

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth, h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    scale = Math.min(w / C.VW, h / C.VH);
    ox = (w - C.VW * scale) / 2;
    oy = (h - C.VH * scale) / 2;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);

  function toVirtual(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    return { x: (clientX - r.left - ox) / scale, y: (clientY - r.top - oy) / scale };
  }

  const G = {
    state: 'CARS', // CARS | DRIVE | PLAY | SUCCESS | FAIL | FINALE
    carId: 'fire', // fire | police | ambulance | garbage
    mode: 'fire',  // fire | police | ambulance | garbage
    police: null,
    ambulance: null,
    garbage: null,
    failReason: null, // burned | fire | police | ambulance | garbage
    levelIndex: 0,
    timeLeft: 0,
    tool: null,
    hasRescued: false,
    flames: [],
    ladder: { active: false, t: 0, target: null },
    jets: [],
    particles: [],
    confetti: [],
    fireworks: [],
    driveX: -420,
    stateTime: 0,
    totalTime: 0,
    winDelay: -1,
    toast: null,
    panelOpen: false,
    infiniteTime: false,
    lockedShake: 0,
    hintPulse: 0,
    fireworksTimer: 0,
    clouds: [
      { x: 120, y: 95, s: 1.1, v: 9 },
      { x: 470, y: 60, s: 0.8, v: 6 },
      { x: 780, y: 120, s: 1.25, v: 7 },
      { x: 1150, y: 75, s: 0.9, v: 5 },
    ],
  };

  const level = function () { return C.LEVELS[G.levelIndex]; };
  const truckY = 430; // верх кузова/кабины
  const truckX = function () { return G.state === 'DRIVE' ? G.driveX : C.TRUCK_X; };
  const ladderPivot = function () { return { x: truckX() + 215, y: truckY + 8 }; };
  const nozzle = function () { return { x: truckX() + 368, y: truckY + 10 }; };
  const win = function (i) { return C.WINDOWS[i]; };
  const flamePos = function (f) {
    const w = win(f.win);
    return { x: w.x + f.dx, y: w.y + f.dy };
  };

  function levelStart(idx) {
    G.levelIndex = Math.max(0, Math.min(C.LEVELS.length - 1, idx));
    G.mode = G.carId === 'police' ? 'police' : G.carId === 'ambulance' ? 'ambulance'
      : G.carId === 'garbage' ? 'garbage' : 'fire';
    if (G.mode === 'garbage') {
      const glv = C.GARBAGE.levels[G.levelIndex];
      G.garbage = {
        items: glv.items.map(function (it) {
          return { type: it.type, kind: it.kind, x: it.x, y: it.y, s: it.s || 1, removed: false, fly: null, wiggle: 0 };
        }),
        softFail: null,   // 'grab' | 'broom' | null
        cleanSpots: [],   // чистые места с блёстками
        grabs: [],        // анимации клешни «Хваталки»
        pressT: -1,       // >= 0, когда идёт сжатие кузова
        pressReady: false,
        askTool: 0,       // подсказка «выбери инструмент», если тапнули по мусору без выбора
        buzzTimer: 0,
        brrTimer: 0,
      };
      G.timeLeft = C.GARBAGE.timeForLevel(G.levelIndex);
      G.tool = null;
      G.particles = [];
      G.confetti = [];
      G.fireworks = [];
      G.winDelay = -1;
      G.failReason = null;
      G.toast = null;
      G.panelOpen = false;
      G.driveX = -460;
      G.state = 'DRIVE';
      G.stateTime = 0;
      FIRE.Audio.garbageBeep();
      FIRE.Audio.setMusic('calm');
      return;
    }
    if (G.mode === 'ambulance') {
      G.ambulance = {
        patientIdx: 0,    // текущий пациент этапа (0..4)
        results: [],      // результаты по этапу: { ok, kidIdx, t }
        treated: false,   // лекарство применено (результат — в treatOk)
        treatOk: false,   // верным ли было лечение
        treatT: 0,        // таймер анимации результата
        softFail: false,  // время вышло: подсвечиваем правильное лечение
        askTool: 0,       // подсказка «выбери лекарство», если тапнули по пациенту без выбора
        shake: 0,         // пациент качает головой при ошибке
      };
      G.timeLeft = C.AMBULANCE.time;
      G.tool = null;
      G.particles = [];
      G.confetti = [];
      G.fireworks = [];
      G.winDelay = -1;
      G.failReason = null;
      G.toast = null;
      G.panelOpen = false;
      G.driveX = -420;
      G.state = 'DRIVE';
      G.stateTime = 0;
      FIRE.Audio.ambulanceSiren();
      FIRE.Audio.setMusic('calm');
      return;
    }
    if (G.mode === 'police') {
      G.police = {
        cars: [],
        spawned: 0,
        pool: C.POLICE.rounds.reduce(function (all, r) { return all.concat(r); }, []),
        timeLeft: C.POLICE.timeForLevel(G.levelIndex),
        caught: 0,
        inspected: 0,
        jailed: [],       // арестованные машинки сворачиваются в пиктограммы справа
        hearts: C.POLICE.hearts,
        active: null,
        officerWalk: 0,
      };
      G.driveX = -360;
      G.state = 'DRIVE';
      G.stateTime = 0;
      G.failReason = null;
      G.toast = null;
      G.panelOpen = false;
      G.winDelay = -1;
      G.confetti = [];
      G.fireworks = [];
      G.particles = [];
      FIRE.Audio.siren();
      FIRE.Audio.setMusic('calm');
      return;
    }
    const lv = level();
    G.timeLeft = lv.time;
    G.tool = null;
    G.hasRescued = false;
    G.ladder = { active: false, t: 0, target: null };
    G.jets = [];
    G.particles = [];
    G.confetti = [];
    G.fireworks = [];
    G.winDelay = -1;
    G.failReason = null;
    G.toast = null;
    G.panelOpen = false;
    G.driveX = -420;
    G.state = 'DRIVE';
    G.stateTime = 0;
    // Размещаем огоньки по окнам без наложений.
    const counter = {};
    G.flames = lv.flames.map(function (winIdx, id) {
      const n = counter[winIdx] || 0;
      counter[winIdx] = n + 1;
      const dxs = [-18, 18, 0];
      const dys = [15, 15, -8];
      return {
        id: id, win: winIdx,
        dx: dxs[n % 3], dy: dys[n % 3],
        alive: true, phase: id * 1.7,
      };
    });
    FIRE.Audio.siren();
    FIRE.Audio.setMusic('calm');
  }

  function setToast(text, ttl) {
    G.toast = { text: text, t: ttl || 1.6 };
  }

  function addSteam(x, y, count) {
    for (let i = 0; i < (count || 10); i++) {
      G.particles.push({
        x: x + (Math.random() - 0.5) * 30,
        y: y + (Math.random() - 0.5) * 20,
        vx: (Math.random() - 0.5) * 90,
        vy: -40 - Math.random() * 90,
        r: 12 + Math.random() * 16,
        life: 0.8 + Math.random() * 0.5,
        max: 1.3,
        color: 'rgba(226,232,240,0.85)',
      });
    }
  }

  function addBurst(x, y, color) {
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 90 + Math.random() * 170;
      G.confetti.push({
        x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60,
        size: 5 + Math.random() * 7, rot: Math.random() * 6,
        life: 1.6 + Math.random() * 1.2,
        color: color || ['#ff6b6b', '#ffd43b', '#4dabf7', '#69db7c', '#da77f2'][i % 5],
      });
    }
  }

  function spawnFirework() {
    const x = 220 + Math.random() * 900;
    const y = 90 + Math.random() * 230;
    G.fireworks.push({ x: x, y: y, t: 0, color: ['#ff6b6b', '#ffd43b', '#4dabf7', '#69db7c', '#f783ac'][Math.floor(Math.random() * 5)] });
    FIRE.Audio.firework();
  }

  function hitBox(p, b) {
    return p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
  }

  function hitCircle(p, x, y, r) {
    return Math.hypot(p.x - x, p.y - y) <= r;
  }

  function onPointer(p) {
    FIRE.Audio.unlock();
    // Шестерёнка родителя / теста доступна всегда.
    if (hitBox(p, C.GEAR_BUTTON)) {
      G.panelOpen = !G.panelOpen;
      FIRE.Audio.click();
      return;
    }
    if (G.panelOpen) {
      if (hitBox(p, { x: 880, y: 125, w: 320, h: 64 })) {
        FIRE.Audio.setMuted(!FIRE.Audio.isMuted());
        FIRE.Audio.click();
        return;
      }
      if (hitBox(p, { x: 880, y: 205, w: 320, h: 64 })) {
        G.infiniteTime = !G.infiniteTime;
        FIRE.Audio.click();
        return;
      }
      for (let i = 0; i < 5; i++) {
        if (hitBox(p, { x: 880 + (i % 3) * 108, y: 295 + Math.floor(i / 3) * 76, w: 96, h: 62 })) {
          levelStart(i);
          return;
        }
      }
      if (hitBox(p, { x: 880, y: 465, w: 320, h: 64 })) {
        G.panelOpen = false;
        G.state = 'CARS';
        FIRE.Audio.setMusic('none');
        FIRE.Audio.click();
        return;
      }
      return;
    }

    if (G.state === 'CARS') {
      const cards = carCards();
      for (let i = 0; i < cards.length; i++) {
        if (hitBox(p, cards[i])) {
          if (C.CARS[i].available) {
            FIRE.Audio.click();
            G.carId = C.CARS[i].id;
            levelStart(0);
          } else {
            G.lockedShake = 0.5;
            FIRE.Audio.locked();
          }
          return;
        }
      }
      return;
    }

    if (G.state === 'FAIL') {
      if (hitBox(p, C.RETRY_BUTTON)) {
        FIRE.Audio.click();
        levelStart(G.levelIndex);
      }
      return;
    }

    if (G.state === 'SUCCESS') {
      if (hitBox(p, C.NEXT_BUTTON)) {
        FIRE.Audio.click();
        if (G.levelIndex >= C.LEVELS.length - 1) {
          G.state = 'FINALE';
          G.stateTime = 0;
          G.fireworksTimer = 0;
          FIRE.Audio.setMusic('none');
          FIRE.Audio.success();
        } else {
          levelStart(G.levelIndex + 1);
        }
      }
      return;
    }

    if (G.state === 'FINALE') {
      if (hitBox(p, { x: 440, y: 560, w: 400, h: 100 })) {
        FIRE.Audio.click();
        G.state = 'CARS';
        G.stateTime = 0;
      }
      return;
    }

    if (G.state === 'PLAY' && G.mode === 'police') {
      onPolicePointer(p);
      return;
    }
    if (G.state === 'PLAY' && G.mode === 'ambulance') {
      onAmbulancePointer(p);
      return;
    }
    if (G.state === 'PLAY' && G.mode === 'garbage') {
      onGarbagePointer(p);
      return;
    }

    if (G.state !== 'PLAY' || G.ladder.active) return;

    // Оба инструмента доступны сразу, порядок свободный.
    if (hitBox(p, C.TOOL_BUTTONS.ladder)) {
      G.tool = 'ladder';
      FIRE.Audio.selectTool();
      return;
    }
    if (hitBox(p, C.TOOL_BUTTONS.water)) {
      G.tool = 'water';
      FIRE.Audio.selectTool();
      return;
    }

    const rw = win(level().rescueWindow);
    const rescueHit = !G.hasRescued && hitBox(p, { x: rw.x - 32, y: rw.y - 32, w: rw.w + 64, h: rw.h + 64 });
    const flame = findFlame(p);

    // Касание цели само выбирает нужный инструмент — ребёнку не обязательно попадать в кнопку.
    if (rescueHit) {
      G.tool = 'ladder';
      startLadder();
      return;
    }
    if (flame) {
      G.tool = 'water';
      G.jets.push({ tx: flamePos(flame).x, ty: flamePos(flame).y, t: 0, flameId: flame.id });
      FIRE.Audio.water();
    }
  }

  function findFlame(p) {
    let best = null, bestD = 66;
    for (let i = 0; i < G.flames.length; i++) {
      const f = G.flames[i];
      if (!f.alive) continue;
      const pos = flamePos(f);
      const d = Math.hypot(p.x - pos.x, p.y - pos.y);
      if (d < bestD) { bestD = d; best = f; }
    }
    return best;
  }

  function startLadder() {
    G.ladder = { active: true, t: 0, target: win(level().rescueWindow) };
    FIRE.Audio.ladder();
  }

  // ---------- Полицейский патруль ----------

  function policeLoseHeart(msg) {
    G.police.hearts = Math.max(0, G.police.hearts - 1);
    setToast(msg, 2.0);
    FIRE.Audio.mistake();
    if (G.police.hearts <= 0) fail('police');
  }

  function onPolicePointer(p) {
    const pol = G.police;
    if (!pol) return;

    // Пока идёт проверка — выбираем «Отпустить» или «Наручники».
    if (pol.active) {
      if (hitBox(p, C.POLICE.releaseBtn)) policeDecision('release');
      else if (hitBox(p, C.POLICE.cuffBtn)) policeDecision('cuff');
      return;
    }

    // Пальцем останавливаем любую проезжающую машину: остальные продолжают ехать.
    for (let i = 0; i < pol.cars.length; i++) {
      const car = pol.cars[i];
      if (car.state !== 'flow') continue;
      if (hitBox(p, { x: car.x - 100, y: car.groundY - 160, w: 200, h: 170 })) {
        car.state = 'stopping';
        car.t = 0;
        car.fromX = car.x;
        car.fromY = car.groundY;
        FIRE.Audio.stopCar();
        return;
      }
    }
  }

  function policeDecision(choice) {
    const pol = G.police;
    const car = pol.active;
    if (!car) return;
    const correct = (choice === 'cuff') === !!car.spec.criminal;
    car.cuffed = choice === 'cuff';
    pol.active = null;
    pol.inspected++;

    if (correct && choice === 'cuff') {
      // Арестованная машина не уезжает: сворачивается в пиктограмму справа.
      const idx = pol.cars.indexOf(car);
      if (idx >= 0) pol.cars.splice(idx, 1);
      pol.jailed.push({
        spec: car.spec,
        bodyColor: car.bodyColor,
        t: 0,
        fromX: car.x,
        fromY: car.groundY,
        slot: pol.caught,
      });
      pol.caught++;
      FIRE.Audio.cuff();
      addBurst(C.POLICE.revealX, C.POLICE.bayGroundY - 90, '#4dabf7');
      setToast('Задержан! Молодец!', 1.5);
    } else {
      car.state = 'leave';
      car.t = 0;
      car.fromX = car.x;
      car.fromY = car.groundY;
      if (correct) {
        FIRE.Audio.rescue();
        addBurst(C.POLICE.revealX, C.POLICE.bayGroundY - 90, '#69db7c');
        setToast('Хороший человек, иди!', 1.5);
      } else {
        policeLoseHeart(car.spec.criminal ? 'Ой, это был преступник!' : 'Ой, он хороший!');
      }
    }
  }

  function updatePolice(dt) {
    const pol = G.police;
    if (!pol) return;
    const Cfg = C.POLICE;

    if (G.state === 'DRIVE') {
      G.driveX += 560 * dt;
      if (G.driveX >= Cfg.policeStopX) {
        G.driveX = Cfg.policeStopX;
        G.state = 'PLAY';
        G.stateTime = 0;
        setToast('Останавливай машины пальцем!', 2.4);
      }
      return;
    }
    if (G.state !== 'PLAY') return;

    pol.officerWalk = Math.min(1, pol.officerWalk + dt / 0.7);
    pol.jailed.forEach(function (j) { j.t = Math.min(1, j.t + dt / 0.65); });

    // Общий таймер этапа = время тушения пожара на этом же доме.
    if (!G.infiniteTime) {
      pol.timeLeft = Math.max(0, pol.timeLeft - dt);
      if (pol.timeLeft <= 0) {
        if (pol.caught >= Cfg.minCaught) success();
        else fail('police_none');
        return;
      }
    }

    // Бесконечный поток: новая машина выезжает, как только предыдущая достаточно далеко.
    let maxFlowX = -Infinity;
    pol.cars.forEach(function (c) { if (c.state === 'flow' && c.x > maxFlowX) maxFlowX = c.x; });
    if (maxFlowX < Cfg.spawnX - Cfg.spawnGap) {
      const spec = pol.pool[pol.spawned % pol.pool.length];
      pol.spawned++;
      pol.cars.push({
        spec: spec,
        bodyColor: ['#4dabf7', '#ffd43b', '#69db7c', '#ff8787', '#b197fc', '#ffa94d'][pol.spawned % 6],
        x: Cfg.spawnX,
        groundY: Cfg.flowGroundY,
        state: 'flow',
        t: 0,
        reveal: 0,
        cuffed: false,
      });
    }

    for (let i = pol.cars.length - 1; i >= 0; i--) {
      const car = pol.cars[i];
      if (car.state === 'flow') {
        car.x -= Cfg.flowSpeed * dt;
        if (car.x < -150) {
          pol.cars.splice(i, 1);
          if (car.spec.criminal && !pol.active) setToast('Злодей проехал! Поторопись!', 1.6);
        }
      } else if (car.state === 'stopping') {
        car.t = Math.min(1, car.t + dt / 0.55);
        const e = 1 - Math.pow(1 - car.t, 3);
        car.x = car.fromX + (Cfg.inspectX - car.fromX) * e;
        car.groundY = car.fromY + (Cfg.bayGroundY - car.fromY) * e;
        if (car.t >= 1) {
          car.state = 'inspect';
          pol.active = car;
          FIRE.Audio.click();
        }
      } else if (car.state === 'inspect') {
        car.reveal = Math.min(1, car.reveal + dt * 3);
      } else if (car.state === 'leave') {
        car.t += dt;
        if (car.t < 0.35) {
          const e = car.t / 0.35;
          car.groundY = car.fromY + (Cfg.flowGroundY - car.fromY) * e;
          car.x = car.fromX - 40 * e;
        } else {
          car.groundY = Cfg.flowGroundY;
          car.x -= 210 * dt;
        }
        if (car.x < -180) pol.cars.splice(i, 1);
      }
      if (G.state === 'FAIL') return;
    }
  }

  // ---------- Скорая помощь ----------

  function ambStage() { return C.AMBULANCE.stages[G.levelIndex]; }

  // Текущий пациент этапа (у каждого — своя болезнь, место и верное лечение).
  function ambLevel() { return ambStage()[G.ambulance ? G.ambulance.patientIdx : 0]; }

  function ambResetPatient() {
    const a = G.ambulance;
    a.treated = false;
    a.treatOk = false;
    a.treatT = 0;
    a.softFail = false;
    a.askTool = 0;
    a.shake = 0;
    G.tool = null;
    G.timeLeft = C.AMBULANCE.time;
    G.particles = [];
  }

  function onAmbulancePointer(p) {
    const a = G.ambulance;
    const A = C.AMBULANCE;
    const b = A.toolButtons;
    const c = ambLevel();
    if (!a || a.treated) return;

    // Выбор лекарства из списка: «Укол» или «Повязка».
    if (hitBox(p, b.shot)) {
      G.tool = 'shot';
      FIRE.Audio.selectTool();
      if (a.softFail && c.cure === 'shot') restoreSoftTime();
      return;
    }
    if (hitBox(p, b.bandage)) {
      G.tool = 'bandage';
      FIRE.Audio.selectTool();
      if (a.softFail && c.cure === 'bandage') restoreSoftTime();
      return;
    }

    // Тап по пациенту: выбранное лекарство применяется, и это окончательный выбор.
    if (hitPatient(p)) {
      if (!G.tool) {
        a.askTool = 1.8;
        FIRE.Audio.click();
        setToast('Сначала выбери: укол или повязка!', 2.0);
        return;
      }
      applyTreatment(G.tool === c.cure);
    }
  }

  // Мягкий проигрыш: нажатие на подсвеченное правильное лечение возвращает запас времени.
  function restoreSoftTime() {
    const a = G.ambulance;
    if (!a.softFail) return;
    G.timeLeft = Math.min(C.AMBULANCE.time, Math.max(G.timeLeft, C.AMBULANCE.bonusTime + 15));
    a.softFail = false;
    a.askTool = 0;
    FIRE.Audio.click();
  }

  // Применяем выбранное лечение: ok = верное ли оно. Результат фиксируется в столбике справа.
  function applyTreatment(ok) {
    const a = G.ambulance, c = ambLevel();
    if (a.treated) return;
    if (ok) restoreSoftTime();
    a.treated = true;
    a.treatOk = ok;
    a.treatT = 0;
    a.softFail = false;
    a.askTool = 0;
    if (ok) {
      if (c.cure === 'shot') FIRE.Audio.injection();
      else FIRE.Audio.bandage();
      const ctr = patientCenter(c);
      addBurst(ctr.x, ctr.y, c.cure === 'shot' ? '#74c0fc' : '#ffd43b');
      setToast(c.cure === 'shot' ? 'Укольчик — и всё прошло!' : 'Повязка наложена!', 1.7);
    } else {
      FIRE.Audio.mistake();
      setToast(c.cure === 'shot' ? 'Ой, не помогло! Нужен укол!' : 'Ой, не помогло! Нужна повязка!', 2.2);
    }
  }

  function updateAmbulance(dt) {
    const a = G.ambulance;
    if (!a) return;
    if (G.state === 'DRIVE') {
      G.driveX += 500 * dt;
      if (G.driveX >= C.AMBULANCE.stopX) {
        G.driveX = C.AMBULANCE.stopX;
        G.state = 'PLAY';
        G.stateTime = 0;
        setToast('Поможем ' + (ambLevel().dative || ambLevel().name) + '?', 2.0);
      }
      return;
    }
    if (G.state !== 'PLAY') return;

    if (a.shake > 0) a.shake = Math.max(0, a.shake - dt);
    if (a.askTool > 0) a.askTool = Math.max(0, a.askTool - dt);
    // Иконки результатов летят в свои слоты
    a.results.forEach(function (r) { r.t += dt; });

    // Лечение применено: анимация результата → иконка в столбик → следующий пациент или итог этапа.
    if (a.treated) {
      const prev = a.treatT;
      a.treatT += dt;
      if (prev < 0.55 && a.treatT >= 0.55) {
        a.results.push({ ok: a.treatOk, kidIdx: a.patientIdx, t: 0 });
        FIRE.Audio.click();
      }
      if (a.treatT >= 1.35) {
        const total = C.AMBULANCE.patientsPerStage;
        if (a.patientIdx < total - 1) {
          // Переход к следующему пациенту: скорая снова подъезжает к новой локации.
          a.patientIdx++;
          ambResetPatient();
          G.driveX = -420;
          G.state = 'DRIVE';
          G.stateTime = 0;
          FIRE.Audio.ambulanceSiren();
        } else {
          const okCount = a.results.filter(function (r) { return r.ok; }).length;
          if (okCount >= C.AMBULANCE.minCorrect) success();
          else fail('ambulance');
        }
      }
      return;
    }

    if (!G.infiniteTime) {
      G.timeLeft = Math.max(0, G.timeLeft - dt);
      if (G.timeLeft <= 0 && !a.softFail) {
        if (C.AMBULANCE.strictFail) { fail('ambulance'); return; }
        a.softFail = true;
        a.askTool = 0;
        G.tool = null;   // нужно выбрать лекарство заново — подсвечиваем оба инструмента
        FIRE.Audio.whimper();
        setToast('Что нужно, чтобы помочь? Выбери лекарство!', 2.8);
      }
    }
  }

  // ---------- Мусоровоз ----------

  function garLevel() { return C.GARBAGE.levels[G.levelIndex]; }

  function garbageBigLeft() {
    return G.garbage.items.some(function (it) { return it.kind === 'big' && !it.removed; });
  }

  function garbageSmallLeft() {
    return G.garbage.items.some(function (it) { return it.kind === 'small' && !it.removed; });
  }

  function garbageHopper() {
    return { x: C.GARBAGE.stopX + 122, y: C.GARBAGE.truckGroundY - 176 };
  }

  function onGarbagePointer(p) {
    const g = G.garbage;
    const M = C.GARBAGE;
    if (!g) return;

    // Когда весь мусор убран — большая кнопка «Пресс!» на кузове.
    if (g.pressReady) {
      if (g.pressT < 0 && hitBox(p, M.pressBtn)) startPress();
      return;
    }

    if (hitBox(p, M.toolButtons.grab)) {
      G.tool = 'grab';
      FIRE.Audio.selectTool();
      if (g.softFail === 'grab') restoreGarbageTime();
      return;
    }
    if (hitBox(p, M.toolButtons.broom)) {
      G.tool = 'broom';
      FIRE.Audio.selectTool();
      if (g.softFail === 'broom') restoreGarbageTime();
      return;
    }

    const bigLeft = garbageBigLeft();

    // Ищем предмет под пальцем (с большим запасом — ребёнку 3 года).
    let best = null, bestD = Infinity;
    for (let i = 0; i < g.items.length; i++) {
      const it = g.items[i];
      if (it.removed) continue;
      const c = trashCenter(it);
      const r = it.kind === 'big' ? 78 : 56;
      const d = Math.hypot(p.x - c.x, p.y - c.y);
      if (d <= r && d < bestD) { bestD = d; best = it; }
    }
    if (!best) return;

    // Инструмент не выбирается автоматически: сначала ребёнок выбирает его сам.
    if (!G.tool) {
      g.askTool = 1.8;
      best.wiggle = 0.5;
      FIRE.Audio.click();
      setToast('Сначала выбери: хваталку или метлу!', 2.0);
      return;
    }

    if (best.kind === 'big') {
      if (G.tool === 'grab') {
        removeBigItem(best);
      } else {
        best.wiggle = 0.5;
        FIRE.Audio.mistake();
        setToast('Метла не поднимет большой мусор! Возьми хваталку!', 2.4);
      }
    } else if (G.tool === 'grab') {
      best.wiggle = 0.5;
      FIRE.Audio.mistake();
      setToast('Хваталка не берёт мелочь! Возьми метлу!', 2.4);
    } else if (bigLeft) {
      // Сначала нужно убрать большой мусор.
      best.wiggle = 0.5;
      FIRE.Audio.mistake();
      setToast('Сначала большой мусор хваталкой!', 2.0);
    } else {
      removeSmallItem(best);
    }
  }

  function removeBigItem(item) {
    const g = G.garbage;
    item.removed = true;
    item.fly = null;
    g.grabs.push({ item: item, t: 0, sounded: false });
  }

  function removeSmallItem(item) {
    const g = G.garbage;
    item.removed = true;
    item.fly = { t: 0, x0: item.x, y0: item.y - 26 * item.s };
    g.cleanSpots.push({ x: item.x, y: item.y, t: 0 });
    FIRE.Audio.broom();
    // искорки на месте предмета
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      G.particles.push({
        x: item.x + Math.cos(a) * 16, y: item.y - 22 + Math.sin(a) * 10,
        vx: Math.cos(a) * 70, vy: Math.sin(a) * 40 - 30,
        r: 6, life: 0.55, max: 0.55, color: 'rgba(255,232,120,0.95)',
      });
    }
  }

  // Мягкий проигрыш: нажатие на подсвеченный инструмент даёт бонусное время.
  function restoreGarbageTime() {
    const g = G.garbage;
    if (!g || !g.softFail) return;
    const kind = g.softFail;
    const T = C.GARBAGE.timeForLevel(G.levelIndex);
    if (kind === 'grab') {
      const deadline = T * (1 - C.RESCUE_FRACTION);
      G.timeLeft = Math.min(T, Math.max(G.timeLeft, deadline + C.GARBAGE.bonusTime));
    } else {
      G.timeLeft = Math.max(G.timeLeft, 30 + C.GARBAGE.bonusTime * 0.5);
    }
    g.softFail = null;
  }

  function startGarbageSoftFail(kind) {
    const g = G.garbage;
    g.softFail = kind;
    g.askTool = 0;
    G.tool = null;   // инструмент нужно выбрать заново — подсвечиваем оба
    g.buzzTimer = 0.8;
    g.brrTimer = 1.3;
    FIRE.Audio.brr();
    setToast(kind === 'grab' ? 'Ой, мухи! Выбери инструмент!' : 'Остался мусор! Выбери инструмент!', 2.6);
  }

  function startPress() {
    const g = G.garbage;
    if (g.pressT >= 0) return;
    g.pressT = 0;
    FIRE.Audio.press();
    const h = garbageHopper();
    addBurst(h.x, h.y, '#69db7c');
    addBurst(h.x, h.y - 40, '#ffd43b');
    for (let i = 0; i < 8; i++) {
      G.particles.push({
        x: h.x + (Math.random() - 0.5) * 130, y: h.y - 40 + Math.random() * 30,
        vx: (Math.random() - 0.5) * 170, vy: -30 - Math.random() * 50,
        r: 10 + Math.random() * 8, life: 0.6, max: 0.6, color: 'rgba(233,236,239,0.85)',
      });
    }
  }

  function updateGarbage(dt) {
    const g = G.garbage;
    if (!g) return;
    const M = C.GARBAGE;

    if (G.state === 'DRIVE') {
      G.driveX += 500 * dt;
      if (G.driveX >= M.stopX) {
        G.driveX = M.stopX;
        G.state = 'PLAY';
        G.stateTime = 0;
        setToast('Уберём мусор!', 2.0);
      }
      return;
    }
    if (G.state !== 'PLAY') return;

    if (g.askTool > 0) g.askTool = Math.max(0, g.askTool - dt);

    // Анимации предметов
    g.items.forEach(function (it) {
      if (it.fly) {
        it.fly.t += dt;
        if (it.fly.t >= 0.62) it.fly = null;
      }
      if (it.wiggle > 0) it.wiggle = Math.max(0, it.wiggle - dt);
    });
    for (let i = g.cleanSpots.length - 1; i >= 0; i--) {
      g.cleanSpots[i].t += dt;
      if (g.cleanSpots[i].t > 4.5) g.cleanSpots.splice(i, 1);
    }

    // Клешня «Хваталки»
    for (let i = g.grabs.length - 1; i >= 0; i--) {
      const ga = g.grabs[i];
      const prev = ga.t;
      ga.t += dt;
      if (!ga.sounded && prev < 0.22 && ga.t >= 0.22) {
        ga.sounded = true;
        FIRE.Audio.claw();
        addBurst(ga.item.x, ga.item.y - 44 * ga.item.s, '#ffd43b');
      }
      if (ga.t >= 0.95) g.grabs.splice(i, 1);
    }

    // Сжатие кузова «Пресс!»
    if (g.pressT >= 0) {
      g.pressT += dt;
      if (g.pressT >= 1.05) { success(); return; }
    }

    const bigLeft = garbageBigLeft();
    const smallLeft = garbageSmallLeft();

    if (bigLeft || smallLeft) {
      if (!G.infiniteTime) {
        G.timeLeft = Math.max(0, G.timeLeft - dt);
        const T = M.timeForLevel(G.levelIndex);
        const redDeadline = T * (1 - C.RESCUE_FRACTION);
        if (bigLeft && G.timeLeft <= redDeadline && !g.softFail) {
          if (M.strictFail) { fail('garbage'); return; }
          startGarbageSoftFail('grab');
        } else if (!bigLeft && smallLeft && G.timeLeft <= 0 && !g.softFail) {
          if (M.strictFail) { fail('garbage'); return; }
          startGarbageSoftFail('broom');
        }
      }
    }

    // Жужжание мух во время мягкого проигрыша
    if (g.softFail === 'grab' && bigLeft) {
      g.buzzTimer -= dt;
      if (g.buzzTimer <= 0) { FIRE.Audio.flyBuzz(); g.buzzTimer = 0.85; }
    }

    // Весь мусор убран — появляется кнопка «Пресс!»
    if (!bigLeft && !smallLeft && !g.pressReady && g.pressT < 0) {
      g.pressReady = true;
      G.tool = null;
      FIRE.Audio.happyChord();
      setToast('Всё чисто! Нажми «Пресс!»', 2.4);
      addBurst(M.helperX, M.helperY - 80, '#ffd43b');
    }
  }

  function fail(reason) {
    G.failReason = reason || 'fire';
    G.state = 'FAIL';
    G.stateTime = 0;
    FIRE.Audio.setMusic('sad');
    FIRE.Audio.fail();
  }

  function success() {
    G.state = 'SUCCESS';
    G.stateTime = 0;
    G.fireworksTimer = 0;
    FIRE.Audio.setMusic('none');
    FIRE.Audio.success();
    spawnFirework();
    addBurst(640, 240);
  }

  function update(dt) {
    G.stateTime += dt;
    G.totalTime += dt;
    G.hintPulse += dt * 3.2;
    if (G.lockedShake > 0) G.lockedShake -= dt;
    if (G.toast) { G.toast.t -= dt; if (G.toast.t <= 0) G.toast = null; }
    G.clouds.forEach(function (c) { c.x += c.v * dt; if (c.x > C.VW + 160) c.x = -160; });

    if (G.mode === 'police') {
      updatePolice(dt);
    } else if (G.mode === 'ambulance') {
      updateAmbulance(dt);
    } else if (G.mode === 'garbage') {
      updateGarbage(dt);
    } else if (G.state === 'DRIVE') {
      G.driveX += 520 * dt;
      if (G.driveX >= C.TRUCK_X) {
        G.driveX = C.TRUCK_X;
        G.state = 'PLAY';
        G.stateTime = 0;
      }
    }

    if (G.mode === 'fire' && G.state === 'PLAY') {
      if (!G.infiniteTime) {
        G.timeLeft -= dt;
        if (G.timeLeft < 0) G.timeLeft = 0;
      }
      // Первая треть бара — дедлайн спасения; если лестница уже едет, даём ей доехать.
      const rescueDeadline = level().time * (1 - C.RESCUE_FRACTION);
      if (!G.infiniteTime && !G.hasRescued && !G.ladder.active && G.timeLeft <= rescueDeadline) {
        fail('burned');
      }
      if (!G.infiniteTime && G.timeLeft <= 0) {
        fail('fire');
      }
      if (G.ladder.active) {
        G.ladder.t += dt;
        if (G.ladder.t >= 0.55 && !G.ladder.rescuedSound) {
          G.ladder.rescuedSound = true;
          FIRE.Audio.rescue();
          addBurst(G.ladder.target.x, G.ladder.target.y, '#ffd43b');
        }
        if (G.ladder.t >= 1.5) {
          G.ladder.active = false;
          G.hasRescued = true;
          setToast('Теперь туши огонь!', 2);
        }
      }
      for (let i = G.jets.length - 1; i >= 0; i--) {
        const j = G.jets[i];
        j.t += dt;
        if (j.t >= 0.42 && !j.hit) {
          j.hit = true;
          const f = G.flames[j.flameId];
          if (f && f.alive) {
            f.alive = false;
            addSteam(j.tx, j.ty, 12);
            FIRE.Audio.extinguish();
          }
        }
        if (j.t > 0.75) G.jets.splice(i, 1);
      }
      if (G.hasRescued && G.flames.every(function (f) { return !f.alive; })) {
        if (G.winDelay < 0) G.winDelay = 0.45;
        else {
          G.winDelay -= dt;
          if (G.winDelay <= 0) success();
        }
      }
    }

    if (G.state === 'SUCCESS' || G.state === 'FINALE') {
      G.fireworksTimer -= dt;
      if (G.fireworksTimer <= 0) {
        spawnFirework();
        G.fireworksTimer = G.state === 'FINALE' ? 0.45 : 0.9;
      }
      for (let i = G.fireworks.length - 1; i >= 0; i--) {
        G.fireworks[i].t += dt;
        if (G.fireworks[i].t > 1.4) G.fireworks.splice(i, 1);
      }
    }

    // Частицы
    for (let i = G.particles.length - 1; i >= 0; i--) {
      const q = G.particles[i];
      q.x += q.vx * dt; q.y += q.vy * dt;
      q.r += 18 * dt; q.life -= dt;
      if (q.life <= 0) G.particles.splice(i, 1);
    }
    for (let i = G.confetti.length - 1; i >= 0; i--) {
      const q = G.confetti[i];
      q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 280 * dt;
      q.rot += 4 * dt; q.life -= dt;
      if (q.life <= 0 || q.y > C.VH + 40) G.confetti.splice(i, 1);
    }
    FIRE.Audio.update(dt);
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
    if (stroke) { ctx.lineWidth = lw || 3; ctx.strokeStyle = stroke; ctx.stroke(); }
  }

  function circle(x, y, r, fill, stroke, lw) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.lineWidth = lw || 3; ctx.strokeStyle = stroke; ctx.stroke(); }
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

  function star(x, y, r, fill) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const rad = i % 2 ? r * 0.45 : r;
      const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
  }

  function drawDrop(cx, cy, r, fill, stroke) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 1.5);
    ctx.bezierCurveTo(cx + r * 1.1, cy - r * 0.3, cx + r, cy + r * 0.9, cx, cy + r);
    ctx.bezierCurveTo(cx - r, cy + r * 0.9, cx - r * 1.1, cy - r * 0.3, cx, cy - r * 1.5);
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
  }

  function drawLock(cx, cy) {
    ctx.strokeStyle = '#868e96'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(cx, cy - 5, 8, Math.PI, 0); ctx.stroke();
    rr(cx - 12, cy - 5, 24, 19, 5, '#adb5bd', '#495057', 2.5);
    circle(cx, cy + 5, 3, '#495057');
  }

  function label(text, x, y, size, color, align) {
    ctx.font = 'bold ' + size + 'px "Comic Sans MS", "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.textAlign = align || 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color || P.outline;
    ctx.fillText(text, x, y);
  }

  function drawCloud(c) {
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(c.s, c.s);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    circle(0, 10, 28, 'rgba(255,255,255,0.92)');
    circle(30, 2, 36, 'rgba(255,255,255,0.92)');
    circle(66, 12, 26, 'rgba(255,255,255,0.92)');
    rr(-25, 10, 115, 26, 13, 'rgba(255,255,255,0.92)');
    ctx.restore();
  }

  function drawBackground() {
    const g = ctx.createLinearGradient(0, 0, 0, 480);
    g.addColorStop(0, P.skyTop);
    g.addColorStop(1, P.skyBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, C.VW, C.VH);

    // Солнце (в свободной зоне между панелью инструментов и домом; в меню, у скорой и мусоровоза — правее подсказки)
    const sideSun = (G.mode === 'garbage' || G.mode === 'ambulance') && G.state !== 'FINALE';
    const sx = G.state === 'CARS' ? 1010 : sideSun ? 965 : 540;
    const sy = G.state === 'CARS' ? 112 : sideSun ? 118 : 150;
    circle(sx, sy, 42, P.sun);
    for (let i = 0; i < 10; i++) {
      const a = G.totalTime * 0.2 + i * Math.PI / 5;
      ctx.strokeStyle = P.sun; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx + Math.cos(a) * 52, sy + Math.sin(a) * 52);
      ctx.lineTo(sx + Math.cos(a) * 66, sy + Math.sin(a) * 66);
      ctx.stroke();
    }
    G.clouds.forEach(drawCloud);

    // Дальние холмы
    ctx.fillStyle = '#a8e6a3';
    ctx.beginPath(); ctx.moveTo(0, 470);
    ctx.quadraticCurveTo(220, 390, 460, 470);
    ctx.quadraticCurveTo(700, 400, 960, 470);
    ctx.quadraticCurveTo(1120, 420, 1280, 470);
    ctx.lineTo(1280, 560); ctx.lineTo(0, 560); ctx.fill();

    // Трава
    ctx.fillStyle = P.grass;
    ctx.fillRect(0, 470, C.VW, 95);
    ctx.fillStyle = P.grassDark;
    ctx.fillRect(0, 556, C.VW, 6);

    // Деревья (в промежутке между машиной и домом)
    drawTree(470, 520, 0.95);
    drawTree(620, 525, 0.75);

    // Дорога
    ctx.fillStyle = P.road;
    ctx.fillRect(0, 562, C.VW, C.VH - 562);
    ctx.fillStyle = '#46586b';
    ctx.fillRect(0, 562, C.VW, 8);
    ctx.strokeStyle = P.roadLine; ctx.lineWidth = 6; ctx.setLineDash([46, 36]);
    ctx.lineDashOffset = -(G.totalTime * (G.mode === 'police' ? 150 : G.state === 'DRIVE' ? 380 : 0));
    const dividerY = G.mode === 'police' ? 648 : 660;
    ctx.beginPath(); ctx.moveTo(0, dividerY); ctx.lineTo(C.VW, dividerY); ctx.stroke();
    ctx.setLineDash([]);
  }

  function drawTree(x, y, s) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    rr(-10, -10, 20, 56, 6, '#9a5b2c');
    circle(0, -45, 42, '#53b848');
    circle(-24, -28, 28, '#62c553');
    circle(24, -28, 28, '#62c553');
    ctx.restore();
  }

  function drawSmoke(x, y, strength) {
    for (let i = 0; i < 3; i++) {
      const t = (G.totalTime * 0.55 + i * 0.33) % 1;
      const r = 12 + t * 24;
      ctx.globalAlpha = (1 - t) * 0.55 * strength;
      circle(x + Math.sin(t * 5 + i) * 16, y - t * 95, r, P.smoke);
    }
    ctx.globalAlpha = 1;
  }

  function drawFlame(x, y, f) {
    const wob = Math.sin(G.totalTime * 9 + f.phase) * 4;
    const s = 1 + Math.sin(G.totalTime * 7 + f.phase) * 0.09;
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.beginPath();
    ctx.moveTo(-24, 20);
    ctx.quadraticCurveTo(-32, -4, -8 + wob, -24);
    ctx.quadraticCurveTo(-14, -4, 0, -46 + wob);
    ctx.quadraticCurveTo(14, -8, 12 + wob, -24);
    ctx.quadraticCurveTo(32, 0, 24, 20);
    ctx.closePath();
    ctx.fillStyle = P.fireOuter; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-15, 20);
    ctx.quadraticCurveTo(-18, 0, 0 + wob * 0.5, -26);
    ctx.quadraticCurveTo(18, 0, 15, 20);
    ctx.closePath();
    ctx.fillStyle = P.fireMid; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-7, 20);
    ctx.quadraticCurveTo(0, -4, 7, 20);
    ctx.closePath();
    ctx.fillStyle = P.fireInner; ctx.fill();
    ctx.restore();
  }

  /* Персонаж: mood = 'wave' | 'happy' | 'sad', criminal = чёрная маска и мешок,
   * armPose = 'holdArm' (придерживает больную руку) | 'down' (руки опущены, даже если весел) */
  function drawCharacter(ch, x, y, s, mood, criminal, armPose) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    // ноги
    rr(-16, 18, 12, 30, 5, ch.pants, P.outline, 2);
    rr(4, 18, 12, 30, 5, ch.pants, P.outline, 2);
    // тело
    rr(-22, -18, 44, 42, 14, ch.shirt, P.outline, 2.5);
    // руки
    ctx.strokeStyle = P.outline; ctx.lineWidth = 9; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    if (armPose === 'holdArm') {
      ctx.moveTo(-20, -6); ctx.lineTo(-28, 16);
      ctx.moveTo(20, -6); ctx.lineTo(11, 10); ctx.lineTo(-6, 4);
    } else if (armPose === 'down') {
      ctx.moveTo(-20, -6); ctx.lineTo(-28, 16);
      ctx.moveTo(20, -6); ctx.lineTo(28, 16);
    } else if (mood === 'wave') {
      ctx.moveTo(-20, -6); ctx.lineTo(-32, 12);
      ctx.moveTo(20, -6); ctx.lineTo(34, -28 + Math.sin(G.totalTime * 9) * 6);
    } else if (mood === 'happy') {
      ctx.moveTo(-20, -6); ctx.lineTo(-36, -26);
      ctx.moveTo(20, -6); ctx.lineTo(36, -26);
    } else {
      ctx.moveTo(-20, -6); ctx.lineTo(-28, 16);
      ctx.moveTo(20, -6); ctx.lineTo(28, 16);
    }
    ctx.stroke();
    ctx.strokeStyle = ch.skin; ctx.lineWidth = 6; ctx.stroke();
    // голова
    circle(0, -42, 26, ch.skin, P.outline, 2.5);
    // волосы / шапка
    if (ch.style === 'curly') {
      [-18, -6, 8, 19].forEach(function (dx, i) {
        circle(dx, -62 + (i % 2) * 4, 12, ch.hair);
      });
    } else {
      ctx.beginPath();
      ctx.arc(0, -45, 26, Math.PI * 1.05, Math.PI * 1.95);
      ctx.lineTo(24, -52); ctx.quadraticCurveTo(0, -68, -24, -52);
      ctx.closePath(); ctx.fillStyle = ch.hair; ctx.fill();
    }
    if (ch.bow) {
      circle(-18, -68, 8, ch.bow); circle(-4, -68, 8, ch.bow); circle(-11, -68, 4, '#fff');
    }
    if (ch.cap) {
      rr(-27, -68, 54, 14, 7, ch.cap, P.outline, 2);
      rr(-6, -74, 40, 10, 5, ch.cap, P.outline, 2);
    }
    if (criminal) {
      // чёрная шапочка и маска на глазах — главный опознавательный признак
      ctx.beginPath(); ctx.arc(0, -46, 26, Math.PI, 0); ctx.closePath();
      ctx.fillStyle = '#111827'; ctx.fill();
      rr(-27, -50, 54, 13, 5, '#111827', '#000', 1.5);
      circle(-9, -44, 5, '#f8fafc'); circle(9, -44, 5, '#f8fafc');
      circle(-9, -44, 2.4, P.outline); circle(9, -44, 2.4, P.outline);
      // полосатый свитер
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 5;
      [-10, 2, 14].forEach(function (yy) {
        ctx.beginPath(); ctx.moveTo(-20, yy); ctx.lineTo(20, yy); ctx.stroke();
      });
      // мешок с добычей
      circle(31, 6, 14, '#8b6b4a', '#4a3728', 2.5);
      label('$', 31, 8, 16, '#ffd43b');
    }
    // глаза
    if (!criminal) {
      circle(-9, -42, 3.2, P.outline);
      circle(9, -42, 3.2, P.outline);
    }
    // щёки
    circle(-16, -34, 4, 'rgba(244,114,182,0.45)');
    circle(16, -34, 4, 'rgba(244,114,182,0.45)');
    // рот
    ctx.strokeStyle = P.outline; ctx.lineWidth = 2.5;
    ctx.beginPath();
    if (mood === 'sad') ctx.arc(0, -25, 7, Math.PI * 1.15, Math.PI * 1.85);
    else ctx.arc(0, -32, 8, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
    ctx.restore();
  }

  function drawHouse(lv, t) {
    const H = C.HOUSE;
    const bx = H.x, by = H.y, bw = H.w, bh = H.h;
    // тень
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.beginPath(); ctx.ellipse(bx + bw / 2, by + 8, bw * 0.55, 16, 0, 0, Math.PI * 2); ctx.fill();
    // стены
    rr(bx, by - bh, bw, bh, 6, lv.wall, P.outline, 4);
    // кирпичная текстура
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 6; col++) {
        rr(bx + 16 + col * 76 + (row % 2) * 30, by - bh + 24 + row * 54, 40, 9, 3, lv.wallDark);
      }
    }
    // крыша
    ctx.beginPath();
    ctx.moveTo(bx - 30, by - bh + 4);
    ctx.lineTo(bx + bw / 2, by - bh - 70);
    ctx.lineTo(bx + bw + 30, by - bh + 4);
    ctx.closePath();
    ctx.fillStyle = lv.roof; ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = P.outline; ctx.stroke();
    // труба
    rr(bx + 430, by - bh - 60, 44, 70, 4, lv.roofDark, P.outline, 4);
    // дверь
    rr(bx + bw / 2 - 44, by - 95, 88, 95, 10, lv.door, P.outline, 4);
    circle(bx + bw / 2 + 28, by - 46, 5, '#ffe066');

    // окна
    C.WINDOWS.forEach(function (w, i) {
      // подоконник
      rr(w.x - w.w / 2 - 8, w.y + w.h / 2 - 2, w.w + 16, 12, 4, '#ffffff', P.outline, 2.5);
      rr(w.x - w.w / 2, w.y - w.h / 2, w.w, w.h, 6, P.glass, P.outline, 4);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(w.x, w.y - w.h / 2); ctx.lineTo(w.x, w.y + w.h / 2);
      ctx.moveTo(w.x - w.w / 2, w.y); ctx.lineTo(w.x + w.w / 2, w.y);
      ctx.stroke();
      // дым над горящими окнами
      if (G.flames.some(function (f) { return f.alive && f.win === i; })) {
        drawSmoke(w.x, w.y - w.h / 2, 0.8);
      }
    });

    // Персонаж в окне (пока не спасён)
    if (!G.hasRescued && !G.ladder.active) {
      const rw = win(lv.rescueWindow);
      drawCharacter(lv.character, rw.x, rw.y + 10, 0.55, 'wave');
    }

    // Огоньки
    G.flames.forEach(function (f) {
      if (!f.alive) return;
      const pos = flamePos(f);
      drawFlame(pos.x, pos.y, f);
    });

    // Подсказка: пульсирующее кольцо вокруг окна с персонажем
    if (t === 'PLAY' && !G.hasRescued && !G.ladder.active &&
        (G.tool === 'ladder' || !G.tool)) {
      const rw = win(lv.rescueWindow);
      const pulse = 0.5 + 0.5 * Math.sin(G.hintPulse);
      ctx.strokeStyle = 'rgba(255, 212, 59, ' + (0.5 + pulse * 0.5) + ')';
      ctx.lineWidth = 7;
      rr(rw.x - rw.w / 2 - 14 - pulse * 6, rw.y - rw.h / 2 - 14 - pulse * 6,
         rw.w + 28 + pulse * 12, rw.h + 28 + pulse * 12, 14);
    }
    // Подсказка: кольца вокруг огоньков (тушить можно сразу, в любом порядке)
    if (t === 'PLAY' && (G.hasRescued || G.tool === 'water')) {
      G.flames.forEach(function (f) {
        if (!f.alive) return;
        const pos = flamePos(f);
        const pulse = 0.5 + 0.5 * Math.sin(G.hintPulse + f.phase);
        circle(pos.x, pos.y, 42 + pulse * 10, null, 'rgba(56,189,248,' + (0.45 + pulse * 0.5) + ')', 6);
      });
    }
  }

  function drawWheel(cx, cy, r) {
    r = r || 36;
    // шина
    circle(cx, cy, r, rad(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r,
      [[0, '#5b6472'], [0.55, '#252d3a'], [1, '#0f141c']]), '#0b1020', 3);
    // протектор
    ctx.strokeStyle = '#0b1020'; ctx.lineWidth = Math.max(2, r * 0.1);
    for (let i = 0; i < 14; i++) {
      const a = i * Math.PI * 2 / 14;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * 0.86, cy + Math.sin(a) * r * 0.86);
      ctx.lineTo(cx + Math.cos(a) * r * 0.99, cy + Math.sin(a) * r * 0.99);
      ctx.stroke();
    }
    // диск
    circle(cx, cy, r * 0.62, rad(cx - r * 0.2, cy - r * 0.2, 2, cx, cy, r * 0.62,
      [[0, '#ffffff'], [0.5, '#cbd5e1'], [1, '#7b8794']]), '#334155', 2.5);
    circle(cx, cy, r * 0.42, lin(cx, cy - r * 0.42, cx, cy + r * 0.42, [[0, '#94a3b8'], [1, '#e2e8f0']]), '#475569', 2);
    // колпак
    circle(cx, cy, r * 0.25, rad(cx - 2, cy - 3, 1, cx, cy, r * 0.25, [[0, '#ffffff'], [1, '#9aa5b1']]), '#475569', 2);
    circle(cx, cy, r * 0.09, '#e2e8f0', '#475569', 1.5);
    // болты
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 2 / 5 - Math.PI / 2;
      circle(cx + Math.cos(a) * r * 0.33, cy + Math.sin(a) * r * 0.33, r * 0.045, '#475569');
    }
  }

  function drawEquipIcon(type, cx, cy) {
    ctx.save();
    ctx.translate(cx, cy);
    if (type === 'cone') {
      ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(10, 14); ctx.lineTo(-10, 14); ctx.closePath();
      ctx.fillStyle = '#ff7a1a'; ctx.fill(); ctx.strokeStyle = '#b45309'; ctx.lineWidth = 2; ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(6, 0); ctx.stroke();
      rr(-14, 13, 28, 6, 3, '#ff7a1a', '#b45309', 2);
    } else if (type === 'ext') {
      rr(-8, -12, 16, 28, 5, '#e12a1d', '#7a1a10', 2);
      rr(-4, -18, 8, 7, 2, '#475569', '#1f2937', 1.5);
      ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(5, -14); ctx.quadraticCurveTo(13, -8, 11, 6); ctx.stroke();
      rr(-8, -4, 16, 4, 1, '#ffffff');
    } else {
      ctx.beginPath(); ctx.moveTo(-15, -4); ctx.lineTo(6, -14); ctx.lineTo(6, 14); ctx.lineTo(-15, 4); ctx.closePath();
      ctx.fillStyle = '#f8fafc'; ctx.fill(); ctx.strokeStyle = '#475569'; ctx.lineWidth = 2; ctx.stroke();
      rr(-19, -5, 6, 10, 2, '#e12a1d', '#7a1a10', 1.5);
      rr(6, -6, 5, 12, 2, '#e12a1d', '#7a1a10', 1.5);
    }
    ctx.restore();
  }

  function drawRoofLadder(x, y, len, thick) {
    const t = 9 * thick;
    rr(x, y, len, t, 4, lin(0, y, 0, y + t, [[0, '#f8fafc'], [0.5, '#cbd5e1'], [1, '#7f8c99']]), '#475569', 2.5);
    ctx.strokeStyle = '#64748b'; ctx.lineWidth = 3;
    for (let d = 16; d < len - 6; d += 20) {
      ctx.beginPath(); ctx.moveTo(x + d, y + 1); ctx.lineTo(x + d, y + t - 1); ctx.stroke();
    }
  }

  function drawFirefighter(x, y, s) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    // ноги и ботинки
    rr(-11, -36, 10, 30, 4, '#1e293b', '#0f172a', 2);
    rr(2, -36, 10, 30, 4, '#1e293b', '#0f172a', 2);
    rr(-14, -10, 15, 10, 4, '#111827', '#000', 1.5);
    rr(0, -10, 15, 10, 4, '#111827', '#000', 1.5);
    // куртка
    rr(-17, -78, 34, 46, 11, lin(0, -78, 0, -32, [[0, '#ffe066'], [0.5, '#ffd43b'], [1, '#f59f00']]), '#7c2d12', 2.5);
    rr(-17, -58, 34, 7, 2, '#ef4444');
    rr(-17, -42, 34, 6, 2, '#ef4444');
    ctx.fillStyle = '#d1d5db'; rr(-5, -72, 10, 40, 3, '#e5e7eb');
    // рука к пушке
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 11; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(11, -68); ctx.lineTo(34, -56); ctx.stroke();
    ctx.strokeStyle = '#ffd43b'; ctx.lineWidth = 7; ctx.stroke();
    circle(37, -55, 5.5, '#ffd8b1', '#7c2d12', 2);
    // голова
    circle(0, -96, 18, '#ffd8b1', '#7c2d12', 2.5);
    circle(-6.5, -98, 2.6, '#1f2937'); circle(6.5, -98, 2.6, '#1f2937');
    circle(-12, -91, 3, 'rgba(244,114,182,0.5)'); circle(12, -91, 3, 'rgba(244,114,182,0.5)');
    ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(0, -90, 5.5, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    // шлем пожарного
    ctx.beginPath(); ctx.arc(0, -108, 20, Math.PI, 0); ctx.closePath();
    ctx.fillStyle = lin(0, -128, 0, -108, [[0, '#ff5a3c'], [1, '#d61f13']]); ctx.fill();
    ctx.strokeStyle = '#7a1a10'; ctx.lineWidth = 2.5; ctx.stroke();
    rr(-27, -111, 54, 9, 4, lin(0, -111, 0, -102, [[0, '#ff5a3c'], [1, '#c01f12']]), '#7a1a10', 2.5);
    circle(0, -119, 6, '#ffd43b', '#b45309', 1.5);
    ctx.restore();
  }

  function drawTruck(x, sirenOn) {
    if (truckReady) {
      const w = 470;
      const h = w * truckImg.naturalHeight / truckImg.naturalWidth;
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      ctx.beginPath(); ctx.ellipse(x + 195, 588, 215, 14, 0, 0, Math.PI * 2); ctx.fill();
      ctx.drawImage(truckImg, x - 28, 596 - h, w, h);
      return;
    }
    const blink = Math.floor(G.totalTime * 5) % 2 === 0;
    ctx.save();
    ctx.translate(x, truckY);

    // тень под машиной
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(195, 150, 208, 15, 0, 0, Math.PI * 2); ctx.fill();

    // Сложенные лестницы на крыше
    drawRoofLadder(8, 2, 226, 1);
    drawRoofLadder(26, -9, 200, 0.85);

    // Шасси
    rr(8, 92, 366, 30, 8, lin(0, 92, 0, 122, [[0, '#3b4757'], [1, '#1f2937']]), '#111827', 3);

    // Кузов
    rr(0, 8, 232, 96, 14, lin(0, 8, 0, 110, [[0, '#ff6b4a'], [0.35, '#f33a22'], [1, '#c01f12']]), '#7a1a10', 4);
    rr(8, 13, 216, 10, 5, 'rgba(255,255,255,0.28)');

    // Отсеки с инструментами
    const boxes = [
      { x: 10, type: 'cone' },
      { x: 60, type: 'ext' },
      { x: 110, type: 'mega' },
    ];
    boxes.forEach(function (b) {
      rr(b.x + 2, 22, 46, 42, 8, P.panelShadow);
      rr(b.x, 20, 46, 42, 8, lin(0, 20, 0, 62, [[0, '#ffc2b5'], [1, '#f5765e']]), '#a51d12', 2.5);
      drawEquipIcon(b.type, b.x + 23, 41);
    });

    // Хромированный роллет с катушкой рукава
    rr(164, 18, 60, 46, 8, lin(0, 18, 0, 64, [[0, '#f8fafc'], [0.5, '#c3ccd2'], [1, '#8b979e']]), '#4b5563', 3);
    ctx.strokeStyle = 'rgba(71,85,105,0.35)'; ctx.lineWidth = 2;
    for (let yy = 25; yy < 62; yy += 6) {
      ctx.beginPath(); ctx.moveTo(169, yy); ctx.lineTo(219, yy); ctx.stroke();
    }
    circle(194, 41, 16, lin(0, 25, 0, 57, [[0, '#ffe066'], [1, '#f59f00']]), '#b45309', 2.5);
    circle(194, 41, 9, null, '#d97706', 2.5);
    circle(194, 41, 4, '#b45309');

    // Белая полоса по кузову
    ctx.save();
    rr(0, 8, 232, 96, 14); ctx.clip();
    ctx.fillStyle = lin(0, 70, 0, 92, [[0, '#ffffff'], [1, '#dfe4e8']]);
    ctx.fillRect(0, 70, 232, 22);
    ctx.restore();

    // Кабина
    function cabPath() {
      ctx.beginPath();
      ctx.moveTo(232, 10);
      ctx.lineTo(304, 10);
      ctx.quadraticCurveTo(316, 10, 324, 18);
      ctx.lineTo(356, 52);
      ctx.quadraticCurveTo(366, 62, 367, 74);
      ctx.lineTo(367, 100);
      ctx.lineTo(232, 104);
      ctx.closePath();
    }
    cabPath();
    ctx.fillStyle = lin(0, 10, 0, 104, [[0, '#ff6b4a'], [0.4, '#f33a22'], [1, '#c01f12']]);
    ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = '#7a1a10'; ctx.stroke();
    // белая полоса на кабине
    ctx.save(); cabPath(); ctx.clip();
    ctx.fillStyle = lin(0, 78, 0, 94, [[0, '#ffffff'], [1, '#dfe4e8']]);
    ctx.fillRect(232, 78, 140, 16);
    ctx.restore();

    // Окна кабины
    rr(242, 20, 48, 46, 7, lin(0, 20, 0, 66, [[0, '#e8f8ff'], [0.45, '#9bd8f5'], [1, '#4a9cc9']]), '#ffffff', 4);
    rr(242, 20, 48, 46, 7, null, 'rgba(30,41,59,0.5)', 1.5);
    ctx.beginPath();
    ctx.moveTo(298, 20); ctx.lineTo(324, 20);
    ctx.quadraticCurveTo(332, 22, 338, 29);
    ctx.lineTo(352, 45);
    ctx.quadraticCurveTo(356, 50, 356, 58);
    ctx.lineTo(356, 66); ctx.lineTo(298, 66);
    ctx.closePath();
    ctx.fillStyle = lin(0, 20, 0, 66, [[0, '#e8f8ff'], [0.45, '#9bd8f5'], [1, '#4a9cc9']]);
    ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(30,41,59,0.5)'; ctx.stroke();
    // блики на стёклах
    ctx.save();
    ctx.globalAlpha = 0.35; ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.moveTo(250, 20); ctx.lineTo(266, 20); ctx.lineTo(254, 66); ctx.lineTo(242, 66); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(314, 20); ctx.lineTo(326, 20); ctx.lineTo(342, 66); ctx.lineTo(330, 66); ctx.closePath(); ctx.fill();
    ctx.restore();
    // ручка двери и подножка
    rr(308, 72, 20, 6, 3, '#e2e8f0', '#475569', 1.5);
    rr(250, 103, 72, 8, 4, lin(0, 103, 0, 111, [[0, '#e2e8f0'], [1, '#94a3b8']]), '#475569', 2.5);

    // Передний бампер и фара
    rr(352, 96, 28, 18, 6, lin(0, 96, 0, 114, [[0, '#f1f5f9'], [1, '#94a3b8']]), '#475569', 3);
    circle(358, 84, 8, rad(355, 81, 1, 358, 84, 8, [[0, '#fff9db'], [0.6, '#ffe066'], [1, '#f59f00']]), '#b45309', 2);

    // Пожарный на крыше и водяная пушка
    drawFirefighter(303, 8, 0.7);
    // мигалка
    rr(236, -3, 52, 12, 5, '#374151', '#111827', 2.5);
    if (sirenOn && blink) circle(250, 3, 20, rad(250, 3, 2, 250, 3, 20, [[0, 'rgba(255,70,60,0.75)'], [1, 'rgba(255,70,60,0)']]));
    if (sirenOn && !blink) circle(274, 3, 20, rad(274, 3, 2, 274, 3, 20, [[0, 'rgba(80,170,255,0.75)'], [1, 'rgba(80,170,255,0)']]));
    circle(250, 3, 7, sirenOn && blink ? '#ff3b30' : '#9b1c1c', '#5b1414', 1.5);
    circle(274, 3, 7, sirenOn && !blink ? '#38bdf8' : '#075985', '#0c3b5e', 1.5);

    // водяная пушка
    rr(330, 2, 34, 9, 4, lin(0, 2, 0, 11, [[0, '#f1f5f9'], [1, '#94a3b8']]), '#475569', 2);
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 14; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(346, 4); ctx.lineTo(362, -8); ctx.stroke();
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 9;
    ctx.beginPath(); ctx.moveTo(346, 4); ctx.lineTo(362, -8); ctx.stroke();
    circle(346, 4, 8, lin(0, -4, 0, 12, [[0, '#f8fafc'], [1, '#94a3b8']]), '#475569', 2);
    ctx.save();
    ctx.translate(362, -8); ctx.rotate(-0.55);
    rr(0, -7, 26, 14, 6, lin(0, -7, 0, 7, [[0, '#60a5fa'], [0.5, '#2563eb'], [1, '#1e40af']]), '#1e3a8a', 2.5);
    rr(22, -5, 6, 10, 2, '#93c5fd', '#1e3a8a', 2);
    ctx.restore();

    // Арки колёс
    circle(64, 114, 48, '#3a1410');
    circle(304, 114, 48, '#3a1410');
    // Колёса
    drawWheel(64, 116, 40);
    drawWheel(304, 116, 40);

    ctx.restore();
  }

  function drawLadder() {
    if (!G.ladder.active) return;
    const from = ladderPivot();
    const to = G.ladder.target;
    const ext = Math.min(1, G.ladder.t / 0.55);
    const end = { x: from.x + (to.x - from.x) * ext, y: from.y + (to.y - from.y) * ext };
    const dx = end.x - from.x, dy = end.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len < 5) return;
    const ang = Math.atan2(dy, dx);
    ctx.save();
    ctx.translate(from.x, from.y); ctx.rotate(ang);
    ctx.fillStyle = P.ladder; ctx.strokeStyle = P.outline; ctx.lineWidth = 3;
    rr(0, -11, len, 8, 3, P.ladder, P.outline, 2.5);
    rr(0, 11, len, 8, 3, P.ladder, P.outline, 2.5);
    ctx.strokeStyle = P.ladderDark; ctx.lineWidth = 5;
    for (let d = 24; d < len - 10; d += 28) {
      ctx.beginPath(); ctx.moveTo(d, -10); ctx.lineTo(d, 10); ctx.stroke();
    }
    ctx.restore();
    // Спуск персонажа по лестнице
    if (G.ladder.t >= 0.55) {
      const p = Math.min(1, (G.ladder.t - 0.55) / 0.85);
      const cx = to.x + (from.x + 30 - to.x) * p;
      const cy = to.y + 10 + (from.y - 18 - to.y - 10) * p;
      drawCharacter(level().character, cx, cy - 24, 0.62, p > 0.9 ? 'happy' : 'wave');
    }
  }

  function drawJets() {
    G.jets.forEach(function (j) {
      const from = nozzle();
      const p = Math.min(1, j.t / 0.42);
      const ex = from.x + (j.tx - from.x) * p;
      const ey = from.y + (j.ty - from.y) * p - Math.sin(p * Math.PI) * 35;
      ctx.strokeStyle = P.water; ctx.lineWidth = 14; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.quadraticCurveTo((from.x + ex) / 2, Math.min(from.y, ey) - 30, ex, ey); ctx.stroke();
      ctx.strokeStyle = P.waterLight; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.quadraticCurveTo((from.x + ex) / 2, Math.min(from.y, ey) - 30, ex, ey); ctx.stroke();
      for (let i = 0; i < 5; i++) {
        const q = (p * 3 + i * 0.2) % 1;
        circle(from.x + (j.tx - from.x) * q, from.y + (j.ty - from.y) * q - Math.sin(q * Math.PI) * 35, 6, P.waterLight);
      }
    });
  }

  function drawToolIcon(type, x, y, s) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    if (type === 'ladder') {
      ctx.strokeStyle = P.ladderDark; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-18, 30); ctx.lineTo(-8, -30); ctx.moveTo(18, 30); ctx.lineTo(8, -30); ctx.stroke();
      ctx.lineWidth = 6;
      [-18, -4, 10, 23].forEach(function (yy) {
        ctx.beginPath(); ctx.moveTo(-14 + yy * 0.1, yy); ctx.lineTo(14 - yy * 0.1, yy); ctx.stroke();
      });
    } else {
      ctx.rotate(-0.35);
      rr(-28, -10, 44, 22, 8, '#1d4ed8', P.outline, 3);
      rr(14, -5, 24, 12, 4, '#94a3b8', P.outline, 3);
      rr(-20, 8, 12, 18, 3, '#1d4ed8', P.outline, 2);
      circle(-24, -14, 9, P.water, P.outline, 2);
      for (let i = 0; i < 3; i++) circle(44 + i * 10, -8 + i * 10, 4 - i * 0.7, P.water);
    }
    ctx.restore();
  }

  // ---------- Отрисовка полицейского патруля ----------

  function drawHeart(cx, cy, r, full) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + r * 0.85);
    ctx.bezierCurveTo(cx - r * 1.5, cy - r * 0.2, cx - r * 0.65, cy - r * 1.25, cx, cy - r * 0.4);
    ctx.bezierCurveTo(cx + r * 0.65, cy - r * 1.25, cx + r * 1.5, cy - r * 0.2, cx, cy + r * 0.85);
    ctx.closePath();
    ctx.fillStyle = full ? '#f43f5e' : '#dee2e6';
    ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = P.outline; ctx.stroke();
  }

  function drawHandcuffs(x, y, s) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 4;
    circle(-8, 0, 10, null, '#64748b', 4);
    circle(8, 0, 10, null, '#64748b', 4);
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-2, 0); ctx.lineTo(2, 0); ctx.stroke();
    ctx.restore();
  }

  function drawPoliceman(x, groundY, s, pointing) {
    ctx.save(); ctx.translate(x, groundY); ctx.scale(s, s);
    // ноги
    rr(-13, -42, 12, 42, 4, '#1e3a8a', P.outline, 2.5);
    rr(2, -42, 12, 42, 4, '#1e3a8a', P.outline, 2.5);
    rr(-16, -8, 17, 9, 4, '#111827');
    rr(1, -8, 17, 9, 4, '#111827');
    // куртка
    rr(-21, -88, 42, 50, 12, lin(0, -88, 0, -38, [[0, '#3b82f6'], [1, '#1d4ed8']]), P.outline, 2.5);
    rr(-21, -58, 42, 6, 2, '#0f172a');
    star(-10, -74, 6, '#ffd43b');
    // рука: указывает пальцем на машину или держит свисток
    ctx.lineCap = 'round';
    ctx.strokeStyle = P.outline; ctx.lineWidth = 12;
    ctx.beginPath();
    if (pointing) { ctx.moveTo(16, -78); ctx.lineTo(52, -74); }
    else { ctx.moveTo(16, -78); ctx.lineTo(30, -54); }
    ctx.stroke();
    ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 8; ctx.stroke();
    circle(pointing ? 56 : 32, pointing ? -74 : -52, 5.5, '#ffd8b1', P.outline, 2);
    // голова
    circle(0, -108, 19, '#ffd8b1', P.outline, 2.5);
    circle(-7, -109, 2.8, P.outline); circle(7, -109, 2.8, P.outline);
    ctx.strokeStyle = P.outline; ctx.lineWidth = 2.3;
    ctx.beginPath(); ctx.arc(0, -100, 6, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    // фуражка
    ctx.beginPath(); ctx.arc(0, -120, 20, Math.PI, 0); ctx.closePath();
    ctx.fillStyle = '#1e3a8a'; ctx.fill(); ctx.strokeStyle = P.outline; ctx.lineWidth = 2.5; ctx.stroke();
    rr(-24, -122, 48, 8, 4, '#1e40af', P.outline, 2);
    star(0, -130, 6, '#ffd43b');
    ctx.restore();
  }

  function drawPoliceCar(x, groundY, sirenOn) {
    ctx.save(); ctx.translate(x, groundY);
    const blink = Math.floor(G.totalTime * 6) % 2 === 0;
    // тень
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.ellipse(140, 0, 138, 11, 0, 0, Math.PI * 2); ctx.fill();
    // кузов (смотрит вправо)
    rr(0, -64, 275, 52, 12, lin(0, -64, 0, -12, [[0, '#f8fafc'], [0.65, '#e2e8f0'], [1, '#cbd5e1']]), P.outline, 3.5);
    rr(0, -64, 275, 16, 6, '#1d4ed8');
    ctx.beginPath();
    ctx.moveTo(84, -64); ctx.lineTo(108, -104);
    ctx.quadraticCurveTo(114, -110, 124, -110);
    ctx.lineTo(206, -110); ctx.quadraticCurveTo(216, -110, 222, -100);
    ctx.lineTo(242, -64); ctx.closePath();
    ctx.fillStyle = lin(0, -110, 0, -64, [[0, '#3b82f6'], [1, '#1e40af']]); ctx.fill();
    ctx.lineWidth = 3.5; ctx.strokeStyle = P.outline; ctx.stroke();
    // окна
    rr(118, -100, 42, 30, 5, lin(0, -100, 0, -70, [[0, '#e8f8ff'], [1, '#74b9e8']]), '#ffffff', 3);
    rr(168, -100, 44, 30, 5, lin(0, -100, 0, -70, [[0, '#e8f8ff'], [1, '#74b9e8']]), '#ffffff', 3);
    // полоса и надпись
    rr(2, -44, 271, 18, 2, '#1d4ed8');
    label('ПОЛИЦИЯ', 125, -35, 17, '#ffffff');
    // мигалка
    rr(148, -122, 46, 12, 5, '#374151', P.outline, 2);
    if (sirenOn && blink) circle(160, -126, 18, rad(160, -126, 2, 160, -126, 18, [[0, 'rgba(59,130,246,0.75)'], [1, 'rgba(59,130,246,0)']]));
    if (sirenOn && !blink) circle(182, -126, 18, rad(182, -126, 2, 182, -126, 18, [[0, 'rgba(244,63,94,0.75)'], [1, 'rgba(244,63,94,0)']]));
    circle(160, -126, 6, sirenOn && blink ? '#3b82f6' : '#1e3a8a');
    circle(182, -126, 6, sirenOn && !blink ? '#f43f5e' : '#881337');
    // фара / задний фонарь
    circle(270, -30, 7, '#fff3bf', '#b45309', 2);
    rr(0, -42, 8, 14, 3, '#f43f5e');
    // колёса
    drawWheel(58, -6, 30);
    drawWheel(218, -6, 30);
    ctx.restore();
  }

  function drawTrafficCar(car) {
    // Все машины в потоке выглядят одинаково: кто внутри, видно только после остановки.
    const color = car.bodyColor || '#4dabf7';
    const x = car.x, gy = car.groundY;
    ctx.save(); ctx.translate(x, gy);
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.ellipse(0, 0, 92, 10, 0, 0, Math.PI * 2); ctx.fill();
    // кузов (машина едет влево)
    rr(-88, -58, 176, 46, 12, lin(0, -58, 0, -12, [[0, color], [1, '#495057']]), P.outline, 3.5);
    ctx.beginPath();
    ctx.moveTo(-56, -58); ctx.lineTo(-38, -94);
    ctx.quadraticCurveTo(-32, -100, -22, -100);
    ctx.lineTo(30, -100); ctx.quadraticCurveTo(40, -100, 46, -92);
    ctx.lineTo(62, -58); ctx.closePath();
    ctx.fillStyle = lin(0, -100, 0, -58, [[0, '#ffffff'], [0.25, color], [1, color]]); ctx.fill();
    ctx.lineWidth = 3.5; ctx.strokeStyle = P.outline; ctx.stroke();
    // стёкла и силуэт водителя
    rr(-42, -92, 34, 28, 5, lin(0, -92, 0, -64, [[0, '#e8f8ff'], [1, '#74b9e8']]), '#ffffff', 2.5);
    rr(-2, -92, 38, 28, 5, lin(0, -92, 0, -64, [[0, '#e8f8ff'], [1, '#74b9e8']]), '#ffffff', 2.5);
    circle(-20, -72, 8, '#475569');
    // фара слева
    circle(-84, -32, 7, '#fff3bf', '#b45309', 2);
    rr(80, -40, 8, 13, 3, '#f43f5e');
    drawWheel(-52, -6, 27);
    drawWheel(52, -6, 27);
    ctx.restore();
  }

  function drawHearts() {
    for (let i = 0; i < C.POLICE.hearts; i++) {
      drawHeart(720 + i * 52, 62, 19, i < G.police.hearts);
    }
  }

  // Единый таймер полиции: столько же секунд, сколько отводится на тушение этого дома.
  function drawPoliceTimer() {
    const x = 70, y = 36, w = 560, h = 50;
    const T = C.POLICE.timeForLevel(G.levelIndex);
    const left = G.infiniteTime ? T : G.police.timeLeft;
    const frac = 1 - left / T;

    circle(x - 30, y + h / 2, 24, '#ffffff', P.outline, 3);
    ctx.strokeStyle = P.outline; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 30, y + h / 2); ctx.lineTo(x - 30, y + h / 2 - 12); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 30, y + h / 2); ctx.lineTo(x - 22, y + h / 2 + 4); ctx.stroke();

    label('Лови злодеев', x + w / 2, y - 17, 17, '#1864ab');
    ctx.save();
    rr(x, y, w, h, 22, '#ffffff', P.outline, 3);
    ctx.clip();
    ctx.fillStyle = '#74c0fc';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.fillRect(x, y, w * frac, h);
    ctx.restore();
    drawDrop(x + 40, y + h / 2 - 1, 10, '#1c7ed6', '#0b4f8a');
    const px = x + w * frac;
    circle(px, y + h / 2, 12, '#ffffff', P.outline, 3);
    label(G.infiniteTime ? '∞' : Math.ceil(G.police.timeLeft) + ' с', x + w - 42, y + h / 2 + 1, 20, P.outline);
  }

  // Рисунок «Отпустить»: рука отдаёт документы (бумага с галочкой).
  function drawReleaseIcon(cx, cy, s) {
    ctx.save(); ctx.translate(cx, cy); ctx.scale(s, s);
    // Документ
    ctx.save(); ctx.rotate(-0.12);
    rr(-6, -46, 62, 78, 6, '#ffffff', P.outline, 3.5);
    // загнутый уголок
    ctx.beginPath(); ctx.moveTo(38, -46); ctx.lineTo(56, -28); ctx.lineTo(38, -28); ctx.closePath();
    ctx.fillStyle = '#dbeafe'; ctx.fill(); ctx.strokeStyle = P.outline; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.strokeStyle = '#74c0fc'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    [-24, -10, 4].forEach(function (yy) {
      ctx.beginPath(); ctx.moveTo(4, yy); ctx.lineTo(30, yy); ctx.stroke();
    });
    // зелёная галочка-печать
    circle(44, 16, 14, '#69db7c', '#2b8a3e', 2.5);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4.5;
    ctx.beginPath(); ctx.moveTo(37, 16); ctx.lineTo(43, 22); ctx.lineTo(52, 10); ctx.stroke();
    ctx.restore();
    // Рука в синем рукаве отдаёт документ
    rr(-86, 12, 42, 30, 8, '#1d4ed8', P.outline, 3);
    rr(-48, 14, 30, 26, 7, '#ffd8b1', P.outline, 3);
    rr(-22, 2, 52, 32, 12, '#ffd8b1', P.outline, 3);
    // пальцы
    rr(24, 4, 26, 9, 4.5, '#ffd8b1', P.outline, 2.5);
    rr(26, 15, 28, 9, 4.5, '#ffd8b1', P.outline, 2.5);
    rr(22, 26, 24, 9, 4.5, '#ffd8b1', P.outline, 2.5);
    // большой палец
    rr(-10, -14, 15, 22, 7, '#ffd8b1', P.outline, 2.5);
    ctx.restore();
  }

  // Рисунок «Наручники»: две руки в наручниках, соединённые цепочкой.
  function drawCuffIcon(cx, cy, s) {
    ctx.save(); ctx.translate(cx, cy); ctx.scale(s, s);
    // левая и правая кисти
    rr(-92, -16, 52, 36, 14, '#ffd8b1', P.outline, 3);
    rr(40, -16, 52, 36, 14, '#ffd8b1', P.outline, 3);
    [-8, 3, 14].forEach(function (yy) {
      ctx.strokeStyle = P.outline; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(-68, yy); ctx.lineTo(-48, yy); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(48, yy); ctx.lineTo(68, yy); ctx.stroke();
    });
    // цепочка между наручниками
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-20, 2); ctx.lineTo(20, 2); ctx.stroke();
    circle(-10, 2, 7, null, '#e2e8f0', 4);
    circle(10, 2, 7, null, '#e2e8f0', 4);
    // два стальных браслета
    [-38, 38].forEach(function (bx) {
      circle(bx, 2, 22, null, '#475569', 13);
      circle(bx, 2, 22, null, lin(bx, -20, bx, 24, [[0, '#ffffff'], [0.5, '#cbd5e1'], [1, '#94a3b8']]), 8);
      circle(bx + 14, 17, 4, '#64748b', '#334155', 1.5);
    });
    ctx.restore();
  }

  function drawPoliceButtons() {
    const pulse = 0.5 + 0.5 * Math.sin(G.hintPulse);
    [['release', '#69db7c', '#2b8a3e'],
     ['cuff', '#74c0fc', '#1864ab']].forEach(function (it) {
      const b = it[0] === 'release' ? C.POLICE.releaseBtn : C.POLICE.cuffBtn;
      rr(b.x - 7 - pulse * 5, b.y - 7 - pulse * 5, b.w + 14 + pulse * 10, b.h + 14 + pulse * 10, 26,
        null, 'rgba(255,212,59,' + (0.4 + pulse * 0.5) + ')', 7);
      rr(b.x + 5, b.y + 8, b.w, b.h, 24, P.panelShadow);
      rr(b.x, b.y, b.w, b.h, 24, lin(0, b.y, 0, b.y + b.h, [[0, it[1]], [1, it[2]]]), P.outline, 4);
      if (it[0] === 'release') drawReleaseIcon(b.x + b.w / 2, b.y + b.h / 2 + 6, 0.95);
      else drawCuffIcon(b.x + b.w / 2, b.y + b.h / 2, 0.95);
    });
  }

  // Арестованные машинки в столбик справа, сверху вниз в порядке ареста.
  function drawJailedColumn() {
    const jailed = G.police.jailed;
    if (!jailed.length) return;
    const slotX = 1220, startY = 160;
    const spacing = Math.min(76, 540 / Math.max(1, jailed.length - 1));

    jailed.forEach(function (j, i) {
      const targetY = startY + i * spacing;
      const e = 1 - Math.pow(1 - j.t, 3);
      const px = j.fromX + (slotX - j.fromX) * e;
      const py = j.fromY + (targetY + 22 - j.fromY) * e;
      const s = 1 + (0.35 - 1) * e;

      // Рамка пиктограммы появляется по мере сворачивания
      if (e > 0.5) {
        ctx.globalAlpha = (e - 0.5) * 2;
        rr(slotX - 38, targetY - 32, 76, 64, 12, '#e7f5ff', '#1864ab', 2.5);
        ctx.globalAlpha = 1;
      }
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(s, s);
      drawTrafficCar({ spec: j.spec, bodyColor: j.bodyColor, x: 0, groundY: 0, state: 'jailed' });
      ctx.restore();
      if (e > 0.7) {
        ctx.globalAlpha = (e - 0.7) / 0.3;
        drawHandcuffs(slotX + 26, targetY - 20, 0.42);
        ctx.globalAlpha = 1;
      }
    });
  }

  function drawPoliceScene() {
    const pol = G.police;
    const Cfg = C.POLICE;
    // Полоса проверки
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 5; ctx.setLineDash([22, 16]);
    rr(Cfg.inspectX - 100, Cfg.bayGroundY - 108, 210, 108, 14, 'rgba(255,255,255,0.12)');
    ctx.setLineDash([]);
    label('Проверка', Cfg.inspectX + 5, Cfg.bayGroundY - 125, 22, '#ffffff');
    ctx.restore();

    // Патрульная машина
    drawPoliceCar(G.state === 'DRIVE' ? G.driveX : Cfg.policeStopX, Cfg.bayGroundY, G.state === 'DRIVE' || G.state === 'PLAY');

    // Полицейский выходит из машины
    if (pol.officerWalk > 0 && G.state !== 'DRIVE') {
      const ox = 250 + (Cfg.officerX - 250) * pol.officerWalk;
      drawPoliceman(ox, Cfg.bayGroundY - 20, 1.0, !!pol.active);
    }

    // Поток машин (всегда движется, пока идёт проверка)
    pol.cars.forEach(function (car) {
      drawTrafficCar(car);
      if (car.state === 'inspect' || (car.state === 'leave' && car.t < 0.5)) {
        const s = car.reveal * (car.state === 'leave' ? 1 : 1);
        if (s > 0.05) {
          drawCharacter(car.spec, Cfg.revealX, Cfg.bayGroundY - 12, 0.95 * s,
            car.spec.criminal ? 'sad' : 'wave', car.spec.criminal);
          if (car.cuffed) drawHandcuffs(Cfg.revealX + 2, Cfg.bayGroundY - 62, s);
        }
      }
    });

    drawParticles();
    drawJailedColumn();

    if (G.state === 'PLAY' || G.state === 'DRIVE') {
      drawPoliceTimer();
      drawHearts();
      label('Поймано: ' + pol.caught, 1020, 62, 24, '#1864ab');
      drawProgressDots();
      label(pol.active ? 'Кто это? Выбирай!' : 'Останови машину пальцем!', C.VW / 2, 150, 36, P.outline);
      if (pol.active) drawPoliceButtons();
      drawToast(210);
    }
    if (G.state === 'SUCCESS') drawPolicePhoto();
    if (G.state === 'FAIL') drawFail();
    if (G.state === 'FINALE') drawFinale();
  }

  function drawPolicePhoto() {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
    ctx.fillRect(0, 0, C.VW, C.VH);
    const x = 450, y = 105, w = 380, h = 440;
    const caught = G.police.caught;
    const shown = Math.max(1, Math.min(8, caught));
    const cols = shown <= 3 ? shown : Math.ceil(shown / 2);
    const rows = Math.ceil(shown / cols);

    ctx.save(); ctx.translate(640, y + h / 2); ctx.rotate(-0.035); ctx.translate(-640, -(y + h / 2));
    rr(x + 8, y + 12, w, h, 14, P.panelShadow);
    rr(x, y, w, h, 14, '#ffffff', P.outline, 4);
    const px = x + 20, py = y + 20, pw = w - 40, ph = 270;
    rr(px, py, pw, ph, 8, '#cfefff', '#dee2e6', 2);
    circle(px + 48, py + 42, 22, '#ffe066');
    rr(px, py + ph - 42, pw, 42, 0, '#8fd668');

    // Камера / решётка с пойманными преступниками — по одному на каждого.
    const cellW = (pw - 16) / cols;
    const cellH = (ph - 24) / rows;
    const badGuys = polCriminals(G.levelIndex, shown);
    for (let i = 0; i < shown; i++) {
      const col = i % cols, row = Math.floor(i / cols);
      const cx = px + 8 + col * cellW, cy = py + 12 + row * cellH;
      rr(cx + 2, cy + 4, cellW - 4, cellH - 6, 5, 'rgba(226,232,240,0.85)', '#64748b', 2.5);
      const sc = Math.min(0.78, (cellW - 18) / 115, (cellH - 22) / 135);
      const ch = badGuys[i];
      drawCharacter(ch, cx + cellW / 2, cy + cellH - 14, sc, 'sad', true);
      drawHandcuffs(cx + cellW / 2, cy + cellH - 14 - 55 * sc, sc);
      // вертикальные прутья решётки поверх персонажа
      ctx.strokeStyle = '#334155'; ctx.lineWidth = Math.max(3, 5 * sc);
      const bars = Math.max(3, Math.round(cellW / 34));
      for (let b = 1; b < bars; b++) {
        const bx = cx + (cellW * b) / bars;
        ctx.beginPath(); ctx.moveTo(bx, cy + 4); ctx.lineTo(bx, cy + cellH - 2); ctx.stroke();
      }
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(cx + 2, cy + 4); ctx.lineTo(cx + cellW - 2, cy + 4); ctx.stroke();
    }
    label(caught > 0 ? 'Поймано: ' + caught : 'Поймано: 0', x + w / 2, y + 332, 34, '#1864ab');
    label('Выезд ' + (G.levelIndex + 1), x + w / 2, y + 382, 30, P.outline);
    ctx.restore();

    const b = C.NEXT_BUTTON;
    rr(b.x + 5, b.y + 8, b.w, b.h, 24, P.panelShadow);
    rr(b.x, b.y, b.w, b.h, 24, '#ffd43b', P.outline, 4);
    label(G.levelIndex >= C.LEVELS.length - 1 ? 'Все выезды готовы!' : 'К следующему выезду →', b.x + b.w / 2, b.y + b.h / 2, 28, P.outline);
  }

  function polCriminals(levelIdx, count) {
    const all = C.POLICE.rounds.reduce(function (a, r) { return a.concat(r); }, []);
    const bad = all.filter(function (s) { return s.criminal; });
    const list = [];
    for (let i = 0; i < count; i++) list.push(bad[(levelIdx + i) % bad.length]);
    return list;
  }

  // ---------- Отрисовка скорой помощи ----------

  // Область нажатия на пациента
  function hitPatient(p) {
    const A = C.AMBULANCE;
    if (ambLevel().place === 'Палата') return hitBox(p, { x: 770, y: 355, w: 420, h: 225 });
    return hitBox(p, { x: A.charX - 100, y: 345, w: 200, h: 235 });
  }

  // Больное место (для свечения, подсказок и анимации лечения) в экранных координатах.
  function patientSpot(lv) {
    const A = C.AMBULANCE, s = A.charScale;
    if (lv.place === 'Палата') return { x: 944, y: 448 };
    if (lv.cond === 'fever') return { x: A.charX, y: A.charY - 46 * s };
    if (lv.cond === 'arm') return { x: A.charX + 2 * s, y: A.charY + 7 * s };
    if (lv.cond === 'knee') return { x: A.charX - 10 * s, y: A.charY + 25 * s };
    return { x: A.charX - 25 * s, y: A.charY + 8 * s }; // elbow
  }

  function patientCenter(lv) {
    if (lv.place === 'Палата') return { x: 944, y: 448 };
    const A = C.AMBULANCE;
    return { x: A.charX, y: A.charY - 24 * A.charScale };
  }

  // Волнистые линии «болит» внутри красного пятнышка
  function drawWavyPain(cx, cy, r) {
    ctx.strokeStyle = '#a61e1e'; ctx.lineWidth = Math.max(2.4, r * 0.2); ctx.lineCap = 'round';
    const k = r / 13;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(cx - 8 * k, cy + i * 5 * k);
      ctx.quadraticCurveTo(cx - 4 * k, cy + i * 5 * k - 3 * k, cx, cy + i * 5 * k);
      ctx.quadraticCurveTo(cx + 4 * k, cy + i * 5 * k + 3 * k, cx + 8 * k, cy + i * 5 * k);
      ctx.stroke();
    }
  }

  // Белая повязка вдоль отрезка (x1,y1)-(x2,y2)
  function drawBandageWrap(x1, y1, x2, y2, w) {
    const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    ctx.save(); ctx.lineCap = 'round';
    ctx.strokeStyle = P.outline; ctx.lineWidth = w + 6;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = '#fff9db'; ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = 'rgba(180,83,9,0.5)'; ctx.lineWidth = 2.5; ctx.lineJoin = 'round';
    for (let i = -1; i <= 1; i++) {
      const mx = x1 + dx * (0.5 + i * 0.28), my = y1 + dy * (0.5 + i * 0.28);
      ctx.beginPath();
      ctx.moveTo(mx - nx * w * 0.42, my - ny * w * 0.42);
      ctx.lineTo(mx + nx * w * 0.42 + dx / len * 5, my + ny * w * 0.42 + dy / len * 5);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Жёлтая молния-«трещинка» при переломе
  function drawBolt(cx, cy, s) {
    ctx.save(); ctx.translate(cx, cy); ctx.scale(s, s);
    ctx.beginPath();
    ctx.moveTo(2, -17); ctx.lineTo(-9, 1); ctx.lineTo(-1, 1); ctx.lineTo(-4, 17);
    ctx.lineTo(9, -3); ctx.lineTo(1, -3); ctx.closePath();
    ctx.fillStyle = '#ffd43b'; ctx.fill();
    ctx.strokeStyle = '#b45309'; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.restore();
  }

  // Рулон бинта (иконка и анимация повязки)
  function drawBandageRoll(x, y, s, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot || 0); ctx.scale(s, s);
    // хвостик бинта
    ctx.beginPath(); ctx.moveTo(16, 6); ctx.quadraticCurveTo(34, 10, 42, 22);
    ctx.quadraticCurveTo(28, 26, 12, 14); ctx.closePath();
    ctx.fillStyle = '#fff9db'; ctx.fill(); ctx.strokeStyle = P.outline; ctx.lineWidth = 2.5; ctx.stroke();
    // рулон
    circle(0, 0, 20, '#ffffff', P.outline, 3);
    circle(0, 0, 13, '#fff9db', '#b45309', 2);
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, 13, 0.2, Math.PI * 1.45); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 6, Math.PI * 0.9, Math.PI * 2.5); ctx.stroke();
    circle(0, 0, 2.5, '#b45309');
    // красный крестик на рулоне
    ctx.strokeStyle = '#e03131'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-7, -15); ctx.lineTo(3, -15); ctx.moveTo(-2, -20); ctx.lineTo(-2, -10); ctx.stroke();
    ctx.restore();
  }

  // Шприц: кончик иглы в (tipX, tipY), корпус вдоль оси rot
  function drawSyringe(tipX, tipY, rot, s, press) {
    ctx.save(); ctx.translate(tipX, tipY); ctx.rotate(rot); ctx.scale(s, s);
    // игла
    ctx.strokeStyle = '#64748b'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(24, 0); ctx.stroke();
    rr(24, -7, 12, 14, 3, '#adb5bd', P.outline, 2.5);
    // колба с лекарством
    rr(36, -13, 60, 26, 6, '#ffffff', P.outline, 3);
    ctx.save(); ctx.beginPath(); ctx.rect(38, -10, 56, 20); ctx.clip();
    ctx.fillStyle = '#74c0fc'; ctx.fillRect(38, -10, 56, 20);
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(50, -10, 7, 20); ctx.fillRect(66, -10, 4, 20);
    ctx.fillStyle = '#e7f5ff'; ctx.fillRect(36, -10, 14 + (press || 0) * 8, 20);
    ctx.restore();
    ctx.strokeStyle = 'rgba(51,65,85,0.6)'; ctx.lineWidth = 2;
    [52, 63, 74, 85].forEach(function (lx) { ctx.beginPath(); ctx.moveTo(lx, 3); ctx.lineTo(lx, 10); ctx.stroke(); });
    // поршень
    const px = (press || 0) * 8;
    rr(96 - px, -10, 26, 20, 3, '#f8f9fa', P.outline, 2.5);
    rr(120 - px, -5, 11, 10, 2, '#adb5bd', P.outline, 2);
    rr(129 - px, -16, 9, 32, 4, '#dee2e6', P.outline, 2.5);
    ctx.restore();
  }

  // Стоящий пациент-человек: признаки болезни и результат лечения.
  // mood: 'sad' | 'surprised' | 'happy'; treated: показан ли результат лечения.
  function drawPatient(lv, x, y, s, mood, treated, opts) {
    opts = opts || {};
    const O = P.outline, cond = lv.cond;
    const X = function (lx) { return x + lx * s; };
    const Y = function (ly) { return y + ly * s; };
    const pulse = 0.5 + 0.5 * Math.sin(G.totalTime * 6);

    ctx.save();
    if (opts.shake) ctx.translate(Math.sin(G.totalTime * 55) * 5 * (opts.shake / 0.45), 0);
    // тень на земле (не прыгает вместе с пациентом)
    const shadowY = opts.groundY != null ? opts.groundY : y + 48 * s;
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.beginPath(); ctx.ellipse(x, shadowY, 26 * s, 7 * s, 0, 0, Math.PI * 2); ctx.fill();
    drawCharacter(lv.character, x, y, s, mood, false, cond === 'arm' ? 'holdArm' : cond === 'elbow' ? 'down' : null);

    // Мягкое свечение и пульсирующее кольцо вокруг больного места
    if (!treated) {
      const sp = patientSpot(lv);
      const big = cond === 'fever';
      const gr = (big ? 96 : 52) + pulse * 10;
      const ring = (big ? 78 : 36) + pulse * 5;
      circle(sp.x, sp.y, gr, rad(sp.x, sp.y, 4, sp.x, sp.y, gr,
        [[0, 'rgba(255,90,90,0.42)'], [1, 'rgba(255,90,90,0)']]));
      ctx.strokeStyle = 'rgba(255,212,59,' + (0.4 + pulse * 0.5) + ')';
      ctx.lineWidth = 6;
      circle(sp.x, sp.y, ring, null, ctx.strokeStyle, 6);
    }

    if (cond === 'fever') {
      // румянец
      circle(X(-16), Y(-33), 6.5 * s, 'rgba(255,80,80,0.42)');
      circle(X(16), Y(-33), 6.5 * s, 'rgba(255,80,80,0.42)');
      // компресс на лбу
      ctx.save(); ctx.translate(X(0), Y(-56)); ctx.rotate(-0.05);
      rr(-20 * s, -6 * s, 40 * s, 12 * s, 5 * s, '#e7f5ff', '#74c0fc', 3);
      circle(-11 * s, 0, 2.2 * s, '#a5d8ff'); circle(0, 0, 2.2 * s, '#a5d8ff'); circle(11 * s, 0, 2.2 * s, '#a5d8ff');
      ctx.restore();
      // термометр в ротике
      ctx.save(); ctx.translate(X(2), Y(-27)); ctx.rotate(0.32);
      rr(0, -4 * s, 28 * s, 8 * s, 4 * s, '#ffffff', '#495057', 2.5);
      ctx.strokeStyle = '#e03131'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(8 * s, 0); ctx.lineTo(24 * s, 0); ctx.stroke();
      circle(28 * s, 0, 5.5 * s, '#e03131', '#7a1010', 2);
      ctx.restore();
      // капельки пота
      const dt = (G.totalTime * 1.3) % 1;
      ctx.globalAlpha = 1 - dt * 0.8;
      drawDrop(X(-31), Y(-54) + dt * 22, 5.5, '#74c0fc', '#1c7ed6');
      drawDrop(X(31), Y(-48) + ((dt + 0.5) % 1) * 22, 5, '#74c0fc', '#1c7ed6');
      ctx.globalAlpha = 1;
      // жаркие волны над головой
      ctx.strokeStyle = 'rgba(255,107,107,0.8)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      [-1, 1].forEach(function (d, i) {
        const wob = Math.sin(G.totalTime * 5 + i * 1.7) * 4;
        ctx.beginPath();
        ctx.moveTo(X(d * 13 - 5), Y(-80));
        ctx.quadraticCurveTo(X(d * 13 - 5) + 8 + wob, Y(-88), X(d * 13) + wob, Y(-97));
        ctx.stroke();
      });
    } else if (cond === 'arm') {
      const sp = patientSpot(lv);
      if (!treated) {
        // припухлость и молния-трещинка на согнутой руке
        ctx.beginPath(); ctx.ellipse(sp.x - 6, sp.y + 4, 13, 11, -0.4, 0, Math.PI * 2);
        ctx.fillStyle = '#ff8787'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#c92a2a'; ctx.stroke();
        drawBolt(sp.x - 6, sp.y + 3, 0.95);
      } else {
        // белая повязка на предплечье и красный крестик
        drawBandageWrap(X(10), Y(10), X(-7), Y(4), 15 * s);
        ctx.strokeStyle = '#e03131'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(X(0) - 5, Y(7)); ctx.lineTo(X(0) + 5, Y(7));
        ctx.moveTo(X(0), Y(7) - 5); ctx.lineTo(X(0), Y(7) + 5);
        ctx.stroke();
      }
    } else if (cond === 'knee') {
      const sp = patientSpot(lv);
      if (!treated) {
        circle(sp.x, sp.y, 17,
          rad(sp.x - 4, sp.y - 5, 1, sp.x, sp.y, 18, [[0, '#ffb3b3'], [0.6, '#ff6b6b'], [1, '#e03131']]), '#c92a2a', 3);
        drawWavyPain(sp.x, sp.y, 13);
        circle(sp.x - 10, sp.y - 9, 2.5, '#a61e1e'); circle(sp.x + 10, sp.y - 10, 2.5, '#a61e1e');
      } else {
        // повязка вокруг коленки
        rr(X(-19), Y(20), 18 * s, 16 * s, 5 * s, '#fff9db', '#b45309', 3);
        ctx.strokeStyle = 'rgba(180,83,9,0.5)'; ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(X(-12), Y(20)); ctx.lineTo(X(-12), Y(36));
        ctx.moveTo(X(-8), Y(20)); ctx.lineTo(X(-8), Y(36));
        ctx.stroke();
        ctx.strokeStyle = '#e03131'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(X(-14) - 4, Y(27)); ctx.lineTo(X(-14) + 4, Y(27));
        ctx.moveTo(X(-14), Y(27) - 4); ctx.lineTo(X(-14), Y(27) + 4);
        ctx.stroke();
      }
    } else if (cond === 'elbow') {
      const sp = patientSpot(lv);
      if (!treated) {
        circle(sp.x, sp.y, 14,
          rad(sp.x - 3, sp.y - 4, 1, sp.x, sp.y, 15, [[0, '#ffb3b3'], [0.6, '#ff6b6b'], [1, '#e03131']]), '#c92a2a', 3);
        drawWavyPain(sp.x, sp.y, 11);
      } else {
        // повязка на локте
        drawBandageWrap(X(-21), Y(-1), X(-29), Y(14), 14 * s);
        ctx.strokeStyle = '#e03131'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(X(-25) - 4, Y(7)); ctx.lineTo(X(-25) + 4, Y(7));
        ctx.moveTo(X(-25), Y(7) - 4); ctx.lineTo(X(-25), Y(7) + 4);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Пациент в палате: кровать, подушка, одеяло; под одеялом зябко — нужен укол.
  function drawWardPatient(lv, mood, treated, opts) {
    opts = opts || {};
    const O = P.outline;
    const pulse = 0.5 + 0.5 * Math.sin(G.totalTime * 6);
    // Кровать
    rr(806, 556, 20, 26, 3, '#a9713f', O, 2.5);
    rr(1128, 556, 20, 26, 3, '#a9713f', O, 2.5);
    rr(1150, 416, 28, 140, 10, '#c39e8e', O, 3.5);   // спинка
    rr(766, 470, 24, 84, 8, '#c39e8e', O, 3.5);      // ножка
    rr(790, 506, 372, 56, 16, '#f1f3f5', O, 3.5);    // матрас
    // Подушка
    ctx.save(); ctx.translate(944, 468); ctx.rotate(-0.06);
    rr(-72, -28, 144, 56, 20, '#ffffff', O, 3);
    ctx.restore();
    // Пациент: голова и плечи над одеялом (при ознобе чуть трясётся)
    const shiver = (!treated && mood !== 'happy') ? Math.sin(G.totalTime * 42) * 2.2 : 0;
    ctx.save(); ctx.translate(shiver, 0);
    drawCharacter(lv.character, 944, 492, 1.5, mood);
    ctx.restore();
    // Одеяло
    rr(804, 500, 350, 78, 22, lin(0, 500, 0, 578, [[0, '#74c0fc'], [1, '#4dabf7']]), O, 3.5);
    rr(804, 497, 350, 22, 11, '#a5d8ff', O, 3);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    [886, 962, 1038, 1108].forEach(function (bx, i) {
      const by = 542 + (i % 2) * 14;
      ctx.beginPath(); ctx.moveTo(bx - 8, by); ctx.lineTo(bx + 8, by); ctx.moveTo(bx, by - 8); ctx.lineTo(bx, by + 8); ctx.stroke();
    });
    // руки держат край одеяла
    circle(904, 510, 11, lv.character.skin, O, 3);
    circle(984, 510, 11, lv.character.skin, O, 3);

    if (!treated) {
      // мягкое свечение и пульсирующее кольцо вокруг пациента
      circle(944, 448, 116, rad(944, 448, 6, 944, 448, 116, [[0, 'rgba(255,90,90,0.36)'], [1, 'rgba(255,90,90,0)']]));
      ctx.strokeStyle = 'rgba(255,212,59,' + (0.4 + pulse * 0.5) + ')'; ctx.lineWidth = 6;
      circle(944, 452, 92 + pulse * 5, null, ctx.strokeStyle, 6);
      // холодные волны-озноб
      ctx.strokeStyle = 'rgba(56,189,248,0.9)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      [-1, 1].forEach(function (d, i) {
        const wob = Math.sin(G.totalTime * 9 + i * 1.5) * 4;
        ctx.beginPath();
        ctx.moveTo(944 + d * 82, 410);
        ctx.quadraticCurveTo(944 + d * 92 + wob, 400, 944 + d * 82 + wob * 0.4, 388);
        ctx.stroke();
      });
    } else {
      // след от укольчика — маленький пластырь на плече
      ctx.save(); ctx.translate(994, 492); ctx.rotate(-0.5);
      rr(-16, -7, 32, 14, 6, '#fff3bf', '#b45309', 2.5);
      rr(-8, -5, 16, 10, 3, '#ffe066', '#e67700', 1.5);
      ctx.restore();
    }
  }

  // Анимация лечения: шприц подлетает к плечу или рулон бинта кружит вокруг больного места.
  function drawAmbulanceTreatment(lv, a) {
    if (!a.treated) return;
    const t = a.treatT, A = C.AMBULANCE, s = A.charScale;
    if (!a.treatOk) {
      // Неверное лечение не помогло: показываем выбранное лекарство с красным крестиком.
      const c = patientCenter(lv);
      const ix = c.x + 94, iy = c.y - 10 + Math.sin(G.totalTime * 30) * 3;
      const pop = t < 0.22 ? 0.5 + (t / 0.22) * 0.6 : 1;
      ctx.save(); ctx.translate(ix, iy); ctx.scale(pop, pop);
      circle(0, 0, 36, '#ffffff', '#c92a2a', 3.5);
      drawAmbulanceIcon(G.tool === 'shot' ? 'shot' : 'bandage', 0, -2, 0.6);
      ctx.strokeStyle = '#e03131'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-22, -22); ctx.lineTo(22, 22); ctx.moveTo(22, -22); ctx.lineTo(-22, 22);
      ctx.stroke();
      ctx.restore();
      return;
    }
    if (lv.cure === 'shot' && t < 1.0) {
      const inj = lv.place === 'Палата'
        ? { x: 992, y: 494 }
        : { x: A.charX + 27 * s, y: A.charY + 1 * s };
      const rot = -0.55;
      let d, press = 0, alpha = 1;
      if (t < 0.35) {
        const e = t / 0.35;
        d = 180 * (1 - e * e);
      } else if (t < 0.62) {
        d = 0;
        press = Math.min(1, (t - 0.35) / 0.14);
      } else {
        const e = Math.min(1, (t - 0.62) / 0.32);
        d = 180 * e * e;
        alpha = 1 - Math.max(0, (e - 0.45) / 0.55);
      }
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      drawSyringe(inj.x + Math.cos(rot) * d, inj.y + Math.sin(rot) * d, rot, 0.82, press);
      ctx.restore();
      if (t >= 0.3 && t < 0.85) {
        const k = (t - 0.3) / 0.55;
        ctx.globalAlpha = Math.max(0, 1 - k);
        star(inj.x - 16 + Math.sin(k * 6) * 6, inj.y - 18 - k * 16, 11 * (1 - k * 0.5), '#ffd43b');
        star(inj.x + 8, inj.y - 28 - k * 22, 7 * (1 - k * 0.5), '#ffffff');
        ctx.globalAlpha = 1;
      }
    } else if (lv.cure === 'bandage' && t < 0.9) {
      const sp = patientSpot(lv);
      const p = Math.min(1, t / 0.72);
      const ang = -1.3 + p * 7.8;
      const rr0 = 48 * (1 - p * 0.35);
      const bx = sp.x + Math.cos(ang) * rr0, by = sp.y + Math.sin(ang) * rr0 * 0.7;
      ctx.save();
      ctx.globalAlpha = p > 0.8 ? Math.max(0, 1 - (p - 0.8) / 0.2) : 1;
      if (p < 0.92) {
        ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(sp.x, sp.y, rr0, ang - 1.5, ang); ctx.stroke();
      }
      drawBandageRoll(bx, by, 0.72 + 0.2 * Math.sin(p * 20), ang * 0.4);
      ctx.restore();
    }
  }

  function drawAmbulanceIcon(type, cx, cy, s) {
    if (type === 'shot') {
      // шприц
      drawSyringe(cx - 43 * s, cy + 22 * s, -0.72, 0.64 * s, 0);
    } else {
      // рулон бинта с крестиком
      drawBandageRoll(cx - 8 * s, cy - 2 * s, 0.82 * s, -0.2);
      star(cx + 24 * s, cy - 24 * s, 7 * s, '#ffd43b');
      star(cx - 28 * s, cy - 22 * s, 5 * s, '#ffffff');
    }
  }

  function drawAmbulanceCar(x, groundY, sirenOn) {
    ctx.save(); ctx.translate(x, groundY);
    const blink = Math.floor(G.totalTime * 5) % 2 === 0;
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.ellipse(175, 0, 172, 13, 0, 0, Math.PI * 2); ctx.fill();
    // кузов (белый с красным крестом)
    rr(0, -104, 210, 92, 12, lin(0, -104, 0, -12, [[0, '#ffffff'], [1, '#e9ecef']]), P.outline, 3.5);
    rr(14, -96, 14, 76, 4, '#e03131');
    rr(2, -50, 208, 14, 0, '#e03131');
    // красный крест
    rr(85, -92, 22, 58, 4, '#e03131');
    rr(67, -74, 58, 22, 4, '#e03131');
    // кабина
    ctx.beginPath();
    ctx.moveTo(210, -104); ctx.lineTo(280, -104);
    ctx.quadraticCurveTo(292, -104, 300, -94);
    ctx.lineTo(338, -56); ctx.quadraticCurveTo(344, -46, 344, -34);
    ctx.lineTo(344, -12); ctx.lineTo(210, -12); ctx.closePath();
    ctx.fillStyle = lin(0, -104, 0, -12, [[0, '#ffffff'], [1, '#e9ecef']]); ctx.fill();
    ctx.lineWidth = 3.5; ctx.strokeStyle = P.outline; ctx.stroke();
    ctx.fillStyle = '#e03131'; ctx.fillRect(210, -50, 134, 14);
    // окна
    rr(222, -94, 46, 40, 6, lin(0, -94, 0, -54, [[0, '#e8f8ff'], [1, '#74b9e8']]), '#ffffff', 3);
    ctx.beginPath();
    ctx.moveTo(276, -94); ctx.lineTo(286, -94); ctx.lineTo(322, -58); ctx.lineTo(276, -58); ctx.closePath();
    ctx.fillStyle = lin(0, -94, 0, -58, [[0, '#e8f8ff'], [1, '#74b9e8']]); ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    // мигалка
    rr(224, -122, 52, 16, 7, '#374151', P.outline, 2.5);
    if (sirenOn && blink) circle(238, -116, 22, rad(238, -116, 2, 238, -116, 22, [[0, 'rgba(244,63,94,0.65)'], [1, 'rgba(244,63,94,0)']]));
    if (sirenOn && !blink) circle(262, -116, 22, rad(262, -116, 2, 262, -116, 22, [[0, 'rgba(80,170,255,0.65)'], [1, 'rgba(80,170,255,0)']]));
    circle(238, -116, 7, sirenOn && blink ? '#f43f5e' : '#881337');
    circle(262, -116, 7, sirenOn && !blink ? '#38bdf8' : '#075985');
    circle(336, -28, 7, '#fff3bf', '#b45309', 2);
    rr(0, -44, 8, 14, 3, '#f43f5e');
    drawWheel(62, -6, 32);
    drawWheel(286, -6, 32);
    ctx.restore();
  }

  // Пиктограмма пациента для столбика результатов: верное лечение — обычная улыбающаяся иконка
  // с зелёной галочкой, неверное — перечёркнутая красным крестом.
  function drawPatientIcon(cx, cy, size, ch, ok, sc) {
    const h = size / 2;
    ctx.save(); ctx.translate(cx, cy); ctx.scale(sc || 1, sc || 1);
    // фон
    rr(-h, -h, size, size, 13, ok ? '#e7f5ff' : '#ffe3e3', ok ? '#1c7ed6' : '#c92a2a', 3);
    // голова
    const faceY = 3, r = size * 0.28;
    circle(0, faceY, r, ch.skin, P.outline, 2.5);
    // причёска / бант / кепка
    if (ch.style === 'curly') {
      [-11, -4, 4, 11].forEach(function (dx, i) {
        circle(dx * size / 54, -h + 17 + (i % 2) * 4, r * 0.5, ch.hair);
      });
    } else {
      ctx.beginPath();
      ctx.arc(0, faceY - 3, r, Math.PI * 1.05, Math.PI * 1.95);
      ctx.lineTo(r * 0.9, faceY - r * 0.4);
      ctx.quadraticCurveTo(0, faceY - r * 1.05, -r * 0.9, faceY - r * 0.4);
      ctx.closePath(); ctx.fillStyle = ch.hair; ctx.fill();
    }
    if (ch.bow) {
      circle(-r * 0.78, faceY - r * 1.02, r * 0.34, ch.bow);
      circle(-r * 0.3, faceY - r * 1.02, r * 0.34, ch.bow);
      circle(-r * 0.54, faceY - r * 1.02, r * 0.16, '#ffffff');
    }
    if (ch.cap) rr(-r * 1.05, faceY - r * 1.35, r * 2.1, r * 0.5, r * 0.25, ch.cap, P.outline, 2);
    // глаза и рот
    ctx.strokeStyle = P.outline; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    if (ok) {
      ctx.beginPath(); ctx.arc(-r * 0.36, faceY - 1, r * 0.24, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
      ctx.beginPath(); ctx.arc(r * 0.36, faceY - 1, r * 0.24, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, faceY + r * 0.12, r * 0.42, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    } else {
      circle(-r * 0.36, faceY - r * 0.05, r * 0.12, P.outline);
      circle(r * 0.36, faceY - r * 0.05, r * 0.12, P.outline);
      ctx.beginPath(); ctx.arc(0, faceY + r * 0.55, r * 0.38, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    }
    // отметка результата
    if (!ok) {
      // перечёркнуто красным крестом
      ctx.strokeStyle = '#e03131'; ctx.lineWidth = 6.5; ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-h + 7, -h + 7); ctx.lineTo(h - 7, h - 7);
      ctx.moveTo(h - 7, -h + 7); ctx.lineTo(-h + 7, h - 7);
      ctx.stroke();
    } else {
      // зелёная галочка в уголке
      circle(h - 8, -h + 8, 10, '#69db7c', P.outline, 2.5);
      ctx.strokeStyle = '#1b4332'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(h - 13, -h + 8); ctx.lineTo(h - 9, -h + 12); ctx.lineTo(h - 3, -h + 3);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Столбик результатов справа вверху: 5 слотов этапа, иконки заполняются по мере лечения пациентов.
  function drawAmbulanceResults() {
    const a = G.ambulance, stage = ambStage();
    const colX = 1214, startY = 118, gap = 62, box = 54;
    let okCount = 0;
    for (let i = 0; i < 5; i++) {
      const y = startY + i * gap;
      rr(colX - box / 2, y, box, box, 14, 'rgba(255,255,255,0.5)', 'rgba(51,65,85,0.28)', 3);
      const res = a.results[i];
      if (!res) continue;
      if (res.ok) okCount++;
      const p = Math.min(1, res.t / 0.35);
      const ex = 1 - Math.pow(1 - p, 3);
      const from = stage[res.kidIdx].place === 'Палата'
        ? { x: 944, y: 448 } : { x: C.AMBULANCE.charX, y: C.AMBULANCE.charY - 40 };
      const ix = from.x + (colX - from.x) * ex;
      const iy = from.y + (y + box / 2 - from.y) * ex;
      const pop = ex < 1 ? 1 : 1 + 0.14 * Math.max(0, 1 - (res.t - 0.35) / 0.2);
      drawPatientIcon(ix, iy, box, stage[res.kidIdx].character, res.ok, pop);
    }
    const pillY = startY + 5 * gap + 2;
    rr(colX - 64, pillY, 128, 30, 12, 'rgba(255,255,255,0.85)', P.outline, 2.5);
    label('Верно: ' + okCount + '/5', colX, pillY + 15, 17, '#1864ab');
  }

  function drawAmbulanceTools() {
    const A = C.AMBULANCE;
    const a = G.ambulance;
    const pulse = 0.5 + 0.5 * Math.sin(G.hintPulse * (a.askTool > 0 || a.softFail ? 2.2 : 1));
    // Подсказка «нужно выбрать лекарство» подсвечивает ОБА инструмента сразу, а не конкретный.
    // (При мягком проигрыше или после тапа по пациенту без выбора — оба пульсируют сильнее.)
    const needChoice = !a.treated && (!G.tool || a.softFail);
    const strongChoice = !a.treated && (a.softFail || (!G.tool && a.askTool > 0));
    [['shot', 'Укол'], ['bandage', 'Повязка']].forEach(function (it) {
      const b = A.toolButtons[it[0]];
      const active = G.tool === it[0];
      if (needChoice) {
        const k = strongChoice ? 1.4 : 1;
        rr(b.x - 8 - pulse * 6 * k, b.y - 8 - pulse * 6 * k, b.w + 16 + pulse * 12 * k, b.h + 16 + pulse * 12 * k, 24,
          null, 'rgba(255,212,59,' + ((strongChoice ? 0.5 : 0.4) + pulse * 0.5) + ')', strongChoice ? 10 : 7);
        if (strongChoice) {
          const ay = b.y - 22 - pulse * 12;
          ctx.beginPath();
          ctx.moveTo(b.x + b.w / 2, ay + 12); ctx.lineTo(b.x + b.w / 2 - 14, ay - 5); ctx.lineTo(b.x + b.w / 2 + 14, ay - 5);
          ctx.closePath();
          ctx.fillStyle = '#ffd43b'; ctx.fill(); ctx.strokeStyle = P.outline; ctx.lineWidth = 3; ctx.stroke();
        }
      }
      rr(b.x + 4, b.y + 7, b.w, b.h, 22, P.panelShadow);
      rr(b.x, b.y, b.w, b.h, 22, active ? '#fff3bf' : P.panel, P.outline, active ? 5 : 3);
      drawAmbulanceIcon(it[0], b.x + 46, b.y + b.h / 2 + 2, 0.85);
      label(it[1], b.x + 126, b.y + b.h / 2 + 1, 22, P.outline);
      if (active) star(b.x + b.w - 18, b.y + 18, 11, '#ffd43b');
    });
  }

  function drawAmbulanceBackdrop(lv) {
    // Спокойная сцена по локации (панель справа от машины)
    const ground = 562;
    rr(620, 280, 620, ground - 280, 14, 'rgba(255,255,255,0.35)', 'rgba(51,65,85,0.12)', 2);
    if (lv.place === 'Палата') {
      // Светлая палата: окно, крестик на стене, пол
      rr(634, 294, 592, 254, 10, 'rgba(224,247,250,0.75)');
      rr(660, 312, 132, 102, 8, lin(0, 312, 0, 414, [[0, '#cfefff'], [1, '#e7f5ff']]), '#74c0fc', 4);
      ctx.strokeStyle = '#74c0fc'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(726, 312); ctx.lineTo(726, 414); ctx.moveTo(660, 363); ctx.lineTo(792, 363); ctx.stroke();
      circle(694, 338, 10, '#ffe066');
      // красный крестик на стене
      circle(1112, 344, 30, '#ffffff', '#ff8787', 3);
      rr(1106, 326, 12, 36, 3, '#e03131'); rr(1094, 338, 36, 12, 3, '#e03131');
      // пол
      ctx.fillStyle = '#d3f9d8'; ctx.fillRect(634, 548, 592, 12);
    } else if (lv.place === 'Комната') {
      rr(660, 300, 140, 110, 8, '#cfefff', P.outline, 4);
      ctx.strokeStyle = P.outline; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(730, 300); ctx.lineTo(730, 410); ctx.moveTo(660, 355); ctx.lineTo(800, 355); ctx.stroke();
      rr(1086, 404, 136, 156, 6, '#ffd8a8', P.outline, 3);
      rr(1096, 424, 116, 40, 4, '#ff8787', P.outline, 2);
      rr(1096, 482, 116, 40, 4, '#74c0fc', P.outline, 2);
      ctx.fillStyle = '#ffa8a8'; ctx.beginPath(); ctx.ellipse(930, ground, 170, 24, 0, 0, Math.PI * 2); ctx.fill();
    } else if (lv.place === 'Площадка') {
      ctx.beginPath(); ctx.moveTo(672, ground); ctx.lineTo(712, 404); ctx.lineTo(768, ground); ctx.closePath();
      ctx.fillStyle = '#ffd43b'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = P.outline; ctx.stroke();
      rr(658, ground - 12, 126, 12, 4, '#ff8787', P.outline, 2);
      ctx.strokeStyle = '#495057'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(1130, 344); ctx.lineTo(1080, ground); ctx.moveTo(1226, 344); ctx.lineTo(1190, ground);
      ctx.moveTo(1090, 344); ctx.lineTo(1246, 344); ctx.stroke();
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(1124, 344); ctx.lineTo(1124, 446); ctx.moveTo(1210, 344); ctx.lineTo(1210, 446); ctx.stroke();
      rr(1104, 446, 128, 12, 5, '#4dabf7', P.outline, 2);
    } else if (lv.place === 'Сад') {
      for (let i = 0; i < 4; i++) {
        const fx = 690 + i * 160;
        ctx.strokeStyle = '#2f9e44'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(fx, ground); ctx.lineTo(fx, ground - 64); ctx.stroke();
        for (let k = 0; k < 5; k++) {
          const a2 = k * Math.PI * 2 / 5;
          circle(fx + Math.cos(a2) * 13, ground - 66 + Math.sin(a2) * 13, 10, '#ff8787');
        }
        circle(fx, ground - 66, 9, '#ffe066');
      }
      rr(640, 366, 580, 10, 4, '#c39e8e', P.outline, 2);
      for (let x = 660; x < 1220; x += 60) rr(x, 366, 10, 196, 3, '#d9b99b');
    } else {
      // Парк: скамейка и деревья
      drawTree(700, ground, 0.85);
      drawTree(1206, ground, 0.85);
      rr(1052, 476, 140, 16, 5, '#c39e8e', P.outline, 3);
      rr(1052, 500, 140, 16, 5, '#c39e8e', P.outline, 3);
      rr(1066, 492, 12, 70, 3, '#495057'); rr(1166, 492, 12, 70, 3, '#495057');
    }
    ctx.fillStyle = P.grass; ctx.fillRect(620, ground, 620, 12);
  }

  function drawAmbulanceTimer() {
    const x = 70, y = 36, w = 560, h = 50;
    const T = ambLevel().time;
    const elapsed = G.infiniteTime ? 0 : Math.min(T, T - G.timeLeft);
    const frac = elapsed / T;
    circle(x - 30, y + h / 2, 24, '#ffffff', P.outline, 3);
    ctx.strokeStyle = P.outline; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 30, y + h / 2); ctx.lineTo(x - 30, y + h / 2 - 12); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 30, y + h / 2); ctx.lineTo(x - 22, y + h / 2 + 4); ctx.stroke();
    label('Пациент ' + (G.ambulance.patientIdx + 1) + ' из ' + C.AMBULANCE.patientsPerStage + ' · вылечи!',
      x + w / 2, y - 17, 17, '#1864ab');
    ctx.save();
    rr(x, y, w, h, 22, '#ffffff', P.outline, 3); ctx.clip();
    ctx.fillStyle = '#8ce99a'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.68)'; ctx.fillRect(x, y, w * frac, h);
    ctx.restore();
    // красный крестик в начале шкалы
    rr(x + 32, y + h / 2 - 12, 8, 24, 2, '#e03131');
    rr(x + 24, y + h / 2 - 4, 24, 8, 2, '#e03131');
    circle(x + w * frac, y + h / 2, 12, '#ffffff', P.outline, 3);
    label(G.infiniteTime ? '∞' : Math.ceil(G.timeLeft) + ' с', x + w - 42, y + h / 2 + 1, 20, P.outline);
  }

  function drawAmbulancePhoto() {
    const stage = ambStage(), a = G.ambulance;
    // На фото — те, кого вылечили правильно
    const healed = a.results.filter(function (r) { return r.ok; }).map(function (r) { return stage[r.kidIdx]; });
    const okCount = healed.length, total = C.AMBULANCE.patientsPerStage;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
    ctx.fillRect(0, 0, C.VW, C.VH);
    const x = 450, y = 105, w = 380, h = 440;
    ctx.save(); ctx.translate(640, y + h / 2); ctx.rotate(-0.035); ctx.translate(-640, -(y + h / 2));
    rr(x + 8, y + 12, w, h, 14, P.panelShadow);
    rr(x, y, w, h, 14, '#ffffff', P.outline, 4);
    const px = x + 20, py = y + 20, pw = w - 40, ph = 276;
    rr(px, py, pw, ph, 8, '#cfefff', '#dee2e6', 2);
    ctx.save(); ctx.beginPath(); ctx.rect(px + 2, py + 2, pw - 4, ph - 4); ctx.clip();
    ctx.fillStyle = lin(0, py, 0, py + ph, [[0, '#8fd8ff'], [0.6, '#cfefff'], [1, '#cfefff']]);
    ctx.fillRect(px, py, pw, ph);
    circle(px + 46, py + 40, 22, '#ffe066');
    circle(px + 282, py + 50, 16, '#ffffff'); circle(px + 302, py + 50, 20, '#ffffff');
    rr(px, py + ph - 70, pw, 70, 0, '#8fd668');
    rr(px, py + ph - 70, pw, 8, 0, 'rgba(255,255,255,0.3)');
    // цветочки на травке
    for (let i = 0; i < 6; i++) {
      const fx = px + 22 + i * 58, fy = py + ph - 16 - (i % 2) * 9;
      circle(fx, fy, 4.5, i % 2 ? '#ffd43b' : '#ff8fab');
      circle(fx, fy, 1.8, '#fff9db');
    }
    const cx = x + w / 2;
    // открытка «Спасибо!» на травке слева (за ребятами)
    ctx.save(); ctx.translate(x + 66, y + 270); ctx.rotate(-0.1);
    rr(-38, -23, 76, 46, 6, '#fff9db', '#e67700', 3);
    label('Спасибо!', 0, 0, 15, '#e8590c');
    ctx.restore();
    // счастливые вылеченные ребята
    const n = Math.max(1, healed.length);
    const step = n >= 5 ? 44 : n === 4 ? 54 : 64;
    const kidScale = n >= 5 ? 0.86 : n === 4 ? 0.9 : 0.92;
    const startX = cx - (n - 1) * step / 2;
    let lastHandX = cx + 30, lastHandY = y + 200;
    healed.forEach(function (c, i) {
      const jx = startX + i * step;
      const jmp = Math.abs(Math.sin(G.totalTime * 5 + i * 1.1)) * 9;
      drawCharacter(c.character, jx, y + 240 - jmp, kidScale, 'happy');
      lastHandX = jx + 36 * kidScale; lastHandY = y + 240 - jmp - 26 * kidScale;
    });
    // шарик с сердечком у правого края (ниточка — к руке последнего ребёнка)
    const bx = x + w - 50, by = y + 82;
    ctx.strokeStyle = '#64748b'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(bx - 2, by + 28);
    ctx.quadraticCurveTo(bx - 6, by + 70, lastHandX, lastHandY); ctx.stroke();
    circle(bx, by, 26, '#ff6b6b', '#c92a2a', 3);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    const hs = 8.5;
    ctx.moveTo(bx, by + hs * 0.9);
    ctx.bezierCurveTo(bx - hs * 1.6, by - hs * 0.2, bx - hs * 1.0, by - hs * 1.3, bx, by - hs * 0.4);
    ctx.bezierCurveTo(bx + hs * 1.0, by - hs * 1.3, bx + hs * 1.6, by - hs * 0.2, bx, by + hs * 0.9);
    ctx.fill();
    circle(bx - 9, by - 11, 4, 'rgba(255,255,255,0.6)');
    ctx.restore();
    label('Ура! Этап пройден!', x + w / 2, y + 334, 30, '#2b8a3e');
    label('Вылечено ' + okCount + ' из ' + total, x + w / 2, y + 384, 26, P.outline);
    ctx.restore();
    const b = C.NEXT_BUTTON;
    rr(b.x + 5, b.y + 8, b.w, b.h, 24, P.panelShadow);
    rr(b.x, b.y, b.w, b.h, 24, '#ffd43b', P.outline, 4);
    label(G.levelIndex >= C.AMBULANCE.stages.length - 1 ? 'Все этапы готовы!' : 'К следующему этапу →', b.x + b.w / 2, b.y + b.h / 2, 28, P.outline);
  }

  function drawAmbulanceScene() {
    const lv = ambLevel();
    const a = G.ambulance, A = C.AMBULANCE;
    drawAmbulanceBackdrop(lv);

    const treatedNow = a.treated && a.treatOk && a.treatT >= 0.3;
    const mood = a.treated ? (a.treatOk ? (treatedNow ? 'happy' : 'surprised') : 'sad') : 'sad';
    const jump = (treatedNow && G.state === 'PLAY') ? Math.abs(Math.sin((a.treatT - 0.3) * 9)) * 8 : 0;
    if (lv.place === 'Палата') {
      drawWardPatient(lv, mood, treatedNow, { shake: a.shake });
    } else {
      drawPatient(lv, A.charX, A.charY - jump, A.charScale, mood, treatedNow,
        { shake: a.shake, groundY: A.charY + 48 * A.charScale });
    }
    drawAmbulanceTreatment(lv, a);

    drawAmbulanceCar(G.state === 'DRIVE' ? G.driveX : A.stopX, 596, G.state === 'DRIVE' || G.state === 'PLAY');
    drawParticles();
    drawAmbulanceResults();

    if (G.state === 'PLAY' || G.state === 'DRIVE') {
      drawAmbulanceTimer();
      drawProgressDots();
      label(lv.name + ': ' + lv.problem, 640, 136, 27, '#495057');
      let hintText;
      if (!a.treated) {
        if (!G.tool) hintText = 'Выбери лечение: укол или повязка!';
        else hintText = G.tool === 'shot' ? 'Тапни пациента — сделать укол!' : 'Тапни пациента — наложить повязку!';
      } else if (a.treatOk) {
        hintText = lv.cure === 'shot' ? 'Укольчик помогает!' : 'Повязка наложена!';
      } else {
        hintText = 'Не помогло! Идём к следующему...';
      }
      label(hintText, 640, 171, 31, P.outline);
      drawAmbulanceTools();
      drawToast(210);
    }
    if (G.state === 'SUCCESS') drawAmbulancePhoto();
    if (G.state === 'FAIL') drawFail();
    if (G.state === 'FINALE') drawFinale();
  }

  // ---------- Отрисовка мусоровоза ----------

  // Половина высоты предмета (от основания до центра) — для наведения и анимаций.
  const TRASH_H = {
    bag: 40, bottle: 40, box: 32, umbrella: 46, backpack: 36, juice: 36,
    candy: 15, apple: 20, paper: 17, jar: 22, wrapper: 15, newspaper: 15, pinecone: 20,
  };

  function trashCenter(it) {
    return { x: it.x, y: it.y - (TRASH_H[it.type] || 20) * it.s };
  }

  function drawLeaf(cx, cy, s, fill, rot) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot == null ? -0.6 : rot); ctx.scale(s, s);
    ctx.beginPath();
    ctx.moveTo(-20, 0);
    ctx.quadraticCurveTo(-6, -20, 20, -5);
    ctx.quadraticCurveTo(6, 18, -20, 0);
    ctx.closePath();
    ctx.fillStyle = fill || '#2f9e44'; ctx.fill();
    ctx.strokeStyle = '#1b4332'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-17, 0); ctx.quadraticCurveTo(0, -3, 15, -4);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.stroke();
    ctx.restore();
  }

  function drawPine(x, y, s) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    rr(-7, -18, 14, 22, 3, '#8a5a2b', P.outline, 2.5);
    [[-30, 40], [-56, 34], [-82, 26]].forEach(function (t) {
      ctx.beginPath();
      ctx.moveTo(0, t[0] - 26); ctx.lineTo(t[1], t[0] + 14); ctx.lineTo(-t[1], t[0] + 14); ctx.closePath();
      ctx.fillStyle = '#2f9e44'; ctx.fill();
      ctx.strokeStyle = '#1b4332'; ctx.lineWidth = 3; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, t[0] - 18); ctx.lineTo(t[1] - 12, t[0] + 6); ctx.lineTo(-t[1] + 12, t[0] + 6); ctx.closePath();
      ctx.fillStyle = '#40c057'; ctx.fill();
    });
    ctx.restore();
  }

  function drawFly(x, y, phase) {
    const wing = Math.abs(Math.sin(G.totalTime * 38 + phase));
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.ellipse(-6, -3 - wing * 4, 8, 4.5, -0.55, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(6, -3 - wing * 4, 8, 4.5, 0.55, 0, Math.PI * 2); ctx.fill();
    circle(0, 0, 5.5, '#343a40', '#111827', 1.5);
    circle(-2, -1.5, 1.6, '#ffffff');
    circle(2, -1.5, 1.6, '#ffffff');
    circle(0, 2, 1.1, '#111827');
    ctx.restore();
  }

  function drawTrashItem(type, cx, cy, s, rot) {
    ctx.save(); ctx.translate(cx, cy); if (rot) ctx.rotate(rot); ctx.scale(s, s);
    const O = P.outline;
    if (type === 'bag') {
      ctx.beginPath(); ctx.moveTo(-12, -30);
      ctx.bezierCurveTo(-42, -24, -38, 26, -18, 36);
      ctx.bezierCurveTo(-6, 42, 8, 42, 20, 36);
      ctx.bezierCurveTo(40, 24, 38, -24, 12, -30);
      ctx.closePath();
      ctx.fillStyle = lin(-30, -30, 30, 40, [[0, '#4b5563'], [0.5, '#2b3440'], [1, '#161d26']]);
      ctx.fill(); ctx.lineWidth = 3.5; ctx.strokeStyle = O; ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-22, -10); ctx.quadraticCurveTo(-28, 8, -20, 24); ctx.stroke();
      ctx.fillStyle = '#343a40'; ctx.strokeStyle = O; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-10, -28); ctx.lineTo(-22, -44); ctx.lineTo(-2, -36); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(10, -28); ctx.lineTo(22, -44); ctx.lineTo(2, -36); ctx.closePath(); ctx.fill(); ctx.stroke();
      rr(-10, -34, 20, 10, 4, '#495057', O, 2.5);
    } else if (type === 'bottle') {
      rr(-17, -4, 34, 44, 10, lin(-17, -4, 17, 40, [[0, '#e7f5ff'], [0.5, '#a5d8ff'], [1, '#74c0fc']]), '#1c7ed6', 3);
      rr(-8, -24, 16, 22, 5, lin(-8, -24, 8, -2, [[0, '#e7f5ff'], [1, '#a5d8ff']]), '#1c7ed6', 2.5);
      rr(-10, -36, 20, 12, 4, '#339af0', '#1864ab', 2.5);
      rr(-17, 8, 34, 18, 3, '#ffd43b', '#e67700', 2.5);
      star(0, 17, 7, '#f59f00');
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-10, 2); ctx.lineTo(-10, 34); ctx.stroke();
      ctx.strokeStyle = 'rgba(28,126,214,0.4)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-15, -1); ctx.lineTo(15, -1); ctx.moveTo(-15, 40); ctx.lineTo(15, 40); ctx.stroke();
    } else if (type === 'box') {
      ctx.beginPath(); ctx.moveTo(-36, -22); ctx.lineTo(-26, -40); ctx.lineTo(-2, -40); ctx.lineTo(-10, -22); ctx.closePath();
      ctx.fillStyle = '#d9a066'; ctx.fill(); ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(36, -22); ctx.lineTo(26, -40); ctx.lineTo(2, -40); ctx.lineTo(10, -22); ctx.closePath(); ctx.fill(); ctx.stroke();
      rr(-36, -22, 72, 48, 5, lin(0, -22, 0, 26, [[0, '#e8b57a'], [1, '#c98f4e']]), '#8a5a2b', 3);
      rr(-7, -22, 14, 48, 0, 'rgba(255,243,191,0.72)');
      rr(-36, -8, 72, 8, 0, 'rgba(120,80,40,0.16)');
      ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(20, 14); ctx.moveTo(15, 9); ctx.lineTo(20, 14); ctx.lineTo(25, 9); ctx.stroke();
    } else if (type === 'umbrella') {
      ctx.strokeStyle = O; ctx.lineWidth = 9; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(14, 44); ctx.lineTo(-6, -14); ctx.stroke();
      ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(14, 44); ctx.lineTo(-6, -14); ctx.stroke();
      ctx.save(); ctx.translate(-8, -16); ctx.rotate(-0.28);
      ctx.beginPath(); ctx.arc(0, 0, 44, Math.PI, 0); ctx.closePath();
      ctx.fillStyle = '#ff6b6b'; ctx.fill();
      ctx.save(); ctx.clip();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-30, -44, 13, 44); ctx.fillRect(-4, -44, 13, 44); ctx.fillRect(20, -44, 13, 44);
      ctx.beginPath(); ctx.moveTo(18, -40); ctx.lineTo(30, -20); ctx.lineTo(26, -6); ctx.lineTo(40, -10); ctx.lineTo(46, -44); ctx.closePath();
      ctx.fillStyle = 'rgba(207,239,255,0.95)'; ctx.fill();
      ctx.restore();
      ctx.lineWidth = 3.5; ctx.strokeStyle = O;
      ctx.beginPath(); ctx.arc(0, 0, 44, Math.PI, 0); ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-44, 0); ctx.lineTo(-34, 6); ctx.lineTo(-22, 0); ctx.lineTo(-10, 7); ctx.lineTo(2, 0); ctx.lineTo(14, 8); ctx.lineTo(26, 0); ctx.lineTo(36, 6); ctx.lineTo(44, 0); ctx.stroke();
      circle(0, -46, 5, '#ffd43b', O, 2.5);
      ctx.restore();
      ctx.save(); ctx.translate(34, 36); ctx.rotate(0.4);
      ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(-4, -8); ctx.lineTo(6, -2); ctx.lineTo(16, -6); ctx.lineTo(12, 8); ctx.lineTo(-2, 6); ctx.lineTo(-10, 10); ctx.closePath();
      ctx.fillStyle = '#ff8787'; ctx.fill(); ctx.strokeStyle = O; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.restore();
    } else if (type === 'backpack') {
      ctx.strokeStyle = '#6b4f2a'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-20, -28); ctx.quadraticCurveTo(0, -46, 20, -28); ctx.stroke();
      rr(-28, -28, 56, 60, 16, lin(0, -28, 0, 32, [[0, '#b08a58'], [1, '#8a6538']]), O, 3.5);
      rr(-26, -32, 52, 22, 11, '#7c5e3a', O, 3);
      rr(-6, -16, 12, 10, 3, '#ffd43b', '#b45309', 2);
      rr(-17, 4, 34, 20, 7, '#c9a26c', O, 2.5);
      ctx.strokeStyle = '#6b4f2a'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(-15, 11); ctx.lineTo(15, 11); ctx.stroke();
      rr(10, -8, 14, 12, 2, '#d9a066', O, 2);
      ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(12, -5); ctx.lineTo(22, -5); ctx.moveTo(12, -2); ctx.lineTo(22, -2); ctx.moveTo(12, 1); ctx.lineTo(22, 1); ctx.stroke();
    } else if (type === 'juice') {
      ctx.strokeStyle = '#e03131'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(8, -28); ctx.lineTo(20, -50); ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 7; ctx.setLineDash([4, 6]);
      ctx.beginPath(); ctx.moveTo(8, -28); ctx.lineTo(20, -50); ctx.stroke(); ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(-20, -30); ctx.lineTo(0, -40); ctx.lineTo(20, -30); ctx.closePath();
      ctx.fillStyle = '#ffc078'; ctx.fill(); ctx.strokeStyle = '#b45309'; ctx.lineWidth = 2.5; ctx.stroke();
      rr(-20, -30, 40, 62, 6, lin(0, -30, 0, 32, [[0, '#ffe066'], [1, '#fab005']]), '#b45309', 3.5);
      rr(-20, -18, 40, 6, 0, 'rgba(255,255,255,0.55)');
      circle(0, 4, 14, '#fff3bf', '#e67700', 2.5);
      circle(0, 4, 8, '#ff922b', '#d9480f', 2);
      drawLeaf(8, -4, 0.35, '#2f9e44', -0.7);
    } else if (type === 'candy' || type === 'wrapper') {
      const pink = type === 'candy';
      [-1, 1].forEach(function (d) {
        ctx.beginPath(); ctx.moveTo(d * 14, -7); ctx.lineTo(d * 27, -13); ctx.lineTo(d * 24, 0); ctx.lineTo(d * 27, 13); ctx.lineTo(d * 14, 7); ctx.closePath();
        ctx.fillStyle = pink ? '#ffd43b' : '#ffc078'; ctx.fill(); ctx.strokeStyle = O; ctx.lineWidth = 2.5; ctx.stroke();
      });
      rr(-17, -11, 34, 22, 10, pink ? lin(0, -11, 0, 11, [[0, '#ff8fab'], [1, '#f06595']])
        : lin(0, -10, 0, 10, [[0, '#b197fc'], [1, '#7950f2']]), O, 2.5);
      if (pink) {
        ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(-8, -9); ctx.lineTo(-4, 9); ctx.moveTo(2, -9); ctx.lineTo(6, 9); ctx.stroke();
      } else circle(0, 0, 5, '#ffd43b', '#e67700', 1.5);
    } else if (type === 'apple') {
      ctx.beginPath(); ctx.moveTo(-12, -12); ctx.quadraticCurveTo(-4, 0, -12, 12); ctx.lineTo(12, 12); ctx.quadraticCurveTo(4, 0, 12, -12); ctx.closePath();
      ctx.fillStyle = '#fff3bf'; ctx.fill(); ctx.strokeStyle = '#b45309'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.fillStyle = '#5c3a1a';
      ctx.beginPath(); ctx.ellipse(-3, 0, 2.5, 4, 0.4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(3, 0, 2.5, 4, -0.4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, -12, 17, 8, 0, 0, Math.PI * 2); ctx.fillStyle = '#fa5252'; ctx.fill(); ctx.strokeStyle = '#c92a2a'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, 13, 16, 7, 0, 0, Math.PI * 2); ctx.fillStyle = '#fa5252'; ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#5c3a1a'; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(4, -28); ctx.stroke();
      drawLeaf(13, -25, 0.42, '#51cf66', -0.5);
    } else if (type === 'paper') {
      const pts = [[-22, 2], [-16, -12], [-4, -20], [10, -18], [22, -8], [20, 8], [10, 18], [-8, 20], [-20, 12]];
      ctx.beginPath();
      pts.forEach(function (p, i) { if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); });
      ctx.closePath();
      ctx.fillStyle = lin(-18, -18, 18, 18, [[0, '#ffffff'], [1, '#dee2e6']]); ctx.fill();
      ctx.strokeStyle = '#868e96'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.strokeStyle = 'rgba(134,142,150,0.75)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-9, -9); ctx.lineTo(2, -1); ctx.lineTo(-5, 7); ctx.moveTo(2, -1); ctx.lineTo(12, -7); ctx.stroke();
    } else if (type === 'jar') {
      rr(-15, -16, 30, 34, 5, lin(-15, 0, 15, 0, [[0, '#dee2e6'], [0.5, '#f8f9fa'], [1, '#adb5bd']]), '#495057', 2.5);
      rr(-17, -22, 34, 9, 4, lin(0, -22, 0, -13, [[0, '#f1f3f5'], [1, '#868e96']]), '#495057', 2.5);
      rr(-15, -2, 30, 13, 0, '#ff922b', '#d9480f', 2);
      circle(0, 4.5, 4, '#fff3bf', '#d9480f', 1.5);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-9, -9); ctx.lineTo(-9, 0); ctx.stroke();
    } else if (type === 'newspaper') {
      ctx.save(); ctx.rotate(-0.08);
      rr(-26, -17, 50, 32, 3, '#adb5bd', '#495057', 2.5);
      rr(-24, -15, 48, 30, 3, '#f8f9fa', '#868e96', 2.5);
      rr(-20, -11, 20, 6, 1, '#495057');
      rr(-20, -2, 20, 2.5, 1, '#adb5bd'); rr(-20, 3, 20, 2.5, 1, '#adb5bd'); rr(-20, 8, 14, 2.5, 1, '#adb5bd');
      rr(4, -11, 16, 12, 2, '#74c0fc', '#1c7ed6', 1.5);
      rr(4, 4, 16, 2.5, 1, '#adb5bd'); rr(4, 9, 12, 2.5, 1, '#adb5bd');
      ctx.restore();
    } else if (type === 'pinecone') {
      ctx.beginPath(); ctx.ellipse(0, 0, 16, 22, 0, 0, Math.PI * 2);
      ctx.fillStyle = lin(-14, -18, 14, 20, [[0, '#c08552'], [1, '#8a5a2b']]); ctx.fill();
      ctx.strokeStyle = '#5c3a1a'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.strokeStyle = 'rgba(92,58,26,0.8)'; ctx.lineWidth = 2;
      for (let r = -12; r <= 12; r += 8) {
        for (let c = -8; c <= 8; c += 8) {
          ctx.beginPath(); ctx.arc(c + ((r / 8) % 2 ? 4 : 0) - 2, r, 5, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
        }
      }
      rr(-3, -27, 6, 8, 2, '#5c3a1a');
    }
    ctx.restore();
  }

  function drawGrabIcon(cx, cy, s) {
    ctx.save(); ctx.translate(cx, cy); ctx.scale(s, s);
    circle(0, -34, 8, '#ffd43b', '#b45309', 2.5);
    rr(-4, -30, 8, 16, 3, '#94a3b8', '#475569', 2);
    rr(-20, -17, 40, 21, 8, lin(0, -17, 0, 4, [[0, '#ffe066'], [1, '#f59f00']]), '#b45309', 2.5);
    [-1, 1].forEach(function (d) {
      ctx.beginPath();
      ctx.moveTo(d * 9, 4); ctx.quadraticCurveTo(d * 27, 6, d * 25, 27);
      ctx.quadraticCurveTo(d * 23, 35, d * 13, 33);
      ctx.strokeStyle = '#b45309'; ctx.lineWidth = 7.5; ctx.lineCap = 'round'; ctx.stroke();
      ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 3.8; ctx.stroke();
    });
    circle(0, 2, 4, '#475569');
    ctx.restore();
  }

  function drawBroomIcon(cx, cy, s) {
    ctx.save(); ctx.translate(cx, cy); ctx.scale(s, s); ctx.rotate(0.35);
    rr(-3.5, -34, 7, 46, 3, '#d97706', '#78350f', 2);
    ctx.beginPath(); ctx.moveTo(-8, 8); ctx.lineTo(8, 8); ctx.lineTo(25, 35);
    ctx.quadraticCurveTo(0, 42, -25, 35); ctx.closePath();
    ctx.fillStyle = lin(0, 8, 0, 38, [[0, '#ffe066'], [1, '#fab005']]); ctx.fill();
    ctx.strokeStyle = '#b45309'; ctx.lineWidth = 2.5; ctx.stroke();
    ctx.strokeStyle = 'rgba(180,83,9,0.65)'; ctx.lineWidth = 2;
    [-12, 0, 12].forEach(function (dx) {
      ctx.beginPath(); ctx.moveTo(dx * 0.45, 16); ctx.lineTo(dx * 1.25, 36); ctx.stroke();
    });
    rr(-10, 5, 20, 8, 3, '#e03131', '#7f1d1d', 2);
    ctx.restore();
    // искорки вокруг метёлки
    star(cx - 28 * s, cy - 26 * s, 6 * s, '#ffffff');
    star(cx + 26 * s, cy - 20 * s, 5 * s, '#fff3bf');
    star(cx + 8 * s, cy - 40 * s, 4 * s, '#ffd43b');
  }

  function drawClaw(x, y, open, scale, item, rot) {
    ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
    // штанга-манипулятор
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 13; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -34); ctx.lineTo(0, -176); ctx.stroke();
    ctx.strokeStyle = '#adb5bd'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(0, -34); ctx.lineTo(0, -176); ctx.stroke();
    circle(0, -182, 15, '#ffd43b', P.outline, 3.5);
    circle(0, -182, 5, '#475569');
    // клешни
    [-1, 1].forEach(function (d) {
      ctx.beginPath();
      ctx.moveTo(d * 10, -20);
      ctx.quadraticCurveTo(d * (34 + open * 12), -8, d * (20 + open * 16), 30);
      ctx.quadraticCurveTo(d * (16 + open * 14), 42, d * (4 + open * 6), 38);
      ctx.strokeStyle = '#b45309'; ctx.lineWidth = 11; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 5.5; ctx.stroke();
    });
    if (item) {
      ctx.save(); ctx.translate(0, 26); ctx.rotate(rot || 0);
      drawTrashItem(item.type, 0, 0, item.s * 0.86, 0);
      ctx.restore();
    }
    rr(-24, -36, 48, 22, 9, lin(0, -36, 0, -14, [[0, '#ffe066'], [1, '#f59f00']]), '#b45309', 3.5);
    circle(-12, -25, 3.5, '#b45309'); circle(12, -25, 3.5, '#b45309');
    ctx.restore();
  }

  function drawGarbageTruck(x, groundY, opts) {
    opts = opts || {};
    const press = opts.press || 0;
    const sy = 1 - 0.24 * press;
    const blink = Math.floor(G.totalTime * 5) % 2 === 0;
    ctx.save(); ctx.translate(x, groundY);
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.ellipse(184, 8, 190, 14, 0, 0, Math.PI * 2); ctx.fill();

    // Кузов-бункер (сжимается при «Пресс!»)
    ctx.save();
    ctx.translate(0, -18); ctx.scale(1, sy); ctx.translate(0, 18);
    rr(20, -214, 164, 12, 6, '#2f9e44', P.outline, 3);
    rr(4, -202, 236, 184, 20, lin(0, -202, 0, -18, [[0, '#69db7c'], [0.45, '#40c057'], [1, '#2b8a3e']]), P.outline, 3.5);
    ctx.strokeStyle = 'rgba(255,255,255,0.32)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    [64, 182].forEach(function (xx) {
      ctx.beginPath(); ctx.moveTo(xx, -190); ctx.lineTo(xx, -30); ctx.stroke();
    });
    rr(4, -34, 236, 16, 0, 'rgba(27,67,50,0.35)');
    circle(122, -112, 50, '#ffffff', P.outline, 3.5);
    drawLeaf(122, -112, 1.25, '#2f9e44', -0.55);
    // фонарик-мигалка сзади
    rr(0, -70, 12, 18, 4, '#f43f5e', P.outline, 2.5);
    ctx.restore();

    // Кабина
    ctx.beginPath();
    ctx.moveTo(238, -178); ctx.lineTo(300, -178);
    ctx.quadraticCurveTo(316, -178, 326, -166);
    ctx.lineTo(358, -112); ctx.quadraticCurveTo(368, -100, 368, -88);
    ctx.lineTo(368, -14); ctx.lineTo(238, -14); ctx.closePath();
    ctx.fillStyle = lin(0, -178, 0, -14, [[0, '#8ce99a'], [0.5, '#51cf66'], [1, '#2f9e44']]);
    ctx.fill(); ctx.lineWidth = 3.5; ctx.strokeStyle = P.outline; ctx.stroke();
    if (!opts.press) rr(238, -62, 130, 18, 0, '#ffd43b');
    // окно
    rr(254, -166, 42, 46, 6, lin(0, -166, 0, -120, [[0, '#e8f8ff'], [1, '#74b9e8']]), '#ffffff', 3);
    ctx.beginPath();
    ctx.moveTo(304, -166); ctx.lineTo(314, -166); ctx.lineTo(342, -122); ctx.lineTo(304, -122); ctx.closePath();
    ctx.fillStyle = lin(0, -166, 0, -122, [[0, '#e8f8ff'], [1, '#74b9e8']]); ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    // ручка
    rr(246, -112, 22, 6, 3, '#2b8a3e');
    // мигалка на крыше кабины
    rr(262, -196, 48, 16, 7, '#374151', P.outline, 2.5);
    if (opts.beacon && blink) circle(276, -190, 20, rad(276, -190, 2, 276, -190, 20, [[0, 'rgba(255,212,0,0.7)'], [1, 'rgba(255,212,0,0)']]));
    if (opts.beacon && !blink) circle(296, -190, 20, rad(296, -190, 2, 296, -190, 20, [[0, 'rgba(105,219,124,0.7)'], [1, 'rgba(105,219,124,0)']]));
    circle(276, -190, 7, opts.beacon && blink ? '#ffd43b' : '#8a6d00');
    circle(296, -190, 7, opts.beacon && !blink ? '#69db7c' : '#1e5c33');
    // фара
    circle(358, -34, 8, '#fff3bf', '#b45309', 2);
    drawWheel(70, -6, 34);
    drawWheel(300, -6, 34);
    ctx.restore();
  }

  // Зверёк-помощник: hedgehog | crab | squirrel | bear | dog; mood: sad | brr | point | happy
  function drawHelper(lv, x, y, s, mood, opts) {
    opts = opts || {};
    const kind = lv.helper, body = lv.body, belly = lv.belly, inner = lv.inner, dark = lv.dark;
    const O = P.outline;
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    ctx.beginPath(); ctx.ellipse(0, 2, 46, 9, 0, 0, Math.PI * 2); ctx.fill();
    if (mood === 'brr') ctx.translate(Math.sin(G.totalTime * 42) * 2.2, 0);

    function eyes(yy, spread, r) {
      [-spread, spread].forEach(function (ex, i) {
        if (mood === 'happy') {
          ctx.strokeStyle = O; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(ex, yy + 2, r + 1.5, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
        } else if (mood === 'brr') {
          ctx.strokeStyle = O; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          const d = i === 0 ? 1 : -1;
          ctx.beginPath(); ctx.moveTo(ex - d * 5, yy - 4); ctx.lineTo(ex + d * 4, yy); ctx.lineTo(ex - d * 5, yy + 4); ctx.stroke();
        } else {
          circle(ex, yy, r, O);
          circle(ex - r * 0.3, yy - r * 0.35, r * 0.36, '#ffffff');
          if (mood === 'sad' || mood === 'point') {
            ctx.strokeStyle = O; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
            const d = i === 0 ? 1 : -1;
            ctx.beginPath(); ctx.moveTo(ex - d * (r + 4), yy - r - 5); ctx.lineTo(ex + d * (r - 1), yy - r - 1); ctx.stroke();
          }
        }
      });
    }
    function mouth(yy, w) {
      ctx.strokeStyle = O; ctx.lineWidth = 3; ctx.lineCap = 'round';
      if (mood === 'happy') {
        ctx.beginPath(); ctx.arc(0, yy - 4, w, 0.12 * Math.PI, 0.88 * Math.PI); ctx.stroke();
      } else if (mood === 'brr') {
        ctx.beginPath(); ctx.moveTo(-w, yy); ctx.lineTo(-w * 0.4, yy - 4); ctx.lineTo(0, yy + 1); ctx.lineTo(w * 0.4, yy - 4); ctx.lineTo(w, yy); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.arc(0, yy + w * 0.9, w, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
      }
    }
    function cheeks(yy, dx) {
      circle(-dx, yy, 6, 'rgba(244,114,182,0.42)');
      circle(dx, yy, 6, 'rgba(244,114,182,0.42)');
    }
    function arms(kindMood, len) {
      // лапки-ручки: вверх при радости, к носику при «брр», вниз в покое
      ctx.lineCap = 'round';
      const modes = kindMood === 'happy' ? [[-36, -40], [36, -40]]
        : kindMood === 'brr' ? [[-30, -66], [30, -8]] : [[-36, -10], [36, -10]];
      modes.forEach(function (m, i) {
        ctx.strokeStyle = O; ctx.lineWidth = 13;
        ctx.beginPath(); ctx.moveTo(i ? 30 : -30, -34); ctx.lineTo(m[0], m[1]); ctx.stroke();
        ctx.strokeStyle = body; ctx.lineWidth = 8;
        ctx.beginPath(); ctx.moveTo(i ? 30 : -30, -34); ctx.lineTo(m[0], m[1]); ctx.stroke();
        circle(m[0], m[1], 7, body, O, 2.5);
      });
    }

    if (kind === 'hedgehog') {
      // иголки
      ctx.fillStyle = dark; ctx.strokeStyle = O; ctx.lineWidth = 2.5; ctx.lineJoin = 'round';
      for (let i = 0; i < 12; i++) {
        const a = Math.PI * 1.02 + i * (Math.PI * 0.96 / 11);
        const bx = Math.cos(a) * 34, by = -44 + Math.sin(a) * 28;
        const tx = Math.cos(a) * 62, ty = -44 + Math.sin(a) * 54;
        const px = -Math.sin(a) * 12, py = Math.cos(a) * 12;
        ctx.beginPath();
        ctx.moveTo(bx + px, by + py); ctx.lineTo(tx, ty); ctx.lineTo(bx - px, by - py);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      // лапки
      circle(-20, -6, 10, body, O, 3); circle(20, -6, 10, body, O, 3);
      circle(-20, -4, 5, belly); circle(20, -4, 5, belly);
      // тельце
      ctx.beginPath(); ctx.ellipse(0, -42, 40, 37, 0, 0, Math.PI * 2);
      ctx.fillStyle = body; ctx.fill(); ctx.lineWidth = 3.5; ctx.strokeStyle = O; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, -32, 26, 26, 0, 0, Math.PI * 2); ctx.fillStyle = belly; ctx.fill();
      arms(mood);
      // мордочка
      ctx.beginPath(); ctx.ellipse(0, -64, 27, 22, 0, 0, Math.PI * 2);
      ctx.fillStyle = body; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = O; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, -56, 15, 12, 0, 0, Math.PI * 2); ctx.fillStyle = belly; ctx.fill();
      circle(0, -59, 5.5, '#3f2a1d');
      eyes(-74, 11, 5);
      mouth(-44, 6);
      cheeks(-58, 22);
    } else if (kind === 'bear') {
      circle(-20, -6, 11, body, O, 3); circle(20, -6, 11, body, O, 3);
      circle(-20, -4, 5.5, belly); circle(20, -4, 5.5, belly);
      ctx.beginPath(); ctx.ellipse(0, -36, 38, 38, 0, 0, Math.PI * 2);
      ctx.fillStyle = body; ctx.fill(); ctx.lineWidth = 3.5; ctx.strokeStyle = O; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, -30, 25, 26, 0, 0, Math.PI * 2); ctx.fillStyle = belly; ctx.fill();
      arms(mood);
      circle(-28, -100, 15, body, O, 3); circle(28, -100, 15, body, O, 3);
      circle(-28, -100, 8, inner); circle(28, -100, 8, inner);
      circle(0, -84, 33, body, O, 3.5);
      ctx.beginPath(); ctx.ellipse(0, -71, 18, 14, 0, 0, Math.PI * 2); ctx.fillStyle = belly; ctx.fill();
      circle(0, -76, 5.5, '#3f2a1d');
      eyes(-92, 13, 5);
      mouth(-62, 7);
      cheeks(-76, 25);
    } else if (kind === 'squirrel') {
      // пушистый хвост
      ctx.beginPath();
      ctx.moveTo(-24, -8);
      ctx.bezierCurveTo(-92, -4, -92, -88, -46, -98);
      ctx.bezierCurveTo(-28, -102, -14, -84, -24, -66);
      ctx.bezierCurveTo(-54, -56, -46, -28, -18, -24);
      ctx.closePath();
      ctx.fillStyle = '#f08c42'; ctx.fill(); ctx.lineWidth = 3.5; ctx.strokeStyle = O; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-56, -14); ctx.bezierCurveTo(-76, -30, -74, -72, -46, -86);
      ctx.strokeStyle = inner; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.stroke();
      // ушки
      [-1, 1].forEach(function (d) {
        ctx.beginPath(); ctx.moveTo(d * 8, -102); ctx.lineTo(d * 24, -136); ctx.lineTo(d * 30, -100); ctx.closePath();
        ctx.fillStyle = body; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = O; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(d * 14, -106); ctx.lineTo(d * 23, -124); ctx.lineTo(d * 26, -104); ctx.closePath();
        ctx.fillStyle = inner; ctx.fill();
      });
      circle(-16, -6, 10, body, O, 3); circle(16, -6, 10, body, O, 3);
      circle(-16, -4, 5, belly); circle(16, -4, 5, belly);
      ctx.beginPath(); ctx.ellipse(0, -36, 30, 36, 0, 0, Math.PI * 2);
      ctx.fillStyle = body; ctx.fill(); ctx.lineWidth = 3.5; ctx.strokeStyle = O; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, -30, 19, 26, 0, 0, Math.PI * 2); ctx.fillStyle = belly; ctx.fill();
      arms(mood);
      circle(0, -84, 29, body, O, 3.5);
      ctx.beginPath(); ctx.ellipse(0, -73, 15, 11, 0, 0, Math.PI * 2); ctx.fillStyle = belly; ctx.fill();
      circle(0, -77, 5, '#3f2a1d');
      eyes(-90, 12, 4.8);
      mouth(-64, 6.5);
      cheeks(-74, 22);
    } else if (kind === 'dog') {
      // хвостик
      const wag = Math.sin(G.totalTime * (mood === 'happy' ? 14 : 5)) * 8;
      ctx.strokeStyle = O; ctx.lineWidth = 13; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(28, -30); ctx.quadraticCurveTo(52, -40, 50 + wag, -62); ctx.stroke();
      ctx.strokeStyle = body; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(28, -30); ctx.quadraticCurveTo(52, -40, 50 + wag, -62); ctx.stroke();
      circle(-16, -6, 10, body, O, 3); circle(16, -6, 10, body, O, 3);
      circle(-16, -4, 5, belly); circle(16, -4, 5, belly);
      ctx.beginPath(); ctx.ellipse(0, -35, 33, 36, 0, 0, Math.PI * 2);
      ctx.fillStyle = body; ctx.fill(); ctx.lineWidth = 3.5; ctx.strokeStyle = O; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, -29, 22, 26, 0, 0, Math.PI * 2); ctx.fillStyle = belly; ctx.fill();
      arms(mood);
      // висячие ушки
      [-1, 1].forEach(function (d) {
        ctx.save(); ctx.translate(d * 29, -88); ctx.rotate(d * 0.28);
        ctx.beginPath(); ctx.ellipse(0, 0, 12, 23, 0, 0, Math.PI * 2);
        ctx.fillStyle = dark; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = O; ctx.stroke();
        ctx.restore();
      });
      circle(0, -86, 31, body, O, 3.5);
      // ошейник
      rr(-19, -62, 38, 9, 4, '#e03131', O, 2);
      circle(0, -53, 6, '#ffd43b', O, 2);
      ctx.beginPath(); ctx.ellipse(0, -72, 17, 13, 0, 0, Math.PI * 2); ctx.fillStyle = belly; ctx.fill();
      ctx.beginPath(); ctx.ellipse(0, -76, 6.5, 5, 0, 0, Math.PI * 2); ctx.fillStyle = '#3f2a1d'; ctx.fill();
      circle(-2, -78, 1.6, 'rgba(255,255,255,0.7)');
      eyes(-94, 12, 4.8);
      mouth(-63, 6.5);
      cheeks(-78, 0);
    } else if (kind === 'crab') {
      // ножки
      ctx.strokeStyle = '#c92a2a'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      [-1, 1].forEach(function (d) {
        [[-30, -6], [-32, 6], [-28, 16]].forEach(function (l) {
          ctx.beginPath(); ctx.moveTo(d * 26, -30); ctx.lineTo(d * 58, l[1] + 6); ctx.stroke();
        });
      });
      // тело
      ctx.beginPath(); ctx.ellipse(0, -36, 36, 29, 0, 0, Math.PI * 2);
      ctx.fillStyle = lin(0, -64, 0, -8, [[0, '#ff8a66'], [1, '#f03e3e']]); ctx.fill();
      ctx.lineWidth = 3.5; ctx.strokeStyle = O; ctx.stroke();
      ctx.beginPath(); ctx.ellipse(0, -30, 22, 16, 0, 0, Math.PI * 2); ctx.fillStyle = belly; ctx.fill();
      // глазки на стебельках
      [-1, 1].forEach(function (d) {
        ctx.strokeStyle = O; ctx.lineWidth = 8; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(d * 12, -60); ctx.lineTo(d * 15, -84); ctx.stroke();
        ctx.strokeStyle = '#f03e3e'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(d * 12, -60); ctx.lineTo(d * 15, -84); ctx.stroke();
        circle(d * 15, -88, 10, '#ffffff', O, 2.8);
        if (mood === 'happy') { ctx.strokeStyle = O; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(d * 15, -86, 4, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke(); }
        else if (mood === 'brr') { ctx.strokeStyle = O; ctx.lineWidth = 2.8; ctx.beginPath(); ctx.moveTo(d * 15 - 4, -89); ctx.lineTo(d * 15 + 4, -87); ctx.moveTo(d * 15 + 4, -89); ctx.lineTo(d * 15 - 4, -87); ctx.stroke(); }
        else circle(d * 15 + (mood === 'sad' ? 0 : -1), -86, 3.8, O);
      });
      // клешни-ручки
      const clawY = mood === 'happy' ? -74 : mood === 'brr' ? -58 : -40;
      [-1, 1].forEach(function (d) {
        if (mood === 'brr' && d === -1) return; // одной клешнёй прикрывает носик
        ctx.strokeStyle = O; ctx.lineWidth = 12;
        ctx.beginPath(); ctx.moveTo(d * 30, -38); ctx.quadraticCurveTo(d * 52, -40, d * 56, clawY); ctx.stroke();
        ctx.strokeStyle = '#ff8a66'; ctx.lineWidth = 7;
        ctx.beginPath(); ctx.moveTo(d * 30, -38); ctx.quadraticCurveTo(d * 52, -40, d * 56, clawY); ctx.stroke();
        ctx.save(); ctx.translate(d * 56, clawY - 8); ctx.rotate(d * (mood === 'happy' ? -0.4 : 0.25));
        ctx.beginPath(); ctx.ellipse(0, 0, 14, 17, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#ff7a55'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = O; ctx.stroke();
        // выемка клешни
        ctx.beginPath(); ctx.moveTo(0, 16); ctx.lineTo(-6, 5); ctx.lineTo(6, 5); ctx.closePath();
        ctx.fillStyle = belly; ctx.fill();
        ctx.restore();
      });
      if (mood === 'brr') circle(-13, -48, 8, '#ff7a55', O, 2.5);
      mouth(-30, 7);
      cheeks(-34, 25);
    }

    if (mood === 'point') {
      // зверёк показывает пальчиком на оставшийся фантик
      ctx.strokeStyle = O; ctx.lineWidth = 13; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-26, -56); ctx.lineTo(-76, -64); ctx.stroke();
      ctx.strokeStyle = body; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(-26, -56); ctx.lineTo(-76, -64); ctx.stroke();
      circle(-80, -65, 8, body, O, 2.5);
    }

    if (opts.broom) {
      // метёлка в лапках (для строгого экрана «Попробовать ещё раз»)
      ctx.save(); ctx.translate(-56, -30); ctx.rotate(-0.22);
      rr(-3.5, -42, 7, 48, 3, '#d97706', '#78350f', 2);
      ctx.beginPath(); ctx.moveTo(-7, 6); ctx.lineTo(7, 6); ctx.lineTo(21, 36); ctx.lineTo(-21, 36); ctx.closePath();
      ctx.fillStyle = lin(0, 6, 0, 36, [[0, '#ffe066'], [1, '#fab005']]); ctx.fill();
      ctx.strokeStyle = '#b45309'; ctx.lineWidth = 2.5; ctx.stroke();
      rr(-9, 4, 18, 8, 3, '#e03131', '#7f1d1d', 2);
      ctx.restore();
    }

    if (opts.balloon) {
      // шарик с листиком
      const sway = Math.sin(G.totalTime * 3) * 4;
      ctx.strokeStyle = '#64748b'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(26, -66); ctx.quadraticCurveTo(44 + sway, -100, 56 + sway, -136); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(56 + sway, -136); ctx.lineTo(50 + sway, -142); ctx.lineTo(62 + sway, -144); ctx.closePath();
      ctx.fillStyle = '#c92a2a'; ctx.fill();
      circle(58 + sway, -170, 28, rad(50 + sway, -178, 3, 58 + sway, -170, 28, [[0, '#ff8787'], [1, '#e03131']]), '#c92a2a', 3);
      circle(48 + sway, -180, 5, 'rgba(255,255,255,0.65)');
      drawLeaf(58 + sway, -170, 0.62, '#b2f2bb', -0.5);
    }
    ctx.restore();
    // искорки радости рядом (для фото)
    if (mood === 'happy' && opts.balloon) {
      star(x - 70 * s + Math.sin(G.totalTime * 4) * 4, y - 100 * s, 6 * s, '#ffd43b');
      star(x + 78 * s, y - 92 * s + Math.cos(G.totalTime * 4) * 4, 5 * s, '#ffffff');
    }
  }

  function drawGarbageBackdrop(lv) {
    const GY = 562, place = lv.place;
    // Пологий холм-лужайка вместо ровной полосы (для парка, площадки и леса)
    const hill = function (color) {
      ctx.beginPath(); ctx.moveTo(0, GY); ctx.lineTo(0, 426);
      ctx.quadraticCurveTo(140, 388, 300, 410);
      ctx.quadraticCurveTo(470, 432, 640, 400);
      ctx.quadraticCurveTo(830, 366, 1010, 404);
      ctx.quadraticCurveTo(1160, 426, 1280, 396);
      ctx.lineTo(1280, GY); ctx.closePath();
      ctx.fillStyle = color; ctx.fill();
    };
    if (place === 'Пляж') {
      const sea = lin(0, 392, 0, 454, [[0, '#74c0fc'], [1, '#4dabf7']]);
      ctx.fillStyle = sea; ctx.fillRect(0, 392, C.VW, 62);
      ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      for (let i = 0; i < 12; i++) {
        const wx = 30 + i * 110 + Math.sin(G.totalTime * 1.4 + i) * 8;
        const wy = 430 + Math.sin(i * 1.7) * 10;
        ctx.beginPath(); ctx.moveTo(wx, wy); ctx.quadraticCurveTo(wx + 14, wy - 7, wx + 28, wy); ctx.quadraticCurveTo(wx + 42, wy + 7, wx + 56, wy); ctx.stroke();
      }
      ctx.fillStyle = '#ffe8a3'; ctx.fillRect(0, 454, C.VW, GY - 454);
      ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.fillRect(0, 452, C.VW, 8);
      ctx.fillStyle = 'rgba(212,160,60,0.32)';
      for (let i = 0; i < 36; i++) {
        const px = (i * 97) % C.VW, py = 472 + (i * 53) % 82;
        ctx.beginPath(); ctx.ellipse(px, py, 4, 2, 0, 0, Math.PI * 2); ctx.fill();
      }
      // ракушка на песке
      ctx.beginPath(); ctx.arc(430, 506, 13, Math.PI, 0); ctx.closePath();
      ctx.fillStyle = '#ffd8a8'; ctx.fill(); ctx.strokeStyle = '#d9480f'; ctx.lineWidth = 2.5; ctx.stroke();
    } else if (place === 'Городская улица') {
      const cols = ['#ffd8a8', '#d0ebff', '#ffc9c9', '#d3f9d8', '#e5dbff'];
      for (let i = 0; i < 7; i++) {
        const bx = 390 + i * 132, bh = 84 + (i % 3) * 26, bw = 112;
        rr(bx, 492 - bh, bw, bh, 6, cols[i % 5], P.outline, 2.5);
        for (let r = 0; r < Math.floor((bh - 8) / 32); r++) {
          for (let c = 0; c < 3; c++) rr(bx + 14 + c * 32, 492 - bh + 12 + r * 32, 20, 20, 3, '#e8f8ff', '#94a3b8', 1.5);
        }
      }
      rr(412, 392, 8, 96, 3, '#495057');
      circle(416, 384, 13, '#ffe066', P.outline, 2.5);
      ctx.fillStyle = '#ced4da'; ctx.fillRect(0, 492, C.VW, GY - 492);
      ctx.strokeStyle = '#adb5bd'; ctx.lineWidth = 2;
      [512, 534, 550].forEach(function (yy) { ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(C.VW, yy); ctx.stroke(); });
      ctx.fillStyle = '#adb5bd'; ctx.fillRect(0, 486, C.VW, 8);
    } else if (place === 'Лес') {
      hill('#3f9b5f');
      for (let i = 0; i < 8; i++) drawPine(430 + i * 112 + (i % 2) * 22, 476 + (i % 2) * 8, 0.9 + (i % 3) * 0.12);
      // грибочки на заднем плане
      [[612, 470], [1012, 474]].forEach(function (m) {
        rr(m[0] - 4, m[1] - 10, 8, 12, 3, '#fff3bf', P.outline, 2);
        ctx.beginPath(); ctx.arc(m[0], m[1] - 10, 12, Math.PI, 0); ctx.closePath();
        ctx.fillStyle = '#ff6b6b'; ctx.fill(); ctx.strokeStyle = P.outline; ctx.lineWidth = 2; ctx.stroke();
        circle(m[0] - 4, m[1] - 16, 2, '#ffffff'); circle(m[0] + 4, m[1] - 14, 2, '#ffffff');
      });
      // светлые травинки
      ctx.strokeStyle = 'rgba(178,242,187,0.55)'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      for (let i = 0; i < 22; i++) {
        const gx = 410 + i * 39, gy = 522 + (i * 17) % 30;
        ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx - 3, gy - 9); ctx.moveTo(gx + 4, gy); ctx.lineTo(gx + 6, gy - 8); ctx.stroke();
      }
    } else if (place === 'Площадка') {
      hill(P.grass);
      // горка на заднем плане
      ctx.beginPath(); ctx.moveTo(430, 500); ctx.lineTo(468, 400); ctx.lineTo(506, 500); ctx.closePath();
      ctx.fillStyle = '#ffd43b'; ctx.fill(); ctx.strokeStyle = P.outline; ctx.lineWidth = 3.5; ctx.stroke();
      rr(470, 396, 60, 12, 5, '#ff8787', P.outline, 2.5);
      ctx.fillStyle = '#ff8787'; ctx.beginPath(); ctx.moveTo(500, 408); ctx.quadraticCurveTo(548, 452, 540, 500); ctx.lineTo(522, 500); ctx.quadraticCurveTo(524, 456, 486, 412); ctx.closePath(); ctx.fill(); ctx.stroke();
      rr(430, 492, 120, 10, 4, '#74c0fc', P.outline, 2);
      // флажки-гирлянда
      ctx.strokeStyle = P.outline; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(700, 404); ctx.quadraticCurveTo(900, 446, 1110, 404); ctx.stroke();
      ['#ff6b6b', '#ffd43b', '#4dabf7', '#69db7c', '#da77f2', '#ffa94d', '#f783ac', '#4dabf7'].forEach(function (col, i) {
        const fx = 720 + i * 50, fy = 412 + Math.sin((i + 0.5) / 8.5 * Math.PI) * 24;
        ctx.beginPath(); ctx.moveTo(fx - 9, fy); ctx.lineTo(fx + 9, fy); ctx.lineTo(fx, fy + 18); ctx.closePath();
        ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = P.outline; ctx.lineWidth = 2; ctx.stroke();
      });
    } else { // Парк
      hill(P.grass);
      // дорожка
      ctx.fillStyle = '#f1e3c8'; ctx.beginPath(); ctx.moveTo(764, 396); ctx.lineTo(896, 396); ctx.lineTo(1060, 562); ctx.lineTo(780, 562); ctx.closePath(); ctx.fill();
      drawTree(448, 474, 0.62); drawTree(704, 462, 0.5); drawTree(1016, 468, 0.58);
      // кустики и цветочки
      [[600, 470, 0.8], [860, 458, 0.7], [1120, 466, 0.85]].forEach(function (b) {
        circle(b[0] - 20 * b[2], b[1], 22 * b[2], '#4aa86a');
        circle(b[0] + 20 * b[2], b[1], 22 * b[2], '#4aa86a');
        circle(b[0], b[1] - 14 * b[2], 26 * b[2], '#40c057', '#1b4332', 2.5);
      });
      for (let i = 0; i < 16; i++) {
        const fx = 418 + i * 46 + (i % 3) * 8, fy = 414 + (i * 23) % 26;
        ctx.strokeStyle = '#2f9e44'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(fx, fy + 12); ctx.lineTo(fx, fy + 2); ctx.stroke();
        circle(fx, fy, 5, i % 2 ? '#ffd43b' : '#ff8fab');
        circle(fx, fy, 2, '#fff9db');
      }
    }
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(0, GY - 4, C.VW, 4);
  }

  function drawGarbageTools() {
    const M = C.GARBAGE, g = G.garbage;
    const pulse = 0.5 + 0.5 * Math.sin(G.hintPulse * (g.askTool > 0 || g.softFail ? 2.2 : 1));
    // Подсказка «нужно выбрать инструмент» подсвечивает ОБА инструмента сразу, а не конкретный.
    // (Если во время мягкого проигрыша выбран неверный инструмент, оба продолжают пульсировать.)
    const needChoice = !g.pressReady && (!G.tool || !!g.softFail);
    const strongChoice = !g.pressReady && (!!g.softFail || (!G.tool && g.askTool > 0));
    [['grab', 'Хваталка'], ['broom', 'Метла']].forEach(function (it) {
      const b = M.toolButtons[it[0]];
      const active = G.tool === it[0];
      if (needChoice) {
        const k = strongChoice ? 1.4 : 1;
        rr(b.x - 8 - pulse * 6 * k, b.y - 8 - pulse * 6 * k, b.w + 16 + pulse * 12 * k, b.h + 16 + pulse * 12 * k, 24,
          null, 'rgba(255,212,59,' + ((strongChoice ? 0.5 : 0.4) + pulse * 0.5) + ')', strongChoice ? 10 : 7);
        if (strongChoice) {
          const ay = b.y - 22 - pulse * 12;
          ctx.beginPath();
          ctx.moveTo(b.x + b.w / 2, ay + 12); ctx.lineTo(b.x + b.w / 2 - 14, ay - 5); ctx.lineTo(b.x + b.w / 2 + 14, ay - 5);
          ctx.closePath();
          ctx.fillStyle = '#ffd43b'; ctx.fill(); ctx.strokeStyle = P.outline; ctx.lineWidth = 3; ctx.stroke();
        }
      }
      rr(b.x + 4, b.y + 7, b.w, b.h, 22, P.panelShadow);
      rr(b.x, b.y, b.w, b.h, 22, active ? '#fff3bf' : P.panel, P.outline, active ? 5 : 3);
      if (it[0] === 'grab') drawGrabIcon(b.x + 46, b.y + b.h / 2 + 2, 0.82);
      else drawBroomIcon(b.x + 46, b.y + b.h / 2 + 2, 0.82);
      label(it[1], b.x + 126, b.y + b.h / 2 + 1, 21, P.outline);
      if (active) star(b.x + b.w - 18, b.y + 18, 11, '#ffd43b');
    });
  }

  function drawGarbageTimer() {
    const x = 70, y = 36, w = 560, h = 50;
    const T = C.GARBAGE.timeForLevel(G.levelIndex);
    const elapsed = G.infiniteTime ? 0 : Math.min(T, T - G.timeLeft);
    const frac = elapsed / T;
    const splitX = x + w * C.RESCUE_FRACTION;
    circle(x - 30, y + h / 2, 24, '#ffffff', P.outline, 3);
    ctx.strokeStyle = P.outline; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 30, y + h / 2); ctx.lineTo(x - 30, y + h / 2 - 12); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 30, y + h / 2); ctx.lineTo(x - 22, y + h / 2 + 4); ctx.stroke();
    label('Большой мусор', x + w * C.RESCUE_FRACTION / 2, y - 17, 17, '#c92a2a');
    label('Мелочь', splitX + w * (1 - C.RESCUE_FRACTION) / 2, y - 17, 17, '#1864ab');
    ctx.save();
    rr(x, y, w, h, 22, '#ffffff', P.outline, 3); ctx.clip();
    ctx.fillStyle = '#ff8787'; ctx.fillRect(x, y, w * C.RESCUE_FRACTION, h);
    ctx.fillStyle = '#74c0fc'; ctx.fillRect(splitX, y, w * (1 - C.RESCUE_FRACTION), h);
    ctx.fillStyle = 'rgba(255,255,255,0.68)'; ctx.fillRect(x, y, w * frac, h);
    ctx.strokeStyle = P.outline; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(splitX, y); ctx.lineTo(splitX, y + h); ctx.stroke();
    ctx.restore();
    // иконки зон
    ctx.save(); ctx.translate(x + 42, y + h / 2 + 4); ctx.scale(0.55, 0.55);
    ctx.fillStyle = '#1f2937'; ctx.beginPath(); ctx.ellipse(0, 0, 26, 28, 0, 0, Math.PI * 2); ctx.fill();
    rr(-9, -36, 18, 12, 4, '#1f2937');
    ctx.restore();
    drawBroomIcon(splitX + 42, y + h / 2 + 2, 0.5);
    circle(x + w * frac, y + h / 2, 12, '#ffffff', P.outline, 3);
    label(G.infiniteTime ? '∞' : Math.ceil(G.timeLeft) + ' с', x + w - 42, y + h / 2 + 1, 20, P.outline);
  }

  function drawGarbagePress() {
    const b = C.GARBAGE.pressBtn, g = G.garbage;
    if (!g.pressReady || g.pressT >= 0) return;
    const blink = 0.5 + 0.5 * Math.sin(G.totalTime * 9);
    const sc = 1 + 0.045 * blink;
    ctx.save(); ctx.translate(b.x + b.w / 2, b.y + b.h / 2); ctx.scale(sc, sc);
    rr(-b.w / 2 - 10 - blink * 6, -b.h / 2 - 10 - blink * 6, b.w + 20 + blink * 12, b.h + 20 + blink * 12, 30,
      null, 'rgba(255,212,59,' + (0.5 + blink * 0.5) + ')', 9);
    rr(-b.w / 2 + 5, -b.h / 2 + 8, b.w, b.h, 24, P.panelShadow);
    rr(-b.w / 2, -b.h / 2, b.w, b.h, 24, lin(0, -b.h / 2, 0, b.h / 2, [[0, '#ffec99'], [1, '#fab005']]), P.outline, 4);
    // стрелки вниз
    ctx.strokeStyle = P.outline; ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    [-1, 0, 1].forEach(function (k) {
      const ax = -92 + k * 0;
      ctx.beginPath(); ctx.moveTo(-96, -16); ctx.lineTo(-96, 16); ctx.moveTo(-108, 4); ctx.lineTo(-96, 16); ctx.lineTo(-84, 4); ctx.stroke();
    });
    label('Пресс!', 18, 2, 38, P.outline);
    ctx.restore();
  }

  function drawGarbagePhoto() {
    const lv = garLevel();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
    ctx.fillRect(0, 0, C.VW, C.VH);
    const x = 450, y = 105, w = 380, h = 440;
    ctx.save(); ctx.translate(640, y + h / 2); ctx.rotate(-0.035); ctx.translate(-640, -(y + h / 2));
    rr(x + 8, y + 12, w, h, 14, P.panelShadow);
    rr(x, y, w, h, 14, '#ffffff', P.outline, 4);
    const px = x + 20, py = y + 20, pw = w - 40, ph = 270;
    rr(px, py, pw, ph, 8, '#cfefff', '#dee2e6', 2);
    ctx.save(); ctx.beginPath(); ctx.rect(px + 2, py + 2, pw - 4, ph - 4); ctx.clip();
    ctx.fillStyle = lin(0, py, 0, py + ph, [[0, '#8fd8ff'], [0.6, '#cfefff'], [1, '#cfefff']]);
    ctx.fillRect(px, py, pw, ph);
    circle(px + 58, py + 46, 24, '#ffe066');
    circle(px + 282, py + 58, 18, '#ffffff'); circle(px + 304, py + 58, 22, '#ffffff');
    const groundCol = lv.place === 'Пляж' ? '#ffe8a3' : lv.place === 'Городская улица' ? '#ced4da' : '#7ed88a';
    rr(px, py + ph - 86, pw, 86, 0, groundCol);
    if (lv.place !== 'Пляж' && lv.place !== 'Городская улица') {
      circle(px + 38, py + ph - 118, 26, '#53b848'); circle(px + 62, py + ph - 104, 20, '#62c553');
      rr(px + 33, py + ph - 104, 10, 30, 3, '#9a5b2c');
    }
    for (let i = 0; i < 6; i++) {
      const fx = px + 26 + i * 58, fy = py + ph - 22 - (i % 2) * 10;
      circle(fx, fy, 5, i % 2 ? '#ffd43b' : '#ff8fab');
      circle(fx, fy, 2, '#fff9db');
    }
    ctx.restore();
    const jump = Math.abs(Math.sin(G.totalTime * 5)) * 12;
    drawHelper(lv, px + pw / 2 - 28, py + ph - 26 - jump, 0.9, 'happy', { balloon: true });
    label('Ура! Чисто!', x + w / 2, y + 332, 36, '#2b8a3e');
    label(lv.name + ' · ' + lv.place, x + w / 2, y + 382, 25, P.outline);
    ctx.restore();

    const b = C.NEXT_BUTTON;
    rr(b.x + 5, b.y + 8, b.w, b.h, 24, P.panelShadow);
    rr(b.x, b.y, b.w, b.h, 24, '#ffd43b', P.outline, 4);
    label(G.levelIndex >= C.GARBAGE.levels.length - 1 ? 'Все локации чистые!' : 'К следующей локации →', b.x + b.w / 2, b.y + b.h / 2, 28, P.outline);
  }

  function drawGarbageScene() {
    const lv = garLevel(), g = G.garbage, M = C.GARBAGE;
    drawGarbageBackdrop(lv);

    // Блёстки на месте убранной мелочи
    g.cleanSpots.forEach(function (sp, i) {
      const k = Math.max(0, 1 - sp.t / 4.5);
      const tw = 0.55 + 0.45 * Math.sin(G.totalTime * 6 + i * 1.7);
      ctx.globalAlpha = k * 0.9;
      circle(sp.x, sp.y - 6, 32, rad(sp.x, sp.y - 6, 2, sp.x, sp.y - 6, 32, [[0, 'rgba(255,255,255,0.7)'], [1, 'rgba(255,255,255,0)']]));
      star(sp.x - 18, sp.y - 16 - tw * 4, 7, '#ffffff');
      star(sp.x + 16, sp.y - 28 + tw * 4, 5, '#fff3bf');
      star(sp.x + 4, sp.y - 46 - tw * 3, 4, '#ffffff');
      ctx.globalAlpha = 1;
    });

    // Мусор с мягким свечением
    const bigLeft = garbageBigLeft(), smallLeft = garbageSmallLeft();
    let pointed = false;
    g.items.forEach(function (it, idx) {
      if (it.removed) return;
      const c = trashCenter(it);
      const cx = c.x + (it.wiggle > 0 ? Math.sin(it.wiggle * 46) * 6 : 0);
      const pulse = 0.5 + 0.5 * Math.sin(G.totalTime * 3.5 + idx * 1.3);
      const r = (it.kind === 'big' ? 92 : 62) * it.s;
      circle(c.x, c.y, r, rad(c.x, c.y, 6, c.x, c.y, r,
        [[0, 'rgba(255,246,170,0.62)'], [0.55, 'rgba(255,240,140,0.28)'], [1, 'rgba(255,240,140,0)']]));
      circle(c.x, c.y, r * 0.68 + pulse * 5, null, 'rgba(255,212,59,' + (0.4 + pulse * 0.45) + ')', 5);
      drawTrashItem(it.type, cx, c.y, it.s, 0);
      // при мягком проигрыше этапа «мелочь» — звёздочка над одним из оставшихся фантиков
      if (g.softFail === 'broom' && it.kind === 'small' && !pointed) {
        pointed = true;
        star(c.x, c.y - r * 0.8 - 12 + Math.sin(G.totalTime * 8) * 5, 13 + pulse * 4, '#ffd43b');
      }
    });

    // Помощник-зверёк
    let mood = 'sad';
    if (g.pressReady || g.pressT >= 0) mood = 'happy';
    else if (g.softFail === 'grab') mood = 'brr';
    else if (g.softFail === 'broom') mood = 'point';
    const jumping = (g.pressReady || g.pressT >= 0) && G.state === 'PLAY';
    const jump = jumping ? Math.abs(Math.sin(G.totalTime * 6)) * 10 : 0;
    drawHelper(lv, M.helperX, M.helperY - jump, M.helperScale, mood);

    // Мультяшные мухи вокруг оставшегося крупного мусора
    if (g.softFail === 'grab' && bigLeft) {
      g.items.forEach(function (it, idx) {
        if (it.removed || it.kind !== 'big') return;
        const c = trashCenter(it);
        for (let k = 0; k < 2; k++) {
          const a = G.totalTime * 4.2 + k * 2.6 + idx;
          const rr0 = 50 + Math.sin(G.totalTime * 3 + k) * 10;
          drawFly(c.x + Math.cos(a) * rr0, c.y - 14 + Math.sin(a * 1.3) * 22, k * 1.7 + idx);
        }
      });
    }

    // Летящая мелочь (вихрь к кузову)
    g.items.forEach(function (it) {
      if (!it.fly) return;
      const p = Math.min(1, it.fly.t / 0.62);
      const h = garbageHopper();
      const e = p * p * (3 - 2 * p);
      const mx = it.fly.x0 + (h.x - it.fly.x0) * 0.25, my = Math.min(it.fly.y0, h.y) - 190;
      let fx = (1 - e) * (1 - e) * it.fly.x0 + 2 * (1 - e) * e * mx + e * e * h.x;
      let fy = (1 - e) * (1 - e) * it.fly.y0 + 2 * (1 - e) * e * my + e * e * h.y;
      const swirl = (1 - e) * p * 46;
      fx += Math.cos(p * 14) * swirl * 0.5;
      fy += Math.sin(p * 14) * swirl * 0.35;
      ctx.globalAlpha = p > 0.82 ? Math.max(0, (1 - p) / 0.18) : 1;
      drawTrashItem(it.type, fx, fy, it.s * (1 - 0.45 * e), -p * 9);
      ctx.globalAlpha = 1;
    });

    // Клешни «Хваталки»
    g.grabs.forEach(function (ga) {
      const it = ga.item, h = garbageHopper();
      const c = trashCenter(it);
      let x = c.x, y, open = 1, scale = 1, alpha = 1, carrying = false, rot = 0;
      if (ga.t < 0.22) {
        const e = ga.t / 0.22;
        y = c.y - 190 * (1 - e * e);
      } else if (ga.t < 0.42) {
        y = c.y;
        open = 1 - Math.min(1, (ga.t - 0.22) / 0.09);
        carrying = true;
      } else {
        const p = Math.min(1, (ga.t - 0.42) / 0.5);
        const e = p * p * (3 - 2 * p);
        const mx = (c.x + h.x) / 2, my = Math.min(c.y, h.y) - 160;
        x = (1 - e) * (1 - e) * c.x + 2 * (1 - e) * e * mx + e * e * h.x;
        y = (1 - e) * (1 - e) * c.y + 2 * (1 - e) * e * my + e * e * h.y;
        open = 0; carrying = true; scale = 1 - 0.5 * e;
        alpha = p > 0.8 ? Math.max(0, (1 - p) / 0.2) : 1;
        rot = e * 5;
      }
      ctx.globalAlpha = alpha;
      drawClaw(x, y, open, scale, carrying ? it : null, rot);
      ctx.globalAlpha = 1;
    });

    // Мусоровоз
    const pressP = g.pressT >= 0 ? Math.min(1, g.pressT / 0.3) : 0;
    drawGarbageTruck(G.state === 'DRIVE' ? G.driveX : M.stopX, M.truckGroundY, {
      beacon: G.state === 'DRIVE' || G.state === 'PLAY',
      press: pressP,
    });

    // Кнопка «Пресс!» на кузове
    drawGarbagePress();
    drawParticles();

    if (G.state === 'PLAY' || G.state === 'DRIVE') {
      drawGarbageTimer();
      drawProgressDots();
      let hint;
      if (bigLeft) {
        hint = G.tool === 'grab' ? 'Хваталкой — по большому мусору!'
          : G.tool === 'broom' ? 'Метла не поднимет большой мусор!'
          : 'Выбери: хваталка или метла!';
      } else if (smallLeft) {
        hint = G.tool === 'broom' ? 'Метлой — по мелкому мусору!'
          : G.tool === 'grab' ? 'Хваталка не берёт мелочь!'
          : 'Выбери: метла или хваталка!';
      } else {
        hint = 'Нажми «Пресс!»';
      }
      label(hint, 640, 150, 32, P.outline);
      drawGarbageTools();
      drawToast(190);
    }
    if (G.state === 'SUCCESS') drawGarbagePhoto();
    if (G.state === 'FAIL') drawFail();
    if (G.state === 'FINALE') drawFinale();
  }

  function drawToolPanel() {
    const pulse = 0.5 + 0.5 * Math.sin(G.hintPulse);
    const hintLadder = !G.hasRescued && !G.ladder.active && G.tool !== 'water';
    const hintWater = G.tool === 'water' || (G.hasRescued && G.tool !== 'ladder');

    [['ladder', 'Лестница'], ['water', 'Вода']].forEach(function (item) {
      const b = C.TOOL_BUTTONS[item[0]];
      const active = G.tool === item[0];
      const hint = item[0] === 'ladder' ? hintLadder : hintWater;
      if (hint) {
        rr(b.x - 8 - pulse * 5, b.y - 8 - pulse * 5, b.w + 16 + pulse * 10, b.h + 16 + pulse * 10, 24,
          null, 'rgba(255,212,59,' + (0.45 + pulse * 0.5) + ')', 7);
      }
      rr(b.x + 4, b.y + 7, b.w, b.h, 22, P.panelShadow);
      rr(b.x, b.y, b.w, b.h, 22, active ? '#fff3bf' : P.panel, P.outline, active ? 5 : 3);
      drawToolIcon(item[0], b.x + 46, b.y + b.h / 2, 0.85);
      label(item[1], b.x + 124, b.y + b.h / 2 + 1, 22, P.outline);
      if (active) star(b.x + b.w - 18, b.y + 18, 11, P.truckYellow);
    });
  }

  function drawTimer() {
    const x = 70, y = 36, w = 560, h = 50;
    const T = level().time;
    const elapsed = G.infiniteTime ? 0 : Math.min(T, T - G.timeLeft);
    const frac = elapsed / T;
    const splitX = x + w * C.RESCUE_FRACTION;

    // Часы слева
    circle(x - 30, y + h / 2, 24, '#ffffff', P.outline, 3);
    ctx.strokeStyle = P.outline; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 30, y + h / 2); ctx.lineTo(x - 30, y + h / 2 - 12); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 30, y + h / 2); ctx.lineTo(x - 22, y + h / 2 + 4); ctx.stroke();

    // Подписи этапов
    label('Спаси', x + w * C.RESCUE_FRACTION / 2, y - 17, 17, '#c92a2a');
    label('Потуши', splitX + (w * (1 - C.RESCUE_FRACTION)) / 2, y - 17, 17, '#1864ab');

    ctx.save();
    rr(x, y, w, h, 22, '#ffffff', P.outline, 3);
    ctx.clip();
    // Первая треть — красная зона спасения, остальное — синяя зона тушения
    ctx.fillStyle = '#ff8787';
    ctx.fillRect(x, y, w * C.RESCUE_FRACTION, h);
    ctx.fillStyle = '#74c0fc';
    ctx.fillRect(splitX, y, w * (1 - C.RESCUE_FRACTION), h);
    // Прошедшее время приглушается, остаток горит ярко
    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.fillRect(x, y, w * frac, h);
    // Граница этапов
    ctx.strokeStyle = P.outline; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(splitX, y); ctx.lineTo(splitX, y + h); ctx.stroke();
    ctx.restore();

    // Иконки зон (векторные, чтобы не зависеть от эмодзи-шрифтов)
    drawToolIcon('ladder', x + w * C.RESCUE_FRACTION / 2 + 18, y + h / 2 + 4, 0.55);
    drawDrop(splitX + w * (1 - C.RESCUE_FRACTION) / 2 + 22, y + h / 2 - 1, 10, '#1c7ed6', '#0b4f8a');
    // Бегунок текущего времени
    const px = x + w * frac;
    circle(px, y + h / 2, 12, '#ffffff', P.outline, 3);
    // Остаток времени (для родителя)
    label(G.infiniteTime ? '∞' : Math.ceil(G.timeLeft) + ' с', x + w - 42, y + h / 2 + 1, 20, P.outline);
  }

  function drawProgressDots() {
    for (let i = 0; i < C.LEVELS.length; i++) {
      const x = 1030 + i * 34;
      circle(x, 24, 12, i <= G.levelIndex ? '#ffd43b' : '#ffffff', P.outline, 2.5);
      if (i < G.levelIndex) star(x, 24, 8, '#f59f00');
    }
  }

  function drawGear() {
    const b = C.GEAR_BUTTON;
    circle(b.x + b.w / 2, b.y + b.h / 2, 24, 'rgba(255,255,255,0.85)', P.outline, 2.5);
    label('⚙', b.x + b.w / 2, b.y + b.h / 2 + 2, 28, P.outline);
  }

  function drawParticles() {
    G.particles.forEach(function (q) {
      ctx.globalAlpha = Math.max(0, q.life / q.max);
      circle(q.x, q.y, q.r, q.color);
    });
    ctx.globalAlpha = 1;
    G.confetti.forEach(function (q) {
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.rot);
      ctx.globalAlpha = Math.min(1, q.life);
      ctx.fillStyle = q.color; ctx.fillRect(-q.size / 2, -q.size / 2, q.size, q.size * 0.7);
      ctx.restore();
    });
    ctx.globalAlpha = 1;
    G.fireworks.forEach(function (fw) {
      const p = fw.t / 1.4;
      ctx.globalAlpha = Math.max(0, 1 - p);
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        const d = p * 110;
        circle(fw.x + Math.cos(a) * d, fw.y + Math.sin(a) * d + p * p * 40, 6 * (1 - p) + 2, fw.color);
      }
    });
    ctx.globalAlpha = 1;
  }

  function carCards() {
    const w = 230, gap = 34, startX = (C.VW - (w * 4 + gap * 3)) / 2;
    return C.CARS.map(function (_, i) { return { x: startX + i * (w + gap), y: 285, w: w, h: 250 }; });
  }

  function drawCarIcon(id, x, y, s, dim) {
    ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
    ctx.globalAlpha = dim ? 0.45 : 1;
    if (id === 'garbage') {
      // Зелёный мусоровоз: бак-кузов с листиком и кабина с мигалкой
      rr(-86, -64, 104, 92, 14, lin(0, -64, 0, 28, [[0, '#69db7c'], [1, '#2b8a3e']]), P.outline, 3.5);
      rr(-76, -54, 8, 70, 4, 'rgba(255,255,255,0.3)');
      rr(-64, -54, 8, 70, 4, 'rgba(255,255,255,0.22)');
      rr(-46, -70, 34, 10, 4, '#2f9e44', P.outline, 2.5);
      circle(-34, -22, 25, '#ffffff', P.outline, 2.5);
      drawLeaf(-34, -22, 0.62, '#2f9e44', -0.55);
      rr(18, -56, 68, 84, 12, lin(0, -56, 0, 28, [[0, '#8ce99a'], [1, '#40c057']]), P.outline, 3.5);
      rr(28, -44, 34, 28, 5, P.glass, '#ffffff', 2.5);
      rr(18, 6, 68, 10, 0, '#ffd43b');
      circle(84, -64, 9, '#ffd43b', P.outline, 2.5);
      rr(28, 8, 16, 12, 3, '#f1f3f5', P.outline, 2);
      drawWheel(-48, 38); drawWheel(52, 38);
      ctx.restore();
      ctx.globalAlpha = 1;
      return;
    }
    let body = '#ef4444', roof = '#ffd43b';
    if (id === 'ambulance') { body = '#ffffff'; roof = '#e03131'; }
    if (id === 'police') { body = '#1e40af'; roof = '#ffffff'; }
    if (id === 'tractor') { body = '#2f9e44'; roof = '#ffd43b'; }
    rr(-85, -22, 170, 54, 12, body, P.outline, 3.5);
    rr(-30, -62, 62, 42, 10, body, P.outline, 3.5);
    rr(-18, -52, 38, 22, 5, P.glass, P.outline, 2);
    if (id === 'fire') {
      rr(-75, -42, 42, 20, 4, P.ladder, P.outline, 2);
      circle(58, -70, 9, '#ff3b30');
    }
    if (id === 'ambulance') {
      rr(-8, -62, 22, 16, 3, roof);
      rr(-26, -16, 10, 32, 2, roof);
      rr(-38, -4, 34, 10, 2, roof);
    }
    if (id === 'police') circle(58, -70, 9, '#3b82f6');
    if (id === 'tractor') rr(40, -90, 10, 30, 3, '#495057');
    rr(-85, 14, 170, 12, 3, roof);
    drawWheel(-48, 38); drawWheel(52, 38);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawCars() {
    label('Выбери машинку!', C.VW / 2, 130, 62, P.outline);
    label('Пожарная спасает · Скорая лечит · Мусоровоз убирает · Полиция ловит злодеев', C.VW / 2, 200, 24, '#495057');
    const cards = carCards();
    C.CARS.forEach(function (car, i) {
      const b = cards[i], shake = !car.available && G.lockedShake > 0 ? Math.sin(G.totalTime * 55) * 6 : 0;
      const bounce = car.available ? Math.sin(G.totalTime * 3) * 4 : 0;
      ctx.save(); ctx.translate(shake, bounce);
      rr(b.x + 5, b.y + 9, b.w, b.h, 24, P.panelShadow);
      rr(b.x, b.y, b.w, b.h, 24, car.available ? '#fffaf0' : '#e9ecef', P.outline, car.available ? 5 : 3);
      drawCarIcon(car.id, b.x + b.w / 2, b.y + 115, 1.0, !car.available);
      label(car.label, b.x + b.w / 2, b.y + 205, 28, car.available ? P.outline : '#868e96');
      if (!car.available) {
        drawLock(b.x + b.w / 2 - 36, b.y + 32);
        label('скоро', b.x + b.w / 2 + 22, b.y + 34, 20, '#868e96');
      } else {
        star(b.x + b.w - 28, b.y + 28, 14, '#ffd43b');
      }
      ctx.restore();
    });
  }

  function drawPhotoCard() {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.32)';
    ctx.fillRect(0, 0, C.VW, C.VH);
    const x = 450, y = 105, w = 380, h = 440;
    ctx.save(); ctx.translate(640, y + h / 2); ctx.rotate(-0.035); ctx.translate(-640, -(y + h / 2));
    rr(x + 8, y + 12, w, h, 14, P.panelShadow);
    rr(x, y, w, h, 14, '#ffffff', P.outline, 4);
    rr(x + 22, y + 22, w - 44, 270, 8, '#cfefff', '#dee2e6', 2);
    // солнышко и облака внутри фото
    circle(x + 90, y + 75, 26, '#ffe066');
    circle(x + 280, y + 80, 20, '#ffffff');
    circle(x + 300, y + 80, 24, '#ffffff');
    rr(x + 22, y + 240, w - 44, 52, 0, '#8fd668');
    drawCharacter(level().character, x + w / 2, y + 205, 1.55, 'happy');
    label('Ура! Спасён!', x + w / 2, y + 332, 36, '#e8590c');
    label(level().character.name, x + w / 2, y + 382, 30, P.outline);
    ctx.restore();

    const b = C.NEXT_BUTTON;
    rr(b.x + 5, b.y + 8, b.w, b.h, 24, P.panelShadow);
    rr(b.x, b.y, b.w, b.h, 24, '#ffd43b', P.outline, 4);
    label(G.levelIndex >= C.LEVELS.length - 1 ? 'Все спасены!' : 'К следующему дому →', b.x + b.w / 2, b.y + b.h / 2, 28, P.outline);
  }

  function drawCharredCharacter(ch, x, y, s) {
    const sooty = {
      skin: '#a69d96', hair: '#3d3835',
      shirt: '#5c5855', pants: '#474341',
      bow: '#6b6560', style: ch.style,
    };
    drawCharacter(sooty, x, y, s, 'sad');
    // копоть и дымок
    circle(x - 18, y - 52 * s, 7 * s, 'rgba(51,65,85,0.55)');
    circle(x + 14, y - 20 * s, 6 * s, 'rgba(51,65,85,0.45)');
    for (let i = 0; i < 3; i++) {
      const t = (G.stateTime * 0.6 + i * 0.33) % 1;
      ctx.globalAlpha = (1 - t) * 0.55;
      circle(x + Math.sin(t * 6 + i) * 18, y - 70 * s - t * 65, 10 + t * 16, P.smoke);
    }
    ctx.globalAlpha = 1;
  }

  function drawFail() {
    ctx.fillStyle = 'rgba(30, 41, 59, 0.62)';
    ctx.fillRect(0, 0, C.VW, C.VH);
    rr(370, 140, 540, 470, 30, '#eef2ff', P.outline, 5);

    if (G.failReason === 'garbage') {
      drawHelper(garLevel(), 640, 360, 1.25, 'sad', { broom: true });
      label('Ой, мусор остался!', 640, 415, 34, '#c92a2a');
      label('Попробуем ещё раз!', 640, 460, 26, '#64748b');
    } else if (G.failReason === 'ambulance') {
      const a = G.ambulance, M = C.AMBULANCE;
      const okCount = a ? a.results.filter(function (r) { return r.ok; }).length : 0;
      const total = M.patientsPerStage;
      const stageDone = a && a.results.length >= total;
      drawPatient(ambStage()[0], 640, 310, 1.25, 'sad', false);
      label(stageDone ? 'Мало правильных ответов!' : 'Ой, не успели помочь!', 640, 405, stageDone ? 30 : 32, '#c92a2a');
      label(stageDone ? 'Верно ' + okCount + ' из ' + total + ', нужно ' + M.minCorrect + '!'
        : 'Верно ' + okCount + ' из ' + total, 640, 442, 24, '#64748b');
      label('Попробуем ещё раз!', 640, 474, 22, '#64748b');
    } else if (G.failReason === 'police' || G.failReason === 'police_none') {
      drawPoliceman(640, 325, 1.55, false);
      label(G.failReason === 'police_none' ? 'Не поймали злодея!' : 'Ой, ошибся!', 640, 415, 34, '#c92a2a');
      label('Попробуем ещё раз!', 640, 460, 26, '#64748b');
    } else if (G.failReason === 'burned') {
      drawCharredCharacter(level().character, 640, 290, 1.45);
      label('Ой, не успели спасти!', 640, 405, 34, '#c92a2a');
      label('Попробуем ещё раз!', 640, 455, 26, '#64748b');
    } else {
      circle(640, 275, 68, '#ffe8cc', P.outline, 4);
      circle(616, 262, 7, P.outline); circle(664, 262, 7, P.outline);
      ctx.strokeStyle = P.outline; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(640, 310, 22, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
      label('Ой, пожар не потушен', 640, 395, 36, P.outline);
      label('Попробуем ещё раз!', 640, 450, 26, '#64748b');
    }

    const b = C.RETRY_BUTTON;
    rr(b.x + 5, b.y + 8, b.w, b.h, 26, P.panelShadow);
    rr(b.x, b.y, b.w, b.h, 26, '#ffd43b', P.outline, 4);
    label('Начать сначала', b.x + b.w / 2, b.y + b.h / 2, 32, P.outline);
  }

  function drawFinale() {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
    ctx.fillRect(0, 0, C.VW, C.VH);
    rr(110, 115, 1060, 470, 32, 'rgba(255,250,240,0.95)', P.outline, 5);
    label(G.mode === 'police' ? 'Все выезды готовы!' : G.mode === 'garbage' ? 'Все 5 локаций чистые!'
      : G.mode === 'ambulance' ? 'Все этапы пройдены!' : 'Все 5 спасены!',
      640, 190, G.mode === 'garbage' ? 48 : 56, '#e8590c');
    if (G.mode === 'garbage') {
      C.GARBAGE.levels.forEach(function (lv, i) {
        drawHelper(lv, 250 + i * 195, 368 + Math.sin(G.totalTime * 5 + i) * 3, 0.95, 'happy');
        star(250 + i * 195, 242, 15, '#ffd43b');
      });
      const tx = -440 + G.stateTime * 300;
      if (tx < 1400) drawGarbageTruck(tx, 566, { beacon: true });
    } else if (G.mode === 'ambulance') {
      C.AMBULANCE.stages.forEach(function (stage, i) {
        drawCharacter(stage[0].character, 250 + i * 195, 366 + Math.sin(G.totalTime * 5 + i) * 3, 1.15, 'happy');
        star(250 + i * 195, 250, 15, '#ffd43b');
      });
      const driveX = 1280 + 380 - G.stateTime * 260;
      if (driveX > -400) drawAmbulanceCar(driveX, 550, true);
    } else if (G.mode === 'police') {
      drawPoliceman(320, 385, 1.5, false);
      C.POLICE.rounds.forEach(function (round, i) {
        const bad = round.filter(function (s) { return s.criminal; })[0] || round[0];
        drawCharacter(bad, 480 + i * 160, 375, 1.15, bad.criminal ? 'sad' : 'happy', bad.criminal);
        star(480 + i * 160, 255, 15, '#ffd43b');
      });
    } else {
      C.LEVELS.forEach(function (lv, i) {
        drawCharacter(lv.character, 250 + i * 195, 355, 1.3, 'happy');
        star(250 + i * 195, 235, 18, '#ffd43b');
      });
    }
    const b = { x: 440, y: 560, w: 400, h: 100 };
    rr(b.x + 5, b.y + 8, b.w, b.h, 24, P.panelShadow);
    rr(b.x, b.y, b.w, b.h, 24, '#ffd43b', P.outline, 4);
    label('Играть ещё', b.x + b.w / 2, b.y + b.h / 2, 32, P.outline);
  }

  function drawToast(y) {
    if (!G.toast) return;
    const font = function (size) { return 'bold ' + size + 'px "Comic Sans MS", "Trebuchet MS", "Segoe UI", sans-serif'; };
    // Плашка подстраивается под длину текста (длинные подсказки не вылезают за края).
    ctx.font = font(27);
    let size = 27;
    let tw = ctx.measureText(G.toast.text).width;
    if (tw > 460) {
      size = Math.max(20, Math.floor(27 * 460 / tw));
      ctx.font = font(size);
      tw = ctx.measureText(G.toast.text).width;
    }
    const w = Math.max(380, Math.ceil(tw) + 56), x = (C.VW - w) / 2;
    y = y || 115;
    ctx.globalAlpha = Math.min(1, G.toast.t * 2);
    rr(x, y, w, 62, 20, '#fff9db', P.outline, 3);
    label(G.toast.text, x + w / 2, y + 31, size, P.outline);
    ctx.globalAlpha = 1;
  }

  function drawParentPanel() {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.fillRect(0, 0, C.VW, C.VH);
    rr(840, 60, 400, 520, 26, '#ffffff', P.outline, 4);
    label('Родителям / тест', 1040, 92, 30, P.outline);
    const b1 = { x: 880, y: 125, w: 320, h: 64 };
    rr(b1.x, b1.y, b1.w, b1.h, 16, FIRE.Audio.isMuted() ? '#ffe3e3' : '#d3f9d8', P.outline, 2);
    label(FIRE.Audio.isMuted() ? 'Звук: выкл' : 'Звук: вкл', b1.x + b1.w / 2, b1.y + 32, 24, P.outline);
    const b2 = { x: 880, y: 205, w: 320, h: 64 };
    rr(b2.x, b2.y, b2.w, b2.h, 16, G.infiniteTime ? '#d0ebff' : '#f1f3f5', P.outline, 2);
    label(G.infiniteTime ? 'Таймер: бесконечный' : 'Таймер: обычный', b2.x + b2.w / 2, b2.y + 32, 21, P.outline);
    label('Перейти к дому:', 1040, 275, 22, '#495057');
    for (let i = 0; i < 5; i++) {
      const b = { x: 880 + (i % 3) * 108, y: 295 + Math.floor(i / 3) * 76, w: 96, h: 62 };
      rr(b.x, b.y, b.w, b.h, 14, i === G.levelIndex ? '#ffd43b' : '#f1f3f5', P.outline, 2);
      label(String(i + 1), b.x + b.w / 2, b.y + 31, 26, P.outline);
    }
    const b3 = { x: 880, y: 465, w: 320, h: 64 };
    rr(b3.x, b3.y, b3.w, b3.h, 16, '#ffe3e3', P.outline, 2);
    label('В меню машин', b3.x + b3.w / 2, b3.y + 32, 24, P.outline);
  }

  function render() {
    ctx.save();
    ctx.fillStyle = '#8fd8ff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);
    // обрезаем по виртуальному экрану
    ctx.beginPath(); ctx.rect(0, 0, C.VW, C.VH); ctx.clip();

    drawBackground();

    if (G.state === 'CARS') {
      drawCars();
    } else if (G.mode === 'police') {
      drawPoliceScene();
    } else if (G.mode === 'ambulance') {
      drawAmbulanceScene();
    } else if (G.mode === 'garbage') {
      drawGarbageScene();
    } else {
      drawHouse(level(), G.state);
      if (G.state !== 'FINALE') drawTruck(truckX(), G.state === 'DRIVE' || G.state === 'PLAY');
      drawLadder();
      drawJets();
      drawParticles();
      if (G.state === 'PLAY' || G.state === 'DRIVE') {
        drawToolPanel();
        drawTimer();
        drawProgressDots();
        drawToast();
      }
      if (G.state === 'SUCCESS') drawPhotoCard();
      if (G.state === 'FAIL') drawFail();
      if (G.state === 'FINALE') drawFinale();
    }
    drawGear();
    if (G.panelOpen) drawParentPanel();
    ctx.restore();
  }

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  canvas.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    onPointer(toVirtual(e.clientX, e.clientY));
  });
  canvas.addEventListener('touchstart', function (e) { e.preventDefault(); }, { passive: false });
  window.addEventListener('keydown', function (e) {
    if (e.key === 'r' || e.key === 'R') levelStart(G.levelIndex);
    if (e.key === 'Escape') G.panelOpen = !G.panelOpen;
  });

  FIRE.debug = G; // для отладки и подгонки баланса
  resize();
  requestAnimationFrame(frame);
})();
