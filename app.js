/* ============================================================
 * 十二位轉盤 · 住家大門定位
 *
 * 角度定義：螢幕方位角，上 = 0°、右 = 90°、下 = 180°、左 = 270°（順時針為正）
 * 外圈羅盤固定不動，其螢幕方位角 ≡ 羅盤方位角（北在上）。
 *
 * 12 位並非平均分佈於圓周，而是貼著屋形的牆面配置：
 *   下牆（大門） 1        ← 正中央
 *   左牆（虎邊） 2 3 4 5  ← 由下往上，牆面四等分的中點
 *   上牆（後牆） 6 7 8    ← 左角、正中、右角
 *   右牆（龍邊） 9 10 11 12  ← 由上往下
 * 亦即 1 → 2 往虎邊走，繞一圈由龍邊的 12 回到 1；下方兩角不設位。
 *
 * 亮起的是「大門朝向」＝要把 1位 轉過去的目標。
 * 「抽中方位」是次要標記，只顯示它目前落在第幾位。
 * ============================================================ */
'use strict';

/* ── 幾何常數 ─────────────────────────────────────────── */

const CX = 500, CY = 500;
const S = 200;                     // 屋形半寬（牆面 300～700）
const H0 = CX - S, H1 = CX + S;
const OFF = 56;                    // 位號離牆距離

const DIR_R = 388;                 // 八方位文字半徑
const GUA_R = 438;                 // 後天八卦半徑
const TICK_IN = 466, TICK_OUT = 486;

const ALIGN_TOL = 3;               // 對準容許誤差（度）
const GLOW_RANGE = 60;             // 進入此角差內開始發光
const STORE_KEY = 'bagua-dial-v1';

// 側牆四等分的中點
const WALL_Y = [0.125, 0.375, 0.625, 0.875].map((q) => H0 + 2 * S * q);

/** 12 位：ax/ay = 牆上的錨點，nx/ny = 向外法線 */
const POSITIONS = [
  { n: 1,  ax: CX,      ay: H1,        nx:  0, ny:  1 },
  { n: 2,  ax: H0,      ay: WALL_Y[3], nx: -1, ny:  0 },
  { n: 3,  ax: H0,      ay: WALL_Y[2], nx: -1, ny:  0 },
  { n: 4,  ax: H0,      ay: WALL_Y[1], nx: -1, ny:  0 },
  { n: 5,  ax: H0,      ay: WALL_Y[0], nx: -1, ny:  0 },
  { n: 6,  ax: H0 + 26, ay: H0,        nx:  0, ny: -1 },
  { n: 7,  ax: CX,      ay: H0,        nx:  0, ny: -1 },
  { n: 8,  ax: H1 - 26, ay: H0,        nx:  0, ny: -1 },
  { n: 9,  ax: H1,      ay: WALL_Y[0], nx:  1, ny:  0 },
  { n: 10, ax: H1,      ay: WALL_Y[1], nx:  1, ny:  0 },
  { n: 11, ax: H1,      ay: WALL_Y[2], nx:  1, ny:  0 },
  { n: 12, ax: H1,      ay: WALL_Y[3], nx:  1, ny:  0 }
];

/* ── 八方位與後天八卦 ─────────────────────────────────── */

// gua 為三爻由上而下：1 = 陽（連）、0 = 陰（斷）
const DIRS = [
  { key: 'N',  zh: '北',   bearing: 0,   cardinal: true,  gua: '010', guaName: '坎' },
  { key: 'NE', zh: '東北', bearing: 45,  cardinal: false, gua: '100', guaName: '艮' },
  { key: 'E',  zh: '東',   bearing: 90,  cardinal: true,  gua: '001', guaName: '震' },
  { key: 'SE', zh: '東南', bearing: 135, cardinal: false, gua: '110', guaName: '巽' },
  { key: 'S',  zh: '南',   bearing: 180, cardinal: true,  gua: '101', guaName: '離' },
  { key: 'SW', zh: '西南', bearing: 225, cardinal: false, gua: '000', guaName: '坤' },
  { key: 'W',  zh: '西',   bearing: 270, cardinal: true,  gua: '011', guaName: '兌' },
  { key: 'NW', zh: '西北', bearing: 315, cardinal: false, gua: '111', guaName: '乾' }
];

// 下拉選單依使用者指定的順序
const MENU_ORDER = ['E', 'S', 'W', 'N', 'SE', 'SW', 'NW', 'NE'];

const byKey     = (k) => DIRS.find((d) => d.key === k);
const byBearing = (b) => DIRS[(Math.round(norm360(b) / 45)) % 8];

// 隨機轉盤用的十六方位：由北順時針，每 22.5° 一個；奇數項是八方位之間的細分
const WINDS16 = ['北', '北東北', '東北', '東北東', '東', '東南東', '東南', '南東南',
                 '南', '南西南', '西南', '西南西', '西', '西北西', '西北', '北西北'];
const windName = (b) => WINDS16[Math.round(norm360(b) / 22.5) % 16];

/* ── 角度小工具 ───────────────────────────────────────── */

const norm360 = (a) => ((a % 360) + 360) % 360;
/** 從 a 轉到 b 的最短有向角差，範圍 -180..180（正 = 順時針） */
const shortestDiff = (a, b) => ((b - a + 540) % 360) - 180;
const toXY = (bearing, r) => ({
  x: CX + r * Math.sin(bearing * Math.PI / 180),
  y: CY - r * Math.cos(bearing * Math.PI / 180)
});
/** 位號 n 的號碼位置（未旋轉）換算成螢幕方位角 */
const markBearing = (p) => {
  const x = p.ax + p.nx * OFF - CX;
  const y = p.ay + p.ny * OFF - CY;
  return norm360(Math.atan2(x, -y) * 180 / Math.PI);
};
POSITIONS.forEach((p) => { p.bearing0 = markBearing(p); });

/* ── DOM ──────────────────────────────────────────────── */

const el = {
  home:        document.getElementById('home'),
  stage:       document.getElementById('stage'),
  randomDir:   document.getElementById('randomDir'),
  dial:        document.getElementById('dial'),
  rotor:       document.getElementById('rotor'),
  ticks:       document.getElementById('ticks'),
  guaRing:     document.getElementById('guaRing'),
  dirLabels:   document.getElementById('dirLabels'),
  marks:       document.getElementById('marks'),
  targetMark:  document.getElementById('targetMark'),
  targetRot:   document.getElementById('targetMarkRot'),
  drawMark:    document.getElementById('drawMark'),
  drawRot:     document.getElementById('drawMarkRot'),
  lampRot:     document.getElementById('lampRot'),
  hudBaseDir:  document.getElementById('hudBaseDir'),
  hudNow:      document.getElementById('hudNow'),
  hudDraw:     document.getElementById('hudDraw'),
  hudDrawDir:  document.getElementById('hudDrawDir'),
  hudDrawPos:  document.getElementById('hudDrawPos'),
  doorDir:     document.getElementById('doorDir'),
  targetDir:   document.getElementById('targetDir'),
  autoAlign:   document.getElementById('autoAlign'),
  random:      document.getElementById('random'),
  reset:       document.getElementById('reset'),
  sound:       document.getElementById('sound'),
  soundIcon:   document.getElementById('soundIcon'),
  upright: null, dirTexts: null, guaGroups: null, markGroups: null  // 建好後才收集
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const k in attrs) node.setAttribute(k, attrs[k]);
  return node;
};

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ── 木料：帶固定種子的偽亂數，讓每次載入的紋理一致 ───── */

const rnd = ((s) => () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)(20260905);

/**
 * 以疏密不均的色階做出木紋。真木頭的年輪寬窄不一，
 * 所以每一段的寬度與深淺都隨機，而不是等距條紋。
 */
function woodGradient(id, angleDeg, dark, base, light) {
  const rad = angleDeg * Math.PI / 180;
  const g = svgEl('linearGradient', {
    id, x1: 0, y1: 0,
    x2: Math.cos(rad).toFixed(4), y2: Math.sin(rad).toFixed(4)
  });
  let o = 0, dip = false;
  while (o < 1) {
    g.appendChild(svgEl('stop', {
      offset: o.toFixed(4),
      'stop-color': dip ? dark : (rnd() < 0.32 ? light : base)
    }));
    o += 0.003 + rnd() * 0.024;   // 細而不等寬
    dip = !dip;
  }
  g.appendChild(svgEl('stop', { offset: 1, 'stop-color': base }));
  return g;
}

/* 三色之間刻意只差一點點明度 —— 木頭的年輪是低對比的，
   拉開對比就會變成塑膠浪板。粗紋理交給 #woodStreak 濾鏡。 */
function buildWood() {
  const defs = el.dial.querySelector('defs');
  defs.appendChild(woodGradient('woodOuter',  6, '#7a5e3e', '#866949', '#8f7252')); // 外盤
  defs.appendChild(woodGradient('woodInner', 96, '#31220f', '#3a2a17', '#42311e')); // 天池（深）
  defs.appendChild(woodGradient('woodHouse',  4, '#6a5033', '#77593a', '#816040')); // 屋形（淺，嵌件）
}

/** 節疤：木頭原本長樹枝的地方，年輪繞著它轉。避開八方位刻字的角度。 */
function buildKnots() {
  const g = document.getElementById('knots');
  [[22, 424, 13], [158, 408, 9], [247, 436, 11], [303, 400, 7]].forEach(([bearing, r, size]) => {
    const p = toXY(bearing, r);
    const k = svgEl('g', { transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${(rnd() * 180).toFixed(0)})` });
    k.appendChild(svgEl('ellipse', { rx: size, ry: size * 0.62, class: 'knot-core' }));
    for (let i = 1; i <= 3; i++) {
      k.appendChild(svgEl('ellipse', {
        rx: size + i * 5.5, ry: (size + i * 5.5) * 0.62,
        class: 'knot-ring', opacity: (0.3 - i * 0.07).toFixed(2)
      }));
    }
    g.appendChild(k);
  });
}

/** 刮痕與磕碰：用久的盤面該有的傷 */
function buildScratches() {
  const g = document.getElementById('scratches');
  for (let i = 0; i < 14; i++) {
    const a = rnd() * 360;
    const r1 = 70 + rnd() * 360;
    const r2 = Math.min(486, r1 + 50 + rnd() * 240);
    const p1 = toXY(a, r1);
    const p2 = toXY(a + (rnd() - 0.5) * 16, r2);
    g.appendChild(svgEl('line', {
      x1: p1.x.toFixed(1), y1: p1.y.toFixed(1),
      x2: p2.x.toFixed(1), y2: p2.y.toFixed(1),
      opacity: (0.04 + rnd() * 0.1).toFixed(3)
    }));
  }
}

/* ── 狀態 ─────────────────────────────────────────────── */

const state = {
  base: 135,      // 大門朝向（＝亮起的目標），預設東南
  target: null,   // 抽中的方位（次要標記），null = 未選
  theta: 0,       // 轉盤旋轉量，順時針為正、連續不取模
  sound: false
};

let wasAligned = false;
let lastTickStep = 0;

/* 'home' 首頁、'dial' 十二方位、'random' 隨機轉盤。兩個功能共用羅盤，角度各自獨立 */
let mode = 'home';
let dialTheta = 0;      // 離開十二方位時暫存的角度

/* ── 建立靜態圖形 ─────────────────────────────────────── */

function buildTicks() {
  for (let b = 0; b < 360; b += 15) {
    const major = b % 45 === 0;
    const a = toXY(b, major ? TICK_IN - 6 : TICK_IN);
    const z = toXY(b, TICK_OUT);
    el.ticks.appendChild(svgEl('line', {
      x1: a.x.toFixed(1), y1: a.y.toFixed(1),
      x2: z.x.toFixed(1), y2: z.y.toFixed(1),
      class: major ? 'major' : 'minor'
    }));
  }
}

/** 十六方位中細分的八個：只在隨機轉盤顯示 */
function buildWinds() {
  WINDS16.forEach((zh, i) => {
    if (i % 2 === 0) return;
    const b = i * 22.5;
    const a = toXY(b, TICK_IN - 4), z = toXY(b, TICK_OUT);
    el.ticks.appendChild(svgEl('line', {
      x1: a.x.toFixed(1), y1: a.y.toFixed(1),
      x2: z.x.toFixed(1), y2: z.y.toFixed(1),
      class: 'wind only-random'
    }));
    const p = toXY(b, 410);
    [['wind bevel-copy only-random', 2], ['wind only-random', 0]].forEach(([cls, dy]) => {
      const t = svgEl('text', { x: p.x.toFixed(1), y: (p.y + dy).toFixed(1), class: cls });
      if (dy) t.setAttribute('aria-hidden', 'true');
      t.textContent = zh;
      el.dirLabels.appendChild(t);
    });
  });
}

/** 後天八卦：三爻以線段直接畫出，不依賴字型是否有 ䷀ 等字元 */
function buildGua() {
  const W = 17, GAP = 11, BREAK = 4.5;
  DIRS.forEach((d) => {
    const p = toXY(d.bearing, GUA_R);
    const g = svgEl('g', {
      class: 'gua',
      transform: `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`
    });
    g.dataset.key = d.key;
    d.gua.split('').forEach((bit, i) => {
      const y = (i - 1) * GAP;
      if (bit === '1') {
        g.appendChild(svgEl('line', { x1: -W, y1: y, x2: W, y2: y }));
      } else {
        g.appendChild(svgEl('line', { x1: -W, y1: y, x2: -BREAK, y2: y }));
        g.appendChild(svgEl('line', { x1:  BREAK, y1: y, x2: W, y2: y }));
      }
    });
    el.guaRing.appendChild(g);
  });
}

/** 八方位：先畫一份下移的淺色副本當刻痕外緣，再疊上深色字 → 陰刻感 */
function buildDirLabels() {
  DIRS.forEach((d) => {
    const p = toXY(d.bearing, DIR_R);
    const cls = d.cardinal ? 'cardinal' : '';

    const shadow = svgEl('text', {
      x: p.x.toFixed(1), y: (p.y + 2.5).toFixed(1),
      class: (cls + ' bevel-copy').trim(), 'aria-hidden': 'true'
    });
    shadow.textContent = d.zh;
    el.dirLabels.appendChild(shadow);

    const t = svgEl('text', { x: p.x.toFixed(1), y: p.y.toFixed(1), class: cls });
    t.textContent = d.zh;
    t.dataset.key = d.key;
    el.dirLabels.appendChild(t);
  });
}

/** 12 個位號：牆上一段短刻度 + 牆外的號碼（號碼反向補正恆保持正立） */
function buildMarks() {
  POSITIONS.forEach((p) => {
    const g = svgEl('g', { class: p.n === 1 ? 'mark mark-1' : 'mark' });
    g.dataset.n = p.n;

    g.appendChild(svgEl('line', {
      class: 'mark-tick',
      x1: p.ax, y1: p.ay,
      x2: p.ax + p.nx * 20, y2: p.ay + p.ny * 20
    }));

    const holder = svgEl('g', {
      transform: `translate(${p.ax + p.nx * OFF} ${p.ay + p.ny * OFF})`
    });
    // 抽中方位落在哪一位，就把那一位圈起來（平時隱藏）
    // r 要大於 1位 的硃砂圓（32），否則落在 1位 時會被蓋住看不見
    holder.appendChild(svgEl('circle', { class: 'mark-ring', cx: 0, cy: 0, r: 38 }));
    if (p.n === 1) holder.appendChild(svgEl('circle', { class: 'mark-halo', cx: 0, cy: 0, r: 32 }));

    // 字與陰影包成一組一起反轉，每幀少一半的 setAttribute
    const label = svgEl('g', { class: 'upright' });

    // 漆字下方壓一層暗影，木紋再花也讀得出來
    const shade = svgEl('text', { class: 'mark-num mark-shade', x: 0, y: 2.5, 'aria-hidden': 'true' });
    shade.textContent = p.n;
    label.appendChild(shade);

    const num = svgEl('text', { class: 'mark-num', x: 0, y: 0 });
    num.textContent = p.n;
    label.appendChild(num);

    holder.appendChild(label);

    g.appendChild(holder);
    el.marks.appendChild(g);
  });
}

function buildSelects() {
  MENU_ORDER.forEach((k) => {
    const d = byKey(k);
    el.doorDir.appendChild(new Option(d.zh, d.key));
    el.targetDir.appendChild(new Option(d.zh, d.key));
  });
}

/* ── 繪製 ─────────────────────────────────────────────── */

/* 上一幀的值。DOM 寫入比算數貴得多，沒變就別寫。 */
const prev = { counter: '', alignQ: -1, aligned: null, hudNow: '',
               base: -1, target: -2, drawN: -1, aria: -1 };

/* 指標事件可能一幀來好幾發（120Hz 觸控取樣），先併成一次再畫 */
let renderQueued = false;
function requestRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}

function render() {
  const pos1 = norm360(180 + state.theta);
  const nowDir = byBearing(pos1);
  const baseDir = byBearing(state.base);
  const diff = shortestDiff(pos1, state.base);
  const dist = Math.abs(diff);
  const isDial = mode === 'dial';            // 隨機轉盤沒有目標，也不顯示抽中方位
  const aligned = isDial && dist <= ALIGN_TOL;
  const target = isDial ? state.target : null;

  // ── 每幀一定要動的 ──────────────────────────────────
  el.rotor.setAttribute('transform', `rotate(${state.theta.toFixed(2)} ${CX} ${CY})`);

  const counter = `rotate(${(-state.theta).toFixed(2)})`;
  if (counter !== prev.counter) {
    prev.counter = counter;
    for (let i = 0; i < el.upright.length; i++) el.upright[i].setAttribute('transform', counter);
  }

  // --align 掛在 :root，一寫就是整份文件重算樣式，所以量化到 1/50 才寫
  const alignQ = !isDial ? 0 : Math.round(Math.pow(Math.max(0, 1 - dist / GLOW_RANGE), 2) * 50);
  if (alignQ !== prev.alignQ) {
    prev.alignQ = alignQ;
    document.documentElement.style.setProperty('--align', (alignQ / 50).toFixed(2));
  }

  // ── 只有選單改變才需要動的 ──────────────────────────
  if (state.base !== prev.base || target !== prev.target) {
    prev.base = state.base;
    prev.target = target;
    prev.drawN = -1;
    const hasDraw = target !== null;
    if (!hasDraw) el.markGroups.forEach((m) => m.classList.remove('is-draw'));

    el.hudBaseDir.textContent = baseDir.zh;
    el.targetRot.setAttribute('transform', `rotate(${state.base} ${CX} ${CY})`);
    el.lampRot.setAttribute('transform', `rotate(${state.base} ${CX} ${CY})`);

    el.drawMark.toggleAttribute('hidden', !hasDraw);
    el.hudDraw.toggleAttribute('hidden', !hasDraw);
    if (hasDraw) {
      el.drawRot.setAttribute('transform', `rotate(${target} ${CX} ${CY})`);
      el.hudDrawDir.textContent = byBearing(target).zh;
    }

    el.dirTexts.forEach((t) => {
      const b = byKey(t.dataset.key).bearing;
      t.classList.toggle('is-target', isDial && b === state.base);
      t.classList.toggle('is-draw', hasDraw && b === target && b !== state.base);
    });
    el.guaGroups.forEach((g) => {
      g.classList.toggle('is-target', isDial && byKey(g.dataset.key).bearing === state.base);
    });
  }

  // ── 跨越門檻才需要動的 ──────────────────────────────
  if (aligned !== prev.aligned) {
    prev.aligned = aligned;
    document.body.classList.toggle('is-aligned', aligned);
    el.autoAlign.disabled = aligned;
  }

  const hudNow = aligned
    ? `已對準 ${baseDir.zh}`
    : `目前 ${nowDir.zh} ${pos1.toFixed(1)}° · 尚差 ${dist.toFixed(1)}°（${diff > 0 ? '順時針' : '逆時針'}）`;
  if (hudNow !== prev.hudNow) {
    prev.hudNow = hudNow;
    el.hudNow.textContent = hudNow;
  }

  if (target !== null) {
    const drawN = nearestPosition(target).n;
    if (drawN !== prev.drawN) {
      prev.drawN = drawN;
      el.hudDrawPos.textContent = drawN + '位';
      el.markGroups.forEach((m) => m.classList.toggle('is-draw', +m.dataset.n === drawN));
    }
  }

  const ariaDeg = Math.round(pos1);
  if (ariaDeg !== prev.aria) {
    prev.aria = ariaDeg;
    el.rotor.setAttribute('aria-valuenow', ariaDeg);
    el.rotor.setAttribute('aria-valuetext',
      isDial
        ? `1位（大門）指向 ${nowDir.zh} ${ariaDeg} 度，目標 ${baseDir.zh}`
        : `指針指向 ${windName(pos1)} ${ariaDeg} 度`);
  }

  if (aligned && !wasAligned) chime();
  wasAligned = aligned;

  scheduleSave();
}

/** 目前哪一位最接近給定的羅盤方位角 */
function nearestPosition(bearing) {
  let best = POSITIONS[0], bestD = 999;
  POSITIONS.forEach((p) => {
    const d = Math.abs(shortestDiff(norm360(p.bearing0 + state.theta), bearing));
    if (d < bestD) { bestD = d; best = p; }
  });
  return best;
}

/* ── 旋轉輸入：拖曳 ───────────────────────────────────── */

let dragging = false;
let lastPointerAngle = 0;
let samples = [];
let spinRAF = 0;

function pointerBearing(evt) {
  const r = el.dial.getBoundingClientRect();
  const dx = evt.clientX - (r.left + r.width / 2);
  const dy = evt.clientY - (r.top + r.height / 2);
  return norm360(Math.atan2(dx, -dy) * 180 / Math.PI);
}

el.rotor.addEventListener('pointerdown', (e) => {
  if (mode !== 'dial') return;      // 隨機轉盤只能用按鈕抽，不能手動撥
  primeAudio();
  cancelSpin();
  dragging = true;
  samples = [];
  lastPointerAngle = pointerBearing(e);
  lastTickStep = Math.round(state.theta / 5);
  el.rotor.classList.add('is-dragging');
  el.rotor.setPointerCapture(e.pointerId);
  e.preventDefault();
});

el.rotor.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const a = pointerBearing(e);
  const delta = shortestDiff(lastPointerAngle, a);   // 逐幀累加，可無限圈連續轉
  lastPointerAngle = a;
  state.theta += delta;

  samples.push({ t: e.timeStamp, d: delta });
  if (samples.length > 6) samples.shift();

  const step = Math.round(state.theta / 5);
  if (step !== lastTickStep) { lastTickStep = step; tick(); }

  requestRender();
});

function endDrag(e) {
  if (!dragging) return;
  dragging = false;
  el.rotor.classList.remove('is-dragging');
  if (el.rotor.hasPointerCapture(e.pointerId)) el.rotor.releasePointerCapture(e.pointerId);

  // 慣性滑行（完全自由，不吸附任何角度）
  if (reduceMotion || samples.length < 2) return;
  const span = samples[samples.length - 1].t - samples[0].t;
  if (span <= 0) return;
  const sum = samples.reduce((s, x) => s + x.d, 0);
  let v = (sum / span) * 16;
  if (Math.abs(v) < 0.35) return;
  v = Math.max(-28, Math.min(28, v));

  const glide = () => {
    state.theta += v;
    v *= 0.945;
    render();
    spinRAF = Math.abs(v) > 0.05 ? requestAnimationFrame(glide) : 0;
  };
  spinRAF = requestAnimationFrame(glide);
}

el.rotor.addEventListener('pointerup', endDrag);
el.rotor.addEventListener('pointercancel', endDrag);

function cancelSpin() {
  if (spinRAF) cancelAnimationFrame(spinRAF);
  spinRAF = 0;
  cancelAuto();
}

/* ── 旋轉輸入：滾輪與鍵盤 ─────────────────────────────── */

el.dial.addEventListener('wheel', (e) => {
  if (mode !== 'dial') return;
  e.preventDefault();
  cancelSpin();
  state.theta += Math.sign(e.deltaY) * (e.shiftKey ? 5 : 1);
  requestRender();
}, { passive: false });

el.rotor.addEventListener('keydown', (e) => {
  if (mode !== 'dial') return;
  const stepKeys = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 };
  if (e.key in stepKeys) {
    e.preventDefault();
    cancelSpin();
    state.theta += stepKeys[e.key] * (e.shiftKey ? 15 : 1);
    requestRender();
  } else if (e.key === 'Home') {
    e.preventDefault();
    doReset();
  }
});

/* ── 自動對準 ─────────────────────────────────────────── */

let autoRAF = 0;
const cancelAuto = () => {
  if (autoRAF) cancelAnimationFrame(autoRAF);
  autoRAF = 0;
};

/** onStep 每幀呼叫、onDone 只在轉完時呼叫（中途被打斷則不會） */
function animateTo(targetTheta, ms, onStep, onDone) {
  cancelAuto();
  if (reduceMotion) {
    state.theta = targetTheta;
    render();
    if (onDone) onDone();
    return;
  }
  const from = state.theta;
  const delta = targetTheta - from;
  const t0 = performance.now();
  const ease = (p) => 1 - Math.pow(1 - p, 3);
  const step = (now) => {
    const p = Math.min(1, (now - t0) / ms);
    state.theta = from + delta * ease(p);
    render();
    if (onStep) onStep();
    autoRAF = p < 1 ? requestAnimationFrame(step) : 0;
    if (p === 1 && onDone) onDone();
  };
  autoRAF = requestAnimationFrame(step);
}

function doAutoAlign() {
  primeAudio();
  cancelSpin();
  animateTo(state.theta + shortestDiff(norm360(180 + state.theta), state.base), 900);
}

/** 順時針轉 3～5 整圈，再加 0～360° 的隨機角度，落點均勻分佈 */
function doRandom() {
  primeAudio();
  cancelSpin();
  el.randomDir.textContent = '？';
  const turns = 3 + Math.floor(Math.random() * 3);
  animateTo(state.theta + turns * 360 + Math.random() * 360, 3600, () => {
    const s = Math.round(state.theta / 15);
    if (s !== lastTickStep) { lastTickStep = s; tick(); }
  }, () => {
    el.randomDir.textContent = windName(180 + state.theta);
    chime();
  });
}

function doReset() {
  primeAudio();
  cancelSpin();
  animateTo(Math.round(state.theta / 360) * 360, 600);   // 回到最近的正位，不倒轉多圈
}

/* ── 音效（WebAudio，預設關閉；首次手勢才建立 context） ── */

let audio = null;

function primeAudio() {
  if (!state.sound) return;
  if (!audio) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audio = new AC();
  }
  if (audio.state === 'suspended') audio.resume();
}

function beep({ freq, dur, gain, type = 'sine' }) {
  if (!state.sound || !audio || audio.state !== 'running') return;
  const t = audio.currentTime;
  const osc = audio.createOscillator();
  const amp = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(gain, t + 0.008);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(amp).connect(audio.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

const tick  = () => beep({ freq: 1180, dur: 0.05, gain: 0.025, type: 'triangle' });
const chime = () => {
  beep({ freq: 1046.5, dur: 1.8, gain: 0.09 });
  beep({ freq: 1568,   dur: 1.4, gain: 0.05 });
  beep({ freq: 523.25, dur: 2.2, gain: 0.06 });
};

/* ── 持久化 ───────────────────────────────────────────── */

let saveTimer = 0;
/** localStorage.setItem 是同步的，不能每幀呼叫 —— 拖曳結束後再落盤就好 */
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = 0; save(); }, 600);
}

function save() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; }
  if (mode !== 'dial') return;      // 只記十二方位的角度與選擇
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({
      base: state.base, target: state.target,
      theta: state.theta, sound: state.sound
    }));
  } catch (_) { /* 無痕模式等情境忽略 */ }
}

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return;
    const s = JSON.parse(raw);
    if (typeof s.base === 'number' && s.base % 45 === 0) state.base = norm360(s.base);
    if (s.target === null || (typeof s.target === 'number' && s.target % 45 === 0)) {
      state.target = s.target === null ? null : norm360(s.target);
    }
    if (typeof s.theta === 'number' && isFinite(s.theta)) state.theta = s.theta;
    state.sound = !!s.sound;
  } catch (_) { /* 資料損毀時回到預設 */ }
}

/* ── 控制項綁定 ───────────────────────────────────────── */

el.doorDir.addEventListener('change', () => {
  state.base = byKey(el.doorDir.value).bearing;
  wasAligned = false;          // 換目標後允許再次鳴鐘
  primeAudio();
  render();
});

el.targetDir.addEventListener('change', () => {
  state.target = el.targetDir.value ? byKey(el.targetDir.value).bearing : null;
  render();
});

el.autoAlign.addEventListener('click', doAutoAlign);
el.random.addEventListener('click', doRandom);
el.reset.addEventListener('click', doReset);

el.sound.addEventListener('click', () => {
  state.sound = !state.sound;
  el.sound.setAttribute('aria-pressed', String(state.sound));
  el.soundIcon.textContent = state.sound ? '🔔' : '🔇';
  if (state.sound) { primeAudio(); tick(); }
  save();
});

/* ── 功能切換（網址 #dial / #random，其餘皆為首頁） ───── */

const TITLES = { home: '十二位轉盤', dial: '十二方位 · 十二位轉盤', random: '隨機轉盤 · 十二位轉盤' };

function route() {
  const hash = location.hash.slice(1);
  const next = hash === 'dial' || hash === 'random' ? hash : 'home';

  cancelSpin();
  dragging = false;
  el.rotor.classList.remove('is-dragging');
  if (mode === 'dial') { save(); dialTheta = state.theta; }

  mode = next;
  document.body.dataset.mode = mode;
  document.title = TITLES[mode];
  el.home.hidden = mode !== 'home';
  el.stage.hidden = mode === 'home';
  window.scrollTo(0, 0);
  if (mode === 'home') return;

  state.theta = mode === 'dial' ? dialTheta : 0;
  el.randomDir.textContent = '？';
  el.rotor.setAttribute('tabindex', mode === 'dial' ? '0' : '-1');
  el.rotor.setAttribute('aria-disabled', String(mode !== 'dial'));
  prev.base = -1;      // 強制重畫目標與抽中標記
  wasAligned = true;   // 進入時已對準的話不鳴鐘
  render();
}

window.addEventListener('hashchange', route);

/* ── 啟動 ─────────────────────────────────────────────── */

buildWood();
buildTicks();
buildGua();
buildDirLabels();
buildWinds();
buildMarks();
buildKnots();
buildScratches();
buildSelects();

// 這幾組是動態產生的，建完才收集得到；快取起來，避免每幀重新查詢 DOM
el.upright    = el.rotor.querySelectorAll('.upright');
el.dirTexts   = el.dirLabels.querySelectorAll('text[data-key]');
el.guaGroups  = el.guaRing.querySelectorAll('.gua');
el.markGroups = el.marks.querySelectorAll('.mark');

load();

el.doorDir.value = byBearing(state.base).key;
el.targetDir.value = state.target === null ? '' : byBearing(state.target).key;
el.sound.setAttribute('aria-pressed', String(state.sound));
el.soundIcon.textContent = state.sound ? '🔔' : '🔇';

dialTheta = state.theta;
route();
