// Liquid glass for the page chrome. In Chromium the backdrop is refracted
// through an SVG displacement map built for each element's exact size and
// corner radius (a lens profile at the rim, like the app's shader), with a
// slight colour split on strong glass. Other browsers get frosted glass.

const SVG_NS = 'http://www.w3.org/2000/svg';
const supported = (() => {
  const brands = navigator.userAgentData?.brands || [];
  const chromium = brands.some((b) => /Chromium|Google Chrome|Microsoft Edge/i.test(b.brand));
  return chromium && CSS.supports('backdrop-filter', 'blur(1px)');
})();

let defs;
const cache = new Map();
let counter = 0;

function ensureDefs() {
  if (defs) return defs;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '0'); svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.position = 'absolute';
  defs = document.createElementNS(SVG_NS, 'defs');
  svg.appendChild(defs);
  document.body.appendChild(svg);
  return defs;
}

// displacement map: R/G encode where to sample from (inward at the rim)
function mapFor(w, h, r, bezel) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const hw = w / 2, hh = h / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - hw, py = y + 0.5 - hh;
      const qx = Math.abs(px) - (hw - r), qy = Math.abs(py) - (hh - r);
      const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
      const sd = Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r; // < 0 inside
      let nx = 0, ny = 0;
      if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy) || 1; nx = qx / l; ny = qy / l; }
      else if (qx > qy) nx = 1; else ny = 1;
      nx *= Math.sign(px) || 1; ny *= Math.sign(py) || 1;
      const depth = -sd; // distance from the rim, inward
      let t = 1 - Math.min(1, Math.max(0, depth / bezel));
      t = t * t * (1.35 - 0.35 * t); // lens profile: strongest right at the rim
      const i = (y * w + x) * 4;
      d[i] = 128 - nx * t * 127;
      d[i + 1] = 128 - ny * t * 127;
      d[i + 2] = 128;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

function filterFor(w, h, r, strong) {
  w = Math.max(8, Math.round(w)); h = Math.max(8, Math.round(h)); r = Math.min(Math.round(r), Math.floor(Math.min(w, h) / 2));
  const bezel = Math.max(8, Math.min(strong ? 30 : 22, Math.min(w, h) * 0.32));
  const scale = Math.round(Math.min(strong ? 54 : 36, bezel * (strong ? 1.9 : 1.5)));
  const key = `${w}x${h}r${r}${strong ? 's' : ''}`;
  if (cache.has(key)) return cache.get(key);
  const id = `lg${++counter}`;
  const f = document.createElementNS(SVG_NS, 'filter');
  f.setAttribute('id', id);
  f.setAttribute('x', '0'); f.setAttribute('y', '0');
  f.setAttribute('width', String(w)); f.setAttribute('height', String(h));
  f.setAttribute('filterUnits', 'userSpaceOnUse');
  f.setAttribute('color-interpolation-filters', 'sRGB');
  const href = mapFor(w, h, r, bezel);
  const disp = (sc, res) => `<feDisplacementMap in="SourceGraphic" in2="map" scale="${sc}" xChannelSelector="R" yChannelSelector="G" result="${res}"/>`;
  f.innerHTML = `<feImage href="${href}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="map"/>` +
    (strong
      ? `${disp(scale, 'dr')}${disp(Math.round(scale * 1.07), 'dg')}${disp(Math.round(scale * 1.14), 'db')}` +
        `<feColorMatrix in="dr" type="matrix" values="1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" result="r"/>` +
        `<feColorMatrix in="dg" type="matrix" values="0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0" result="g"/>` +
        `<feColorMatrix in="db" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0" result="b"/>` +
        `<feBlend in="r" in2="g" mode="screen" result="rg"/><feBlend in="rg" in2="b" mode="screen"/>`
      : disp(scale, 'out'));
  ensureDefs().appendChild(f);
  cache.set(key, id);
  return id;
}

export function initLiquidGlass(root = document) {
  document.documentElement.classList.toggle('liquid', supported);
  if (!supported) return { refresh() {} };
  const els = new Set();
  const apply = (el) => {
    const rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return;
    const cs = getComputedStyle(el);
    const r = parseFloat(cs.borderTopLeftRadius) || 0;
    const strong = el.dataset.liquid === 'strong';
    const frost = el.dataset.frost ?? (strong ? '0.6' : '2.5');
    const id = filterFor(el.offsetWidth, el.offsetHeight, r, strong);
    el.style.backdropFilter = `url(#${id}) blur(${frost}px) saturate(1.65) brightness(1.04)`;
  };
  const ro = new ResizeObserver((entries) => { for (const e of entries) apply(e.target); });
  const scan = () => {
    root.querySelectorAll('[data-liquid]').forEach((el) => { if (!els.has(el)) { els.add(el); ro.observe(el); } });
  };
  scan();
  return { refresh: scan };
}

// pointer sheen: glass catches light where the pointer is
export function initSheen() {
  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest?.('.glass');
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${((e.clientX - r.left) / r.width * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${((e.clientY - r.top) / r.height * 100).toFixed(1)}%`);
  }, { passive: true });
}
