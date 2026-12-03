import './styles/main.css';
import Lenis from 'lenis';
import { Stage } from './scene/stage.js';
import { Director } from './director.js';
import { Labels } from './labels.js';
import { initLiquidGlass, initSheen } from './glass.js';
import { initWalls } from './walls.js';
import { initDemos, initTour } from './demos.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const root = document.documentElement;

// ---------------- smooth scroll ----------------
const lenis = new Lenis({ duration: 1.15, smoothWheel: !reduced, wheelMultiplier: 0.95, anchors: { offset: 0 } });

// ---------------- glass ----------------
const glass = initLiquidGlass();
initSheen();

// ---------------- 3D stage ----------------
let stage = null;
try {
  stage = new Stage(document.getElementById('stage'), { reduced });
} catch (err) {
  console.warn('WebGL unavailable, continuing without the 3D device', err);
  root.classList.add('no-webgl');
}
const director = new Director();
const labels = stage ? new Labels(document.getElementById('labels'), stage) : null;

// ---------------- reveals + counters ----------------
const counted = new WeakSet();
function countUp(el) {
  if (counted.has(el)) return; counted.add(el);
  const to = parseFloat(el.dataset.count); const dec = parseInt(el.dataset.dec || '0', 10);
  if (reduced) { el.textContent = to.toFixed(dec); return; }
  const t0 = performance.now(), dur = 1400;
  const tick = (now) => {
    const k = Math.min(1, (now - t0) / dur); const e = 1 - Math.pow(1 - k, 4);
    el.textContent = (to * e).toFixed(dec);
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    e.target.classList.add('in');
    e.target.querySelectorAll?.('[data-count]').forEach(countUp);
    if (e.target.dataset.count) countUp(e.target);
    io.unobserve(e.target);
  }
}, { threshold: 0.18, rootMargin: '0px 0px -6% 0px' });

// ---------------- app tour + feature demos ----------------
initTour();
initDemos({ reduced });

// ---------------- safety walls ----------------
initWalls(document.getElementById('walls'), { reduced });

// ---------------- check-up & dispense panels ----------------
const checkSteps = [...document.querySelectorAll('[data-steps="check"] li')];
const dispSteps = [...document.querySelectorAll('[data-steps="disp"] li')];
const consoles = { check: document.querySelector('[data-console="check"]'), disp: document.querySelector('[data-console="disp"]') };
const readout = document.querySelector('.readout');
const ro = { hr: readout.querySelector('[data-ro="hr"]'), spo2: readout.querySelector('[data-ro="spo2"]'), temp: readout.querySelector('[data-ro="temp"]'), chips: readout.querySelector('[data-ro="chips"]') };
const lockEl = document.querySelector('.lock');
const lockState = document.querySelector('.lock-state');

const CHECK_LOG = [
  [0.02, 'out', '→ start'],
  [0.09, 'note', '  OLED: Put finger on sensor'],
  [0.2, 'note', '  MAX30102 · 400 Hz · settling 5 s'],
  [0.4, 'note', '  OLED: Put head near sensor'],
  [0.5, 'note', '  MLX90614 · 10 s · 20 samples'],
  [0.66, 'in', '← DATA:HR=72,SPO2=98,TEMP=33.6'],
  [0.84, 'note', '  symptoms → fever, sneezing'],
];
const DISP_LOG = [
  [0.06, 'note', '  dose lock: 0 of 3 today · allowed'],
  [0.15, 'out', '→ 1'],
  [0.17, 'in', '← DISPENSING:1'],
  [0.34, 'note', '  servo 0 → 160° · hold 10 s'],
  [0.93, 'in', '← DISPENSED:1'],
  [0.95, 'note', '  dose recorded · next in 6 h'],
];
const logState = { check: -1, disp: -1 };
function renderLog(name, list, p) {
  let n = 0; while (n < list.length && p >= list[n][0]) n++;
  const prev = logState[name];
  if (n === prev) return;
  const el = consoles[name];
  let from = prev;
  if (n < prev || prev < 0) { el.innerHTML = ''; from = 0; }
  for (let i = from; i < n; i++) {
    const d = document.createElement('div'); d.className = list[i][1]; d.textContent = list[i][2]; el.appendChild(d);
  }
  while (el.children.length > 5) el.firstElementChild.remove();
  logState[name] = n;
}
function setSteps(list, active) {
  list.forEach((li, i) => { li.classList.toggle('on', i === active); li.classList.toggle('done', i < active); });
}
let lastChips = -1;
function updatePanels(fx) {
  const pc = fx.pc, pd = fx.pd;
  setSteps(checkSteps, fx.checkStep);
  setSteps(dispSteps, fx.dispStep);
  renderLog('check', CHECK_LOG, fx.checkStep < 0 && pc < 0.01 ? -1 : pc);
  renderLog('disp', DISP_LOG, fx.dispStep < 0 && pd < 0.01 ? -1 : pd);
  const showRo = pc > 0.64 && pc < 0.995;
  readout.classList.toggle('show', showRo);
  ro.hr.textContent = pc > 0.66 ? '72 bpm' : '—';
  ro.spo2.textContent = pc > 0.66 ? '98 %' : '—';
  ro.temp.textContent = pc > 0.66 ? '36.6 °C' : '—';
  const chips = pc > 0.84 ? 2 : pc > 0.82 ? 1 : 0;
  if (chips !== lastChips) {
    ro.chips.innerHTML = chips ? ['fever', 'sneezing'].slice(0, chips).map((c) => `<span>${c}</span>`).join('') : '';
    lastChips = chips;
  }
  // dose lock ring: full while allowed, empties once the dose is taken
  const used = pd > 0.93 ? 1 : 0;
  lockEl.style.setProperty('--lock', used ? '0.33' : '1');
  lockState.textContent = used ? 'Dose lock: next dose in 6 h' : 'Dose lock: allowed';
  lockState.style.color = used ? 'var(--info)' : '';
}

// ---------------- nav: current section ----------------
const navLinks = [...document.querySelectorAll('.nav-links a')];
const navTargets = navLinks.map((a) => document.querySelector(a.getAttribute('href')));
function updateNav(y) {
  const mid = y + innerHeight * 0.4;
  let on = -1;
  navTargets.forEach((t, i) => { if (t && t.offsetTop <= mid && t.offsetTop + t.offsetHeight > mid) on = i; });
  navLinks.forEach((a, i) => a.classList.toggle('on', i === on));
}

// ---------------- anatomy meter + head fade ----------------
const anatomyHead = document.querySelector('.anatomy-head');
const meter = document.querySelector('.anatomy-meter');

// ---------------- drag to turn (mouse) ----------------
if (stage) {
  let drag = null;
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if (e.target.closest('a,button,input,.glass,p,h1,h2,h3,li,figure,pre,code,.labels .callout')) return;
    drag = { x: e.clientX, y: e.clientY, yaw: stage.drag.yaw, pitch: stage.drag.pitch };
    stage.drag.active = true; document.body.classList.add('dragging');
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    stage.drag.yaw = drag.yaw - (e.clientX - drag.x) * 0.35;
    stage.drag.pitch = Math.max(-20, Math.min(30, drag.pitch + (e.clientY - drag.y) * 0.2));
  });
  const end = () => { if (!drag) return; drag = null; stage.drag.active = false; document.body.classList.remove('dragging'); };
  window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
}

// ---------------- resize ----------------
let lastW = innerWidth;
function onResize() {
  stage?.resize();
  director.measure();
  labels?.measure();
  lastW = innerWidth;
}
window.addEventListener('resize', () => { clearTimeout(onResize.t); onResize.t = setTimeout(onResize, 120); });
window.addEventListener('load', () => { director.measure(); glass.refresh(); });
document.fonts?.ready.then(() => director.measure());

// ---------------- loop ----------------
let last = performance.now();
let frames = [], tuneAt = 0;
let visible = true;
document.addEventListener('visibilitychange', () => { visible = !document.hidden; last = performance.now(); });
function frame(now) {
  requestAnimationFrame(frame);
  lenis.raf(now);
  if (!visible) return;
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const y = lenis.scroll ?? window.scrollY;
  const d = director.at(y);
  if (labels) d.fx.highlight = labels.highlight;
  stage?.update(dt, d);
  labels?.update(dt, d.fx.labels);
  updatePanels(d.fx);
  updateNav(y);
  // anatomy chrome
  const pa = d.fx.pa;
  anatomyHead.style.opacity = String(1 - Math.min(1, Math.max(0, (pa - 0.08) / 0.1)) + Math.max(0, (pa - 0.92) / 0.08));
  meter.style.setProperty('--p', pa.toFixed(3));
  // adaptive resolution
  frames.push(dt * 1000); if (frames.length > 40) frames.shift();
  if (stage && now > tuneAt && frames.length >= 40) { tuneAt = now + 2000; stage.tune(frames.reduce((a, b) => a + b, 0) / frames.length); }
}
requestAnimationFrame(frame);

// let the page settle its layout before the first measure
setTimeout(() => { director.measure(); labels?.measure(); }, 300);

// ---------------- loading screen ----------------
// Hold the page until fonts, images and every shader are ready, so the first
// scroll is already smooth; never hold longer than 8 s.
const loader = document.querySelector('.loader');
const bar = loader?.querySelector('.loader-bar i');
lenis.stop();
const pageLoaded = document.readyState === 'complete' ? Promise.resolve() : new Promise((r) => addEventListener('load', r, { once: true }));
const tasks = [document.fonts?.ready ?? Promise.resolve(), stage ? stage.warm() : Promise.resolve(), pageLoaded];
let done = 0;
for (const t of tasks) t.then(() => { done++; bar?.style.setProperty('--p', (0.08 + 0.92 * done / tasks.length).toFixed(3)); });
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
Promise.race([Promise.all(tasks), wait(8000)])
  .then(nextFrame)
  .then(() => wait(reduced ? 0 : 250)) // let the full bar register before it lifts
  .then(() => {
    director.measure(); labels?.measure();
    bar?.style.setProperty('--p', '1');
    root.classList.remove('is-loading');
    loader?.classList.add('done');
    lenis.start();
    document.querySelectorAll('.reveal').forEach((el) => io.observe(el));
    setTimeout(() => loader?.remove(), 1200);
  });
