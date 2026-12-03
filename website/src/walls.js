// The six safety walls, as an interactive run. Each scenario's outcome is the
// one Baymax's rule engine and its tests give (docs: Phase-I report, Tables 4-8).

export const SCENARIOS = [
  {
    id: 'fever', chip: 'Fever 38.6 °C + sneezing',
    input: ['38.6 °C · SpO₂ 98 % · 76 bpm', 'Symptoms: fever, sneezing', 'Answer: “None of the above”'],
    stop: 0, mods: {},
    grade: 'ok', badge: 'Self-care',
    title: 'Paracetamol 650 mg + Cetirizine 10 mg',
    text: 'Case C01-A, fever with cold or allergy symptoms. Every wall passes, so both are released from compartments 1 and 2.',
  },
  {
    id: 'spo2', chip: 'SpO₂ 88 %',
    input: ['36.9 °C · SpO₂ 88 % · 92 bpm', 'Symptoms: tiredness'],
    stop: 1, mods: {},
    grade: 'sos', badge: 'Get help now',
    title: 'Every medicine blocked',
    text: 'SpO₂ under 90 % is an emergency. The check-up stops at once, with a one-tap call to 112 and directions to the nearest hospital.',
  },
  {
    id: 'chest', chip: 'Chest tightness',
    input: ['37.0 °C · SpO₂ 97 % · 88 bpm', 'Symptoms: chest tightness, headache'],
    stop: 2, mods: {},
    grade: 'sos', badge: 'Get help now',
    title: 'Red flag: possible heart or lung cause',
    text: 'A red-flag symptom stops the check-up and blocks every medicine, whatever else was reported.',
  },
  {
    id: 'ulcer', chip: 'Migraine + stomach ulcer',
    input: ['36.8 °C · SpO₂ 98 % · 74 bpm', 'Symptoms: migraine', 'Profile: stomach ulcer'],
    stop: 0, mods: { 3: 'Ibuprofen blocked' },
    grade: 'ok', badge: 'Self-care',
    title: 'Paracetamol 650 mg — not ibuprofen',
    text: 'The ulcer in the profile blocks ibuprofen at wall 3, so the engine switches to paracetamol instead of stopping.',
  },
  {
    id: 'child', chip: 'Age 9, fever',
    input: ['38.4 °C · SpO₂ 98 % · 104 bpm', 'Symptoms: fever', 'Profile: age 9'],
    stop: 4, mods: {},
    grade: 'warn', badge: 'See a doctor',
    title: 'Adult doses only',
    text: 'Under 12, every medicine is blocked and Baymax refers to a doctor.',
  },
  {
    id: 'liver', chip: 'Answers “liver disease”',
    input: ['38.6 °C · SpO₂ 98 % · 80 bpm', 'Symptoms: fever, sneezing', 'Answer: “Liver disease or heavy alcohol use”'],
    stop: 5, mods: {},
    grade: 'warn', badge: 'See a doctor',
    title: 'Paracetamol is unsafe here',
    text: 'The verification question uncovers the risk. An answer Baymax can’t interpret is treated as a risk too, never as “none”.',
  },
  {
    id: 'dose', chip: 'Paracetamol 2 h ago',
    input: ['38.2 °C · SpO₂ 98 % · 82 bpm', 'Symptoms: fever', 'Last dose: paracetamol, 2 h ago'],
    stop: 6, mods: {},
    grade: 'wait', badge: 'Not yet',
    title: 'Next dose in 4 h 0 min',
    text: 'Paracetamol needs at least 6 h between doses, at most 3 tablets (1,950 mg) a day. The compartment stays shut.',
  },
];

export const WALLS = ['Vital signs', 'Red flags', 'Contra­indications', 'Age & complexity', 'Safety question', 'Dose lock'];

export function initWalls(root, { reduced }) {
  const chips = root.querySelector('.scenarios');
  const track = root.querySelector('.walls-track');
  const orb = root.querySelector('.orb');
  const result = root.querySelector('.walls-result');
  const inputs = root.querySelector('.walls-input');
  const walls = [...root.querySelectorAll('.wall')];
  let run = 0;
  let current = null;

  SCENARIOS.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'tab'; b.textContent = s.chip;
    b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', 'false');
    b.addEventListener('click', () => play(s));
    chips.appendChild(b);
    s.btn = b;
  });

  const xOf = (i) => { // centre x of wall i (1..6) within the track, and the ends
    const tr = track.getBoundingClientRect();
    if (i <= 0) return 10;
    if (i >= 7) return tr.width - 10;
    const w = walls[i - 1].getBoundingClientRect();
    return w.left - tr.left + w.width / 2;
  };

  function setResult(s, visible) {
    result.classList.toggle('show', visible);
    if (!visible) return;
    result.dataset.grade = s.grade;
    result.querySelector('.res-badge').textContent = s.badge;
    result.querySelector('.res-title').textContent = s.title;
    result.querySelector('.res-text').textContent = s.text;
    result.querySelector('.res-where').textContent = s.stop ? `Stopped at wall ${s.stop} · ${WALLS[s.stop - 1].replace('­', '')}` : 'Passed all six walls';
  }

  function play(s) {
    current = s;
    const id = ++run;
    for (const x of SCENARIOS) { x.btn.classList.toggle('on', x === s); x.btn.setAttribute('aria-checked', String(x === s)); }
    inputs.innerHTML = s.input.map((l) => `<span>${l}</span>`).join('');
    setResult(s, false);
    walls.forEach((w) => { w.classList.remove('pass', 'stop', 'mod'); w.querySelector('.wall-tag')?.remove(); });
    orb.className = 'orb';
    const end = s.stop ? s.stop : 7;
    const speed = reduced ? 1e6 : 520; // px per second
    let x = xOf(0);
    let lastWall = 0;
    let bounce = 0;
    let t0 = performance.now();
    orb.style.transform = `translate(${x}px, -50%)`;
    const step = (now) => {
      if (id !== run) return;
      const dt = Math.min(0.05, (now - t0) / 1000); t0 = now;
      const stopX = s.stop ? xOf(s.stop) - 26 : xOf(7);
      if (!bounce) {
        x = Math.min(stopX, x + speed * dt);
        // mark walls as they're crossed
        for (let i = lastWall + 1; i <= 6; i++) {
          if (x >= xOf(i) - 6 && (!s.stop || i < s.stop)) {
            lastWall = i;
            walls[i - 1].classList.add('pass');
            if (s.mods[i]) {
              walls[i - 1].classList.add('mod');
              const tag = document.createElement('span'); tag.className = 'wall-tag'; tag.textContent = s.mods[i];
              walls[i - 1].appendChild(tag);
            }
          }
        }
        if (x >= stopX) {
          if (s.stop) { walls[s.stop - 1].classList.add('stop'); orb.classList.add('stopped'); bounce = now; }
          else { orb.classList.add('done'); setResult(s, true); return; }
        }
      } else {
        const k = (now - bounce) / 1000;
        const off = reduced ? 0 : Math.sin(Math.min(1, k * 2.2) * Math.PI) * 18 * Math.exp(-k * 3);
        x = stopX - off;
        if (k > 0.45 || reduced) { setResult(s, true); if (k > 0.9 || reduced) { orb.style.transform = `translate(${stopX}px, -50%)`; return; } }
      }
      orb.style.transform = `translate(${x.toFixed(1)}px, -50%)`;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // start the first scenario when the section first comes into view
  const io = new IntersectionObserver((es) => {
    if (es.some((e) => e.isIntersecting) && !current) play(SCENARIOS[0]);
  }, { threshold: 0.35 });
  io.observe(root);
  window.addEventListener('resize', () => { if (current) play(current); });
}
