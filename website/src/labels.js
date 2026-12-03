// Callouts for the exploded device: each part's anchor is projected every
// frame; labels stack in two columns beside the device and a leader runs
// from the anchor dot to the label. On narrow screens: numbered pins + sheet.

export class Labels {
  constructor(root, stage) {
    this.root = root;
    this.stage = stage;
    this.items = [];
    this.hover = null;
    this.selected = null;
    this.visible = 0;
    this.svg = root.querySelector('svg.leaders');
    this.sheet = root.querySelector('.label-sheet');
    const defs = stage.device.labels;
    defs.forEach((d, i) => {
      const num = String(i + 1).padStart(2, '0');
      const card = document.createElement('button');
      card.className = 'callout';
      card.type = 'button';
      card.innerHTML = `<span class="callout-num">${num}</span><span class="callout-body"><b>${d.name}</b><small>${d.sub}</small><span class="callout-desc">${d.desc}</span></span>`;
      const dot = document.createElement('button');
      dot.className = 'pin'; dot.type = 'button';
      dot.setAttribute('aria-label', d.name);
      dot.innerHTML = `<span>${i + 1}</span>`;
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      this.svg.appendChild(path);
      root.appendChild(card); root.appendChild(dot);
      const item = { def: d, card, dot, path, x: 0, y: 0, tx: 0, ty: 0, init: false, side: 1, w: 0, h: 0, i };
      const enter = () => { this.hover = d.id; };
      const leave = () => { if (this.hover === d.id) this.hover = null; };
      card.addEventListener('pointerenter', enter); card.addEventListener('pointerleave', leave);
      card.addEventListener('focus', enter); card.addEventListener('blur', leave);
      dot.addEventListener('click', () => this.select(d.id));
      this.items.push(item);
    });
    this.measure();
    window.addEventListener('resize', () => this.measure());
  }

  select(id) {
    this.selected = id;
    const it = this.items.find((x) => x.def.id === id);
    if (!it || !this.sheet) return;
    this.sheet.querySelector('.sheet-num').textContent = String(it.i + 1).padStart(2, '0');
    this.sheet.querySelector('.sheet-name').textContent = it.def.name;
    this.sheet.querySelector('.sheet-sub').textContent = it.def.sub;
    this.sheet.querySelector('.sheet-desc').textContent = it.def.desc;
    for (const x of this.items) x.dot.classList.toggle('on', x.def.id === id);
  }

  measure() {
    this.compact = window.innerWidth < 860;
    this.root.classList.toggle('compact', this.compact);
    for (const it of this.items) { it.w = it.card.offsetWidth || 200; it.h = it.card.offsetHeight || 40; }
    if (this.compact && !this.selected) this.select(this.items[0]?.def.id);
  }

  get highlight() { return this.visible > 0.5 ? (this.hover || (this.compact ? this.selected : null)) : null; }

  update(dt, opacity) {
    this.visible = opacity;
    this.root.style.opacity = opacity.toFixed(3);
    this.root.style.visibility = opacity > 0.01 ? 'visible' : 'hidden';
    if (opacity <= 0.01) { for (const it of this.items) it.init = false; return; }
    const W = window.innerWidth, H = window.innerHeight;
    const pts = this.items.map((it) => ({ it, p: this.stage.project(it.def.anchor) }));
    if (this.compact) {
      for (const { it, p } of pts) {
        const on = p.z < 1;
        it.dot.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
        it.dot.style.opacity = on ? '1' : '0';
        it.path.setAttribute('d', '');
      }
      return;
    }
    const cx = pts.reduce((s, q) => s + q.p.x, 0) / pts.length;
    const left = [], right = [];
    for (const q of pts) (q.p.x < cx ? left : right).push(q);
    // keep the columns balanced
    while (left.length - right.length > 1) { left.sort((a, b) => b.p.x - a.p.x); right.push(left.shift()); }
    while (right.length - left.length > 1) { right.sort((a, b) => a.p.x - b.p.x); left.push(right.shift()); }
    const minL = Math.min(...left.map((q) => q.p.x)), maxR = Math.max(...right.map((q) => q.p.x));
    const gap = 96;
    const colW = this.items[0]?.w || 200;
    const colL = Math.max(32 + colW, minL - gap); // right edge of the left column
    const colR = Math.min(W - 32 - colW, maxR + gap); // left edge of the right column
    const k = this.items.every((x) => x.init) ? 1 - Math.exp(-dt * 12) : 1;
    for (const [list, side] of [[left, -1], [right, 1]]) {
      list.sort((a, b) => a.p.y - b.p.y);
      // relax vertical positions
      const ys = list.map((q) => q.p.y);
      const hs = list.map((q) => q.it.h + 30);
      for (let iter = 0; iter < 30; iter++) {
        for (let i = 1; i < ys.length; i++) {
          const need = ys[i - 1] + (hs[i - 1] + hs[i]) / 2 - ys[i];
          if (need > 0) { ys[i] += need / 2; ys[i - 1] -= need / 2; }
        }
      }
      const top = 104, bottom = H - 56;
      const shiftDown = Math.max(0, top - (ys[0] - hs[0] / 2));
      const shiftUp = Math.max(0, (ys[ys.length - 1] + hs[hs.length - 1] / 2) - bottom);
      for (let i = 0; i < ys.length; i++) ys[i] += shiftDown - shiftUp;
      list.forEach((q, i) => {
        const it = q.it;
        it.side = side;
        const x = side < 0 ? colL - it.w : colR;
        it.tx = x; it.ty = ys[i] - it.h / 2;
        if (!it.init) { it.x = it.tx; it.y = it.ty; it.init = true; }
        it.x += (it.tx - it.x) * k; it.y += (it.ty - it.y) * k;
        it.card.style.transform = `translate(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px)`;
        it.card.classList.toggle('left', side < 0);
        it.card.style.transitionDelay = `${it.i * 30}ms`;
        const on = q.p.z < 1;
        it.card.style.opacity = on ? '' : '0';
        it.dot.style.transform = `translate(${q.p.x.toFixed(1)}px, ${q.p.y.toFixed(1)}px)`;
        // leader: anchor -> elbow -> card edge
        const ly = it.y + 11; // level with the part name
        const ex = side < 0 ? it.x + it.w + 12 : it.x - 12;
        const elbowX = side < 0 ? ex + 26 : ex - 26;
        it.path.setAttribute('d', `M${q.p.x.toFixed(1)} ${q.p.y.toFixed(1)} L${elbowX.toFixed(1)} ${ly.toFixed(1)} L${ex.toFixed(1)} ${ly.toFixed(1)}`);
        it.path.classList.toggle('on', this.hover === it.def.id);
        it.card.classList.toggle('on', this.hover === it.def.id);
      });
    }
  }
}
