// Scroll director: maps the page's scroll position to a camera pose and to
// the device's state (OLED text, finger, IR, Bluetooth, servo, tablet).
// Every number shown comes from the firmware's real constants.

const POSES = {
  hero: { az: -34, el: 21, dist: 790, tx: 0, ty: 38, tz: 4, sx: 0.245, sy: 0.02, syM: 0.2, explode: 0, spin: 1, exit: 0 },
  why: { az: 40, el: 27, dist: 720, tx: 0, ty: 36, tz: 0, sx: -0.235, sy: 0, syM: 0.22, explode: 0, spin: 0.5, exit: 0 },
  anat0: { az: -30, el: 26, dist: 720, tx: 0, ty: 40, tz: 0, sx: 0, sy: 0, syM: 0.15, explode: 0, spin: 0, exit: 0 },
  anat1: { az: -40, el: 29, dist: 1000, tx: 8, ty: 88, tz: 0, sx: 0, sy: 0.01, syM: 0.12, explode: 1, spin: 0, exit: 0 },
  anat2: { az: 40, el: 29, dist: 1000, tx: 8, ty: 88, tz: 0, sx: 0, sy: 0.01, syM: 0.12, explode: 1, spin: 0, exit: 0 },
  anat3: { az: 14, el: 30, dist: 720, tx: 0, ty: 40, tz: 0, sx: 0, sy: 0, syM: 0.15, explode: 0, spin: 0, exit: 0 },
  check0: { az: -24, el: 38, dist: 500, tx: 0, ty: 70, tz: 50, sx: 0.22, sy: 0.02, syM: 0.2, explode: 0, spin: 0, exit: 0 },
  check1: { az: 16, el: 36, dist: 500, tx: 16, ty: 72, tz: 50, sx: 0.22, sy: 0.02, syM: 0.2, explode: 0, spin: 0, exit: 0 },
  check2: { az: -40, el: 29, dist: 660, tx: 0, ty: 46, tz: 20, sx: 0.22, sy: 0.075, syM: 0.2, explode: 0, spin: 0, exit: 0 },
  disp0: { az: 62, el: 24, dist: 620, tx: 18, ty: 38, tz: -28, sx: -0.19, sy: 0, syM: 0.2, explode: 0, spin: 0, exit: 0 },
  disp1: { az: 72, el: 17, dist: 520, tx: 36, ty: 30, tz: -22, sx: -0.19, sy: 0, syM: 0.2, explode: 0, spin: 0, exit: 0 },
  gone: { az: 90, el: 12, dist: 560, tx: 36, ty: 30, tz: -22, sx: -0.19, sy: 0, syM: 0.2, explode: 0, spin: 0, exit: 1 },
};

// keyframes: [sectionId, progress (0..1 of its sticky range) or 'center', pose]
const KEYS = [
  ['hero', 0, 'hero'],
  ['why', 'center', 'why'],
  ['anatomy', 0, 'anat0'],
  ['anatomy', 0.26, 'anat1'],
  ['anatomy', 0.6, 'anat2'],
  ['anatomy', 0.8, 'anat2'],
  ['anatomy', 1, 'anat3'],
  ['checkup', 0, 'check0'],
  ['checkup', 0.36, 'check0'],
  ['checkup', 0.44, 'check1'],
  ['checkup', 0.6, 'check1'],
  ['checkup', 0.7, 'check2'],
  ['checkup', 1, 'check2'],
  ['dispense', 0, 'disp0'],
  ['dispense', 1, 'disp1'],
  ['walls', 'enter', 'gone'],
];

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const smooth = (t) => t * t * (3 - 2 * t);
const lin = (x, a, b) => clamp((x - a) / (b - a));

export class Director {
  constructor() {
    this.sections = {};
    this.keys = [];
    this.scroll = 0;
    this.measure();
  }

  measure() {
    const vh = window.innerHeight;
    this.vh = vh;
    for (const id of ['hero', 'why', 'anatomy', 'checkup', 'dispense', 'walls']) {
      const el = document.getElementById(id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const top = r.top + window.scrollY;
      const h = el.offsetHeight;
      this.sections[id] = { top, h, range: Math.max(1, h - vh) };
    }
    this.keys = KEYS.map(([id, p, pose]) => {
      const s = this.sections[id];
      let y;
      if (p === 'center') y = s.top + s.h / 2 - vh / 2;
      else if (p === 'enter') y = s.top - vh * 0.55;
      else y = s.top + p * s.range;
      return { y, pose: POSES[pose] };
    }).sort((a, b) => a.y - b.y);
  }

  progress(id, y) {
    const s = this.sections[id];
    if (!s) return 0;
    return clamp((y - s.top) / s.range);
  }

  // returns { pose, fx, scroll, local }
  at(y) {
    this.scroll = y / Math.max(1, document.documentElement.scrollHeight - this.vh);
    // pose
    const k = this.keys;
    let pose;
    if (y <= k[0].y) pose = { ...k[0].pose };
    else if (y >= k[k.length - 1].y) pose = { ...k[k.length - 1].pose };
    else {
      let i = 0; while (i < k.length - 1 && k[i + 1].y < y) i++;
      const a = k[i], b = k[i + 1];
      const t = smooth(clamp((y - a.y) / Math.max(1, b.y - a.y)));
      pose = {};
      for (const key of Object.keys(a.pose)) pose[key] = a.pose[key] + (b.pose[key] - a.pose[key]) * t;
    }

    const pa = this.progress('anatomy', y);
    const pc = this.progress('checkup', y);
    const pd = this.progress('dispense', y);
    const inCheck = y >= this.sections.checkup.top - this.vh * 0.3 && y <= this.sections.checkup.top + this.sections.checkup.h - this.vh * 0.5;
    const inDisp = y >= this.sections.dispense.top - this.vh * 0.3 && y <= this.sections.dispense.top + this.sections.dispense.h;

    const fx = {
      oled: screens.connected(),
      finger: 0, beat: 0, bpm: 72, ir: 0, bt: 0, btConnected: true,
      servo: [90, 90, 90], pill: 0, highlight: null,
      labels: smooth(lin(pa, 0.16, 0.26)) * (1 - smooth(lin(pa, 0.84, 0.92))),
      checkStep: -1, dispStep: -1, pc, pd, pa,
    };

    if (inCheck) {
      const p = pc;
      fx.checkStep = p < 0.12 ? 0 : p < 0.38 ? 1 : p < 0.62 ? 2 : p < 0.82 ? 3 : 4;
      fx.finger = smooth(lin(p, 0.08, 0.16)) * (1 - smooth(lin(p, 0.34, 0.4)));
      fx.beat = smooth(lin(p, 0.15, 0.19)) * (1 - smooth(lin(p, 0.33, 0.36)));
      fx.ir = smooth(lin(p, 0.42, 0.47)) * (1 - smooth(lin(p, 0.58, 0.62)));
      fx.bt = smooth(lin(p, 0.64, 0.68)) * (1 - smooth(lin(p, 0.8, 0.84)));
      if (p < 0.06) fx.oled = screens.connected();
      else if (p < 0.08) fx.oled = screens.big('Put finger', 'on sensor');
      else if (p < 0.15) fx.oled = screens.big('Put finger', 'on sensor');
      else if (p < 0.19) fx.oled = screens.big('Finger OK', 'Measuring...');
      else if (p < 0.34) {
        const k = lin(p, 0.19, 0.34);
        const hr = Math.round(58 + 14 * smooth(Math.min(1, k * 1.6)));
        const sp = Math.round(93 + 5 * smooth(Math.min(1, k * 1.3)));
        fx.oled = screens.hr(hr, sp, Math.round(k * 20));
      } else if (p < 0.42) fx.oled = screens.big('Now measure', 'temperature');
      else if (p < 0.47) fx.oled = screens.big('Put head', 'near sensor');
      else if (p < 0.6) {
        const k = lin(p, 0.47, 0.6);
        fx.oled = screens.temp(31.9 + 1.71 * smooth(Math.min(1, k * 1.5)), Math.round(k * 20));
      } else if (p < 0.82) fx.oled = screens.results(72, 98, 33.6);
      else fx.oled = screens.connected();
    }

    if (inDisp) {
      const p = pd;
      // compartment 1: servo 0 turns 90 -> 160, holds, returns
      const open = smooth(lin(p, 0.18, 0.34));
      const close = smooth(lin(p, 0.78, 0.92));
      fx.servo[0] = 90 + 70 * open * (1 - close);
      fx.pill = p > 0.3 ? Math.min(1, lin(p, 0.3, 0.74)) : 0;
      fx.dispStep = p < 0.14 ? 0 : p < 0.3 ? 1 : p < 0.76 ? 2 : 3;
      if (p >= 0.14 && p < 0.92) fx.oled = screens.big('Dispensing', 'medicine...');
    }
    return { pose, fx, scroll: this.scroll, y };
  }
}

// ---- OLED screens (firmware cursor positions; size 1 = 6x8, size 2 = 12x16)
const screens = {
  connected: () => ({ key: 'conn', lines: [{ t: 'BT: Connected', x: 0, y: 10 }, { t: 'Waiting for app', x: 0, y: 25 }, { t: 'command...', x: 0, y: 40 }] }),
  big: (a, b) => ({ key: 'big' + a + b, lines: [{ t: a, x: 0, y: 10, s: 2 }, { t: b, x: 0, y: 35, s: 2 }] }),
  hr: (hr, sp, n) => ({ key: `hr${hr}-${sp}-${n}`, lines: [{ t: 'HR & SpO2', x: 0, y: 0 }, { t: `HR: ${hr} bpm`, x: 0, y: 15 }, { t: `SpO2: ${sp}%`, x: 0, y: 30 }, { t: `Samples: ${n}`, x: 0, y: 50 }, { icon: 'heart', x: 118, y: 1 }] }),
  temp: (t, n) => ({ key: `t${t.toFixed(2)}-${n}`, lines: [{ t: 'Measuring Temp', x: 0, y: 0 }, { t: `Temp: ${t.toFixed(2)} C`, x: 0, y: 20 }, { t: `Samples: ${n}`, x: 0, y: 40 }] }),
  results: (hr, sp, t) => ({ key: 'res', lines: [{ t: '=== RESULTS ===', x: 0, y: 0 }, { t: `HR: ${hr} bpm`, x: 0, y: 15 }, { t: `SpO2: ${sp}%`, x: 0, y: 28 }, { t: `Temp: ${t.toFixed(1)} C`, x: 0, y: 41 }] }),
};
