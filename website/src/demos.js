// Small live demos inside the App feature cards. Each one runs only while it
// is on screen and shows a still, finished state under reduced motion.

const TICK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const LOCK = '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

// schedule(at) books callbacks with at(ms, fn) and returns the loop length
function looper(schedule) {
  let timers = [];
  let alive = false;
  const at = (ms, fn) => timers.push(setTimeout(() => alive && fn(), ms));
  const run = () => { timers = []; at(schedule(at), run); };
  return {
    start() { if (!alive) { alive = true; run(); } },
    stop() { alive = false; timers.forEach(clearTimeout); timers = []; },
  };
}

function typeDemo(el) {
  const typed = el.querySelector('.d-typed');
  const input = el.querySelector('.d-input');
  const chips = el.querySelector('.d-chips');
  const examples = [
    { text: 'fever since last night and sneezing a lot', chips: ['Fever', 'Sneezing', 'Since last night'] },
    { text: 'bad headache and my whole body aches', chips: ['Headache', 'Body ache'] },
    { text: 'sore throat and a runny nose since Monday', chips: ['Sore throat', 'Runny nose', 'Since Monday'] },
  ];
  let n = 0;
  const showChips = (list) => { chips.innerHTML = list.map((c) => `<span class="chip">${c}</span>`).join(''); };
  const loop = looper((at) => {
    const ex = examples[n++ % examples.length];
    typed.textContent = ''; chips.innerHTML = '';
    input.classList.remove('clear'); chips.classList.remove('clear');
    let t = 350;
    for (let i = 1; i <= ex.text.length; i++) { at(t, () => { typed.textContent = ex.text.slice(0, i); }); t += 42 + (ex.text[i - 1] === ' ' ? 40 : 0); }
    t += 450;
    ex.chips.forEach((c, i) => at(t + i * 260, () => chips.insertAdjacentHTML('beforeend', `<span class="chip">${c}</span>`)));
    t += ex.chips.length * 260 + 2600;
    at(t, () => { input.classList.add('clear'); chips.classList.add('clear'); });
    return t + 380;
  });
  return { ...loop, still() { typed.textContent = examples[0].text; showChips(examples[0].chips); } };
}

function lockDemo(el) {
  const btn = el.querySelector('.d-btn');
  const ic = el.querySelector('.d-btn-ic');
  const txt = el.querySelector('.d-btn-txt');
  const count = el.querySelector('.d-count');
  const bar = el.querySelector('.d-bar');
  const set = (state, label, icon) => { btn.className = `d-btn ${state}`; txt.textContent = label; ic.innerHTML = icon; };
  const ready = (taken) => { set('ready', 'Dispense a dose', TICK); count.textContent = `${taken} of 3 today`; bar.style.setProperty('--k', taken / 3); };
  const locked = (taken) => { set('locked', 'Next dose in 6 h 0 min', LOCK); count.textContent = `${taken} of 3 today`; bar.style.setProperty('--k', taken / 3); };
  let taken = 0;
  const loop = looper((at) => {
    if (taken >= 3) taken = 0;
    ready(taken);
    at(1300, () => btn.classList.add('press'));
    at(1480, () => set('busy', 'Dispensing…', '<span class="d-spin"></span>'));
    at(2900, () => { taken += 1; locked(taken); });
    return 6200;
  });
  return { ...loop, still() { locked(1); } };
}

function notesDemo(el) {
  const notes = [...el.querySelectorAll('.d-note')];
  const loop = looper((at) => {
    notes.forEach((n) => n.classList.remove('in'));
    notes.forEach((n, i) => at(350 + i * 1100, () => n.classList.add('in')));
    at(6000, () => notes.forEach((n) => n.classList.remove('in')));
    return 6700;
  });
  return { ...loop, still() { notes.forEach((n) => n.classList.add('in')); } };
}

function careDemo(el) {
  const seg = el.querySelector('.d-seg');
  const tabs = [...seg.querySelectorAll('span')];
  const rows = [...el.querySelectorAll('.d-places div')];
  const radii = [2, 5, 10];
  const dist = rows.map((r) => parseFloat(r.querySelector('small').textContent));
  const pick = (i) => {
    seg.style.setProperty('--i', i);
    tabs.forEach((t, j) => t.classList.toggle('on', j === i));
    rows.forEach((r, j) => r.classList.toggle('out', dist[j] > radii[i]));
  };
  let i = 0;
  const loop = looper((at) => { pick(i); i = (i + 1) % radii.length; return 2200; });
  return { ...loop, still() { pick(2); } };
}

function reportDemo(el) {
  const line = el.querySelector('.d-line');
  const area = el.querySelector('.d-area');
  const avg = el.querySelector('.d-avg');
  const sets = [[68, 76, 71, 74, 79, 72, 75, 73], [74, 70, 72, 69, 73, 71, 70, 72], [71, 75, 78, 74, 72, 76, 73, 75]];
  const W = 240, H = 70, lo = 64, hi = 82;
  const draw = (d) => {
    const pts = d.map((v, i) => [(i / (d.length - 1)) * W, H - ((v - lo) / (hi - lo)) * H]);
    const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
    line.setAttribute('d', path);
    area.setAttribute('d', `${path} L${W} ${H} L0 ${H} Z`);
    avg.textContent = `${Math.round(d.reduce((a, b) => a + b, 0) / d.length)} bpm`;
  };
  let n = 0;
  const loop = looper((at) => {
    draw(sets[n++ % sets.length]);
    const len = line.getTotalLength();
    line.style.transition = 'none'; line.style.strokeDasharray = len; line.style.strokeDashoffset = len; area.style.opacity = 0;
    at(60, () => { line.style.transition = 'stroke-dashoffset 1.6s cubic-bezier(.2,.8,.2,1)'; line.style.strokeDashoffset = 0; });
    at(1300, () => { area.style.opacity = 1; });
    return 5200;
  });
  return { ...loop, still() { draw(sets[0]); } };
}

const KINDS = { type: typeDemo, lock: lockDemo, notes: notesDemo, care: careDemo, report: reportDemo };

export function initDemos({ reduced }) {
  for (const el of document.querySelectorAll('[data-demo]')) {
    const demo = KINDS[el.dataset.demo]?.(el);
    if (!demo) continue;
    demo.still();
    if (reduced) continue;
    new IntersectionObserver(([e]) => (e.isIntersecting ? demo.start() : demo.stop()), { threshold: 0.3 }).observe(el);
  }
}

// The App tour: the phone animation reports its clock; the matching step
// lights up with a progress bar, and tapping a step jumps the phone there.
export function initTour() {
  const frame = document.querySelector('.tour iframe.demo');
  const steps = [...document.querySelectorAll('.tstep')];
  if (!frame || !steps.length) return;
  const span = steps.map((b) => [parseFloat(b.dataset.from), parseFloat(b.dataset.to)]);
  let active = -1;
  const show = (t) => {
    const i = span.findIndex(([a, b]) => t >= a && t < b);
    if (i !== active) { steps.forEach((b, j) => b.classList.toggle('on', j === i)); active = i; }
    if (i >= 0) { const [a, b] = span[i]; steps[i].style.setProperty('--k', ((t - a) / (b - a)).toFixed(3)); }
  };
  addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== frame.contentWindow) return;
    if (typeof e.data?.baymaxDemo === 'number') show(e.data.baymaxDemo);
  });
  steps.forEach((b, i) => b.addEventListener('click', () => {
    frame.contentWindow?.postMessage({ baymaxSeek: span[i][0] + 0.02 }, location.origin);
    show(span[i][0] + 0.02);
  }));
}
