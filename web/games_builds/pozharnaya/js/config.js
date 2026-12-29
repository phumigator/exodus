/* Пожарная машина: конфигурация, палитра и уровни.
 * Все размеры заданы в виртуальных координатах 1280x720.
 */
window.FIRE = window.FIRE || {};

FIRE.VW = 1280;
FIRE.VH = 720;

// Палитру легко поменять целиком под референс пользователя.
FIRE.PALETTE = {
  skyTop: '#3fc3e3',
  skyBottom: '#bdeef8',
  sun: '#ffe066',
  cloud: '#ffffff',
  grass: '#62c481',
  grassDark: '#4aa86a',
  road: '#2f3d4c',
  roadLine: '#ffffff',
  outline: '#334155',
  truckRed: '#e12a1d',
  truckRedDark: '#b71c12',
  truckYellow: '#ffd43b',
  truckLight: '#ffe8cc',
  glass: '#8fd3f4',
  fireOuter: '#ff6b2b',
  fireMid: '#ffb703',
  fireInner: '#fff3a3',
  water: '#38bdf8',
  waterLight: '#cff4ff',
  ladder: '#f59f00',
  ladderDark: '#d97706',
  smoke: '#cbd5e1',
  panel: '#fffaf0',
  panelShadow: 'rgba(51,65,85,0.25)',
  good: '#22c55e',
  bad: '#f43f5e',
};

// Если положить спрайт в assets/truck.png и включить флаг — он заменит векторную машину.
FIRE.USE_TRUCK_SPRITE = false;

// Первая часть бара (доля от общего времени) — дедлайн спасения лестницей.
FIRE.RESCUE_FRACTION = 1 / 3;

// Положение пожарной машины и дома в виртуальных координатах.
FIRE.TRUCK_X = 20;          // машина максимально слева
FIRE.HOUSE = { x: 690, y: 580, w: 555, h: 500 }; // на 50% шире, гораздо выше

// Окна дома: 4 этажа × 3 колонки = 12 окон (индекс = этаж*3 + колонка, сверху вниз).
FIRE.WINDOWS = (function () {
  const cols = [790, 970, 1150];
  const rows = [140, 235, 330, 425];
  const list = [];
  rows.forEach(function (y) {
    cols.forEach(function (x) { list.push({ x: x, y: y, w: 88, h: 72 }); });
  });
  return list;
})();

// 5 домиков и 5 спасаемых персонажей.
FIRE.LEVELS = [
  {
    houseName: 'Красная крыша',
    wall: '#fff1d6', wallDark: '#f5deb3', roof: '#e8590c', roofDark: '#c2410c',
    door: '#b45309',
    character: { name: 'Маша', skin: '#ffd8b1', hair: '#7c3f1d', shirt: '#f472b6', pants: '#60a5fa', bow: '#ec4899', style: 'girl' },
    rescueWindow: 1,   // верхний этаж, среднее окно
    flames: [3, 5, 7],
    time: 75,
  },
  {
    houseName: 'Синий домик',
    wall: '#e0f2fe', wallDark: '#bae6fd', roof: '#2563eb', roofDark: '#1d4ed8',
    door: '#1e40af',
    character: { name: 'Миша', skin: '#ffd0a6', hair: '#3f2a1d', shirt: '#38bdf8', pants: '#334155', cap: '#ef4444', style: 'boy' },
    rescueWindow: 0,
    flames: [2, 4, 8, 10],
    time: 75,
  },
  {
    houseName: 'Жёлтый дом',
    wall: '#fef9c3', wallDark: '#fde68a', roof: '#eab308', roofDark: '#ca8a04',
    door: '#a16207',
    character: { name: 'Аня', skin: '#ffe0bd', hair: '#d97706', shirt: '#a78bfa', pants: '#f59e0b', bow: '#8b5cf6', style: 'curly' },
    rescueWindow: 2,
    flames: [0, 4, 6, 9],
    time: 78,
  },
  {
    houseName: 'Зелёный домик',
    wall: '#dcfce7', wallDark: '#bbf7d0', roof: '#16a34a', roofDark: '#15803d',
    door: '#166534',
    character: { name: 'Тим', skin: '#f7c99e', hair: '#ea580c', shirt: '#fb923c', pants: '#1d4ed8', scarf: '#facc15', style: 'boy' },
    rescueWindow: 3,
    flames: [1, 5, 7, 11],
    time: 78,
  },
  {
    houseName: 'Большой дом',
    wall: '#ffe4e6', wallDark: '#fecdd3', roof: '#be123c', roofDark: '#9f1239',
    door: '#9f1239',
    character: { name: 'Лена', skin: '#ffd8b1', hair: '#4c1d95', shirt: '#34d399', pants: '#fb7185', bow: '#f43f5e', style: 'girl' },
    rescueWindow: 1,
    flames: [0, 2, 4, 8, 10],
    time: 84,
  },
];

// Машины на стартовом экране: пожарная, скорая, полиция и мусоровоз.
FIRE.CARS = [
  { id: 'fire', label: 'Пожарная', available: true },
  { id: 'ambulance', label: 'Скорая', available: true },
  { id: 'police', label: 'Полиция', available: true },
  { id: 'garbage', label: 'Мусоровоз', available: true },
];

// Полицейский патруль: непрерывный поток машин на всё время этапа.
// criminal: true = в машине преступник (нужны наручники), false = добрый житель (отпустить).
FIRE.POLICE = {
  policeStopX: 40,      // куда останавливается патрульная машина (слева)
  officerX: 455,        // где стоит полицейский
  inspectX: 650,        // место остановки проверяемой машины (полоса проверки)
  revealX: 795,         // где выходит персонаж из остановленной машины
  spawnX: 1400,
  spawnGap: 440,        // дистанция между машинами в потоке
  flowSpeed: 130,       // скорость потока (медленно, для 3 лет)
  flowGroundY: 712,     // нижняя полоса движения
  bayGroundY: 638,      // полоса проверки
  hearts: 3,
  minCaught: 1,         // минимум пойманных преступников для победы
  releaseBtn: { x: 310, y: 320, w: 275, h: 112 },
  cuffBtn:    { x: 695, y: 320, w: 275, h: 112 },
  // Общее время этапа = время на тушение пожара того же дома.
  timeForLevel: function (idx) {
    return FIRE.LEVELS[idx].time * (1 - FIRE.RESCUE_FRACTION);
  },
  rounds: [
    [
      { name: 'Маша', criminal: false, color: '#f783ac', skin: '#ffd8b1', hair: '#7c3f1d', shirt: '#f472b6', pants: '#60a5fa', style: 'girl' },
      { name: 'Вор',  criminal: true,  color: '#5c7cfa', skin: '#e8b48a', hair: '#212529', shirt: '#343a40', pants: '#212529', style: 'mask' },
      { name: 'Миша', criminal: false, color: '#4dabf7', skin: '#ffd0a6', hair: '#3f2a1d', shirt: '#38bdf8', pants: '#334155', cap: '#ef4444', style: 'boy' },
    ],
    [
      { name: 'Грабитель', criminal: true,  color: '#7048e8', skin: '#e8b48a', hair: '#1a1b1e', shirt: '#2b2d42', pants: '#1a1b1e', style: 'mask' },
      { name: 'Аня',       criminal: false, color: '#ffd43b', skin: '#ffe0bd', hair: '#d97706', shirt: '#a78bfa', pants: '#f59e0b', bow: '#8b5cf6', style: 'curly' },
      { name: 'Тим',       criminal: false, color: '#69db7c', skin: '#f7c99e', hair: '#ea580c', shirt: '#fb923c', pants: '#1d4ed8', scarf: '#facc15', style: 'boy' },
    ],
    [
      { name: 'Лена',      criminal: false, color: '#ff8787', skin: '#ffd8b1', hair: '#4c1d95', shirt: '#34d399', pants: '#fb7185', bow: '#f43f5e', style: 'girl' },
      { name: 'Хулиган',   criminal: true,  color: '#495057', skin: '#d9a074', hair: '#111827', shirt: '#374151', pants: '#111827', style: 'mask' },
      { name: 'Злодей',    criminal: true,  color: '#862e9c', skin: '#e8b48a', hair: '#212529', shirt: '#212529', pants: '#111827', style: 'mask' },
    ],
    [
      { name: 'Маша',    criminal: false, color: '#f783ac', skin: '#ffd8b1', hair: '#7c3f1d', shirt: '#f472b6', pants: '#60a5fa', style: 'girl' },
      { name: 'Миша',    criminal: false, color: '#4dabf7', skin: '#ffd0a6', hair: '#3f2a1d', shirt: '#38bdf8', pants: '#334155', cap: '#ef4444', style: 'boy' },
      { name: 'Мошенник', criminal: true,  color: '#5c7cfa', skin: '#e8b48a', hair: '#1a1b1e', shirt: '#2b2d42', pants: '#1a1b1e', style: 'mask' },
    ],
    [
      { name: 'Аня',       criminal: false, color: '#ffd43b', skin: '#ffe0bd', hair: '#d97706', shirt: '#a78bfa', pants: '#f59e0b', bow: '#8b5cf6', style: 'curly' },
      { name: 'Грабитель', criminal: true,  color: '#7048e8', skin: '#e8b48a', hair: '#1a1b1e', shirt: '#2b2d42', pants: '#1a1b1e', style: 'mask' },
      { name: 'Лена',      criminal: false, color: '#ff8787', skin: '#ffd8b1', hair: '#4c1d95', shirt: '#34d399', pants: '#fb7185', bow: '#f43f5e', style: 'girl' },
    ],
  ],
};

// Скорая помощь: 5 этапов, в каждом 5 пациентов подряд. Пациенты — люди, у каждого одна болезнь
// и только одно верное лечение: cure 'shot' — укол (в палате под одеялом или температура),
// cure 'bandage' — повязка (перелом или ссадина). Этап пройден, если верно вылечено минимум 3 из 5.
FIRE.AMBULANCE = {
  stopX: 20,
  toolButtons: {
    shot:    { x: 24,  y: 222, w: 180, h: 96 },
    bandage: { x: 220, y: 222, w: 180, h: 96 },
  },
  charX: 930,
  charY: 486,
  charScale: 1.6,
  time: 60,             // время на одного пациента
  patientsPerStage: 5,
  minCorrect: 3,        // сколько верных лечений нужно, чтобы пройти этап
  bonusTime: 30,        // сколько времени возвращается при мягком проигрыше
  strictFail: false,    // true — при выходе времени сразу экран «Попробовать ещё раз»
  // Шаблоны болезней: место, признак, верное лечение и подсказки.
  caseTypes: {
    blanket: {
      place: 'Палата', cond: 'blanket', cure: 'shot',
      problemM: 'лежит в палате под одеялом', problemF: 'лежит в палате под одеялом',
      hintM: 'Он под одеялом — нужен укол!', hintF: 'Она под одеялом — нужен укол!',
    },
    fever: {
      place: 'Комната', cond: 'fever', cure: 'shot',
      problemM: 'у него температура', problemF: 'у неё температура',
      hintM: 'У него температура — нужен укол!', hintF: 'У неё температура — нужен укол!',
    },
    arm: {
      place: 'Площадка', cond: 'arm', cure: 'bandage',
      problemM: 'сломал руку — перелом', problemF: 'сломала руку — перелом',
      hintM: 'У него перелом — нужна повязка!', hintF: 'У неё перелом — нужна повязка!',
    },
    knee: {
      place: 'Сад', cond: 'knee', cure: 'bandage',
      problemM: 'ссадина на коленке', problemF: 'ссадина на коленке',
      hintM: 'Ссадина на коленке — нужна повязка!', hintF: 'Ссадина на коленке — нужна повязка!',
    },
    elbow: {
      place: 'Парк', cond: 'elbow', cure: 'bandage',
      problemM: 'ссадина на локте', problemF: 'ссадина на локте',
      hintM: 'Ссадина на локте — нужна повязка!', hintF: 'Ссадина на локте — нужна повязка!',
    },
  },
  // 5 этапов по 5 пациентов; в этапах 1, 3, 5 — 2 укола и 3 повязки, в этапах 2 и 4 — 3 укола и 2 повязки,
  // чтобы нельзя было пройти этап, всегда выбирая одну и ту же кнопку.
  stages: [
    [ // Этап 1: 2 укола + 3 повязки
      { type: 'blanket', name: 'Миша', dative: 'Мише', style: 'boy', skin: '#ffd0a6', hair: '#3f2a1d', shirt: '#38bdf8', pants: '#334155' },
      { type: 'fever',   name: 'Аня',  dative: 'Ане',  style: 'girl', skin: '#ffe0bd', hair: '#d97706', shirt: '#f472b6', pants: '#60a5fa', bow: '#ec4899' },
      { type: 'arm',     name: 'Тим',  dative: 'Тиму', style: 'boy', skin: '#f7c99e', hair: '#ea580c', shirt: '#fb923c', pants: '#1d4ed8' },
      { type: 'knee',    name: 'Маша', dative: 'Маше', style: 'girl', skin: '#ffd8b1', hair: '#7c3f1d', shirt: '#a78bfa', pants: '#60a5fa', bow: '#ec4899' },
      { type: 'elbow',   name: 'Лена', dative: 'Лене', style: 'girl', skin: '#ffd8b1', hair: '#4c1d95', shirt: '#34d399', pants: '#fb7185', bow: '#f43f5e' },
    ],
    [ // Этап 2: 3 укола + 2 повязки
      { type: 'fever',   name: 'Коля', dative: 'Коле', style: 'boy', skin: '#ffd8b1', hair: '#5c3a1a', shirt: '#74c0fc', pants: '#495057' },
      { type: 'blanket', name: 'Соня', dative: 'Соне', style: 'girl', skin: '#ffe0bd', hair: '#b45309', shirt: '#f783ac', pants: '#5c7cfa', bow: '#ffd43b' },
      { type: 'fever',   name: 'Вера', dative: 'Вере', style: 'curly', skin: '#ffe0bd', hair: '#9a3412', shirt: '#ffd43b', pants: '#748ffc', bow: '#e64980' },
      { type: 'arm',     name: 'Дима', dative: 'Диме', style: 'boy', skin: '#f7c99e', hair: '#1f2937', shirt: '#69db7c', pants: '#334155' },
      { type: 'knee',    name: 'Катя', dative: 'Кате', style: 'girl', skin: '#ffd8b1', hair: '#4c1d95', shirt: '#ff8787', pants: '#339af0', bow: '#ffd43b' },
    ],
    [ // Этап 3: 2 укола + 3 повязки
      { type: 'arm',     name: 'Ваня', dative: 'Ване', style: 'boy', skin: '#f7c99e', hair: '#3f2a1d', shirt: '#4dabf7', pants: '#1f2937' },
      { type: 'knee',    name: 'Нина', dative: 'Нине', style: 'girl', skin: '#ffe0bd', hair: '#7c3f1d', shirt: '#ffa94d', pants: '#748ffc', bow: '#f783ac' },
      { type: 'elbow',   name: 'Лёва', dative: 'Лёве', style: 'boy', skin: '#ffd0a6', hair: '#d97706', shirt: '#38d9a9', pants: '#495057' },
      { type: 'blanket', name: 'Петя', dative: 'Пете', style: 'boy', skin: '#ffd0a6', hair: '#7c3f1d', shirt: '#b197fc', pants: '#495057' },
      { type: 'fever',   name: 'Стёпа', dative: 'Стёпе', style: 'boy', skin: '#ffd8b1', hair: '#1f2937', shirt: '#9775fa', pants: '#334155' },
    ],
    [ // Этап 4: 3 укола + 2 повязки
      { type: 'blanket', name: 'Артём', dative: 'Артёму', style: 'boy', skin: '#f7c99e', hair: '#3f2a1d', shirt: '#69db7c', pants: '#334155' },
      { type: 'fever',   name: 'Лиза', dative: 'Лизе', style: 'curly', skin: '#ffe0bd', hair: '#7c3f1d', shirt: '#ffd43b', pants: '#748ffc', bow: '#ff8787' },
      { type: 'elbow',   name: 'Юля', dative: 'Юле', style: 'curly', skin: '#ffe0bd', hair: '#b45309', shirt: '#63e6be', pants: '#f783ac', bow: '#ffd43b' },
      { type: 'fever',   name: 'Рома', dative: 'Роме', style: 'boy', skin: '#ffd0a6', hair: '#b45309', shirt: '#4dabf7', pants: '#495057' },
      { type: 'arm',     name: 'Гоша', dative: 'Гоше', style: 'boy', skin: '#f7c99e', hair: '#7c3f1d', shirt: '#ffa94d', pants: '#1d4ed8' },
    ],
    [ // Этап 5: 2 укола + 3 повязки
      { type: 'knee',    name: 'Мила', dative: 'Миле', style: 'girl', skin: '#ffe0bd', hair: '#d97706', shirt: '#ff8787', pants: '#5c7cfa', bow: '#ffd43b' },
      { type: 'fever',   name: 'Кира', dative: 'Кире', style: 'girl', skin: '#ffd8b1', hair: '#1f2937', shirt: '#74c0fc', pants: '#f783ac', bow: '#e64980' },
      { type: 'elbow',   name: 'Настя', dative: 'Насте', style: 'girl', skin: '#ffd8b1', hair: '#b45309', shirt: '#ff8787', pants: '#339af0', bow: '#ffd43b' },
      { type: 'blanket', name: 'Вова', dative: 'Вове', style: 'boy', skin: '#ffd0a6', hair: '#ea580c', shirt: '#9775fa', pants: '#1f2937' },
      { type: 'arm',     name: 'Толя', dative: 'Толе', style: 'boy', skin: '#f7c99e', hair: '#1f2937', shirt: '#38d9a9', pants: '#1d4ed8' },
    ],
  ],
};

// Собираем полные описания пациентов из шаблонов болезней.
FIRE.AMBULANCE.stages = FIRE.AMBULANCE.stages.map(function (stage) {
  return stage.map(function (k) {
    const t = FIRE.AMBULANCE.caseTypes[k.type];
    const girl = k.style !== 'boy';
    const character = {
      name: k.name, skin: k.skin, hair: k.hair, shirt: k.shirt, pants: k.pants,
      style: k.style === 'curly' ? 'curly' : (girl ? 'girl' : 'boy'),
    };
    if (k.bow) character.bow = k.bow;
    if (k.cap) character.cap = k.cap;
    return {
      type: k.type, name: k.name, dative: k.dative, place: t.place, cond: t.cond, cure: t.cure,
      problem: girl ? t.problemF : t.problemM,
      hint: girl ? t.hintF : t.hintM,
      character: character, time: FIRE.AMBULANCE.time,
    };
  });
});

// Мусоровоз: 5 локаций, таймер как у пожарной (1/3 — большой мусор, 2/3 — мелочь).
// kind: 'big' — убирается «Хваталкой», 'small' — «Метлой».
FIRE.GARBAGE = {
  stopX: 20,
  truckGroundY: 616,
  toolButtons: {
    grab:  { x: 24,  y: 222, w: 180, h: 96 },
    broom: { x: 220, y: 222, w: 180, h: 96 },
  },
  pressBtn: { x: 46, y: 430, w: 300, h: 90 },  // большая кнопка «Пресс!» на кузове
  helperX: 1195,
  helperY: 556,
  helperScale: 1.0,
  bonusTime: 14,       // бонус времени при мягком проигрыше
  strictFail: false,   // true — строгий экран «Попробовать ещё раз»
  timeForLevel: function (idx) {
    return FIRE.LEVELS[idx].time; // 75 / 75 / 78 / 78 / 84 с
  },
  levels: [
    {
      place: 'Парк',
      helper: 'hedgehog',
      name: 'Ёжик',
      body: '#c99a6b', belly: '#f6e3c8', inner: '#f0b6a0', dark: '#6b4423',
      items: [
        { type: 'bag',    kind: 'big',   x: 520,  y: 538, s: 1.05 },
        { type: 'bottle', kind: 'big',   x: 705,  y: 518, s: 1.0 },
        { type: 'box',    kind: 'big',   x: 895,  y: 540, s: 1.0 },
        { type: 'candy',  kind: 'small', x: 618,  y: 510, s: 1.0 },
        { type: 'apple',  kind: 'small', x: 800,  y: 548, s: 1.0 },
        { type: 'candy',  kind: 'small', x: 1005, y: 518, s: 1.0 },
      ],
    },
    {
      place: 'Пляж',
      helper: 'crab',
      name: 'Крабик',
      body: '#ff6b4a', belly: '#ffa48f', inner: '#ffd8cc', dark: '#c92a2a',
      items: [
        { type: 'umbrella', kind: 'big',   x: 548,  y: 520, s: 1.0 },
        { type: 'bottle',   kind: 'big',   x: 735,  y: 536, s: 1.0 },
        { type: 'jar',      kind: 'small', x: 632,  y: 550, s: 1.0 },
        { type: 'jar',      kind: 'small', x: 838,  y: 516, s: 1.0 },
        { type: 'wrapper',  kind: 'small', x: 925,  y: 548, s: 1.0 },
        { type: 'candy',    kind: 'small', x: 1020, y: 520, s: 1.0 },
      ],
    },
    {
      place: 'Площадка',
      helper: 'squirrel',
      name: 'Белочка',
      body: '#e8843c', belly: '#ffe8cc', inner: '#ffb37a', dark: '#b45309',
      items: [
        { type: 'juice', kind: 'big',   x: 552,  y: 532, s: 1.05 },
        { type: 'bag',   kind: 'big',   x: 790,  y: 540, s: 1.05 },
        { type: 'candy', kind: 'small', x: 660,  y: 512, s: 1.0 },
        { type: 'candy', kind: 'small', x: 895,  y: 518, s: 1.0 },
        { type: 'paper', kind: 'small', x: 712,  y: 550, s: 1.0 },
        { type: 'paper', kind: 'small', x: 1000, y: 546, s: 1.0 },
      ],
    },
    {
      place: 'Лес',
      helper: 'bear',
      name: 'Мишка',
      body: '#b07a4b', belly: '#e9c9a3', inner: '#d9a06b', dark: '#7c4a1e',
      items: [
        { type: 'backpack', kind: 'big',   x: 548,  y: 532, s: 1.05 },
        { type: 'bottle',   kind: 'big',   x: 735,  y: 518, s: 1.0 },
        { type: 'bottle',   kind: 'big',   x: 905,  y: 540, s: 1.0 },
        { type: 'pinecone', kind: 'small', x: 646,  y: 550, s: 1.0 },
        { type: 'pinecone', kind: 'small', x: 828,  y: 550, s: 0.95 },
        { type: 'paper',    kind: 'small', x: 1008, y: 518, s: 1.0 },
      ],
    },
    {
      place: 'Городская улица',
      helper: 'dog',
      name: 'Собачка',
      body: '#f1e3c8', belly: '#ffffff', inner: '#b0794a', dark: '#a9713f',
      items: [
        { type: 'bag',       kind: 'big',   x: 530,  y: 532, s: 1.05 },
        { type: 'box',       kind: 'big',   x: 735,  y: 536, s: 1.0 },
        { type: 'jar',       kind: 'small', x: 634,  y: 512, s: 1.0 },
        { type: 'newspaper', kind: 'small', x: 855,  y: 520, s: 1.0 },
        { type: 'newspaper', kind: 'small', x: 958,  y: 548, s: 1.0 },
        { type: 'candy',     kind: 'small', x: 1045, y: 516, s: 1.0 },
      ],
    },
  ],
};

// Кнопки инструментов над пожарной машиной.
FIRE.TOOL_BUTTONS = {
  ladder: { x: 24, y: 222, w: 180, h: 96 },
  water:  { x: 220, y: 222, w: 180, h: 96 },
};

FIRE.RETRY_BUTTON = { x: 470, y: 510, w: 340, h: 110 };
FIRE.NEXT_BUTTON  = { x: 460, y: 550, w: 360, h: 104 };
FIRE.GEAR_BUTTON  = { x: 1204, y: 24, w: 56, h: 56 };
