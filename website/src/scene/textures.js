// Canvas-drawn textures for the device: PCB silkscreen, chip markings,
// laser engraving, the OLED's pixel screen, glow and contact shadow.
// Every board is drawn in millimetres: origin at its back-left corner,
// x to the right, y toward the front (+z in the model).
import * as THREE from 'three';

let ANISO = 4;
export const setAnisotropy = (a) => { ANISO = a; };

export function canvasTexture(canvas, { srgb = true, nearest = false } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = ANISO;
  if (nearest) {
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
  }
  return t;
}

export function mmCanvas(w, d, s = 16) {
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(w * s));
  c.height = Math.max(2, Math.round(d * s));
  const ctx = c.getContext('2d');
  ctx.scale(c.width / w, c.height / d);
  return { c, ctx };
}

// ---------- drawing helpers (all in mm) ----------
export const silk = '#f4f7f5';

export function text(ctx, str, x, y, size, { color = silk, align = 'left', weight = 600, font = 'Figtree, Arial, sans-serif', rot = 0, base = 'middle' } = {}) {
  ctx.save();
  ctx.translate(x, y);
  if (rot) ctx.rotate(rot);
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = base;
  ctx.fillText(str, 0, 0);
  ctx.restore();
}

export function pad(ctx, x, y, r = 0.85, ring = 0.55, color = '#d8b25a') {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#1a1a1a';
  ctx.beginPath(); ctx.arc(x, y, r - ring, 0, Math.PI * 2); ctx.fill();
}

export function squarePad(ctx, x, y, w, h, color = '#d8b25a') {
  ctx.fillStyle = color;
  ctx.fillRect(x - w / 2, y - h / 2, w, h);
}

export function mountHole(ctx, x, y, r = 1.6) {
  ctx.fillStyle = '#d8b25a';
  ctx.beginPath(); ctx.arc(x, y, r + 0.9, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#050607';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

export function rect(ctx, x, y, w, h, color = silk, lw = 0.16) {
  ctx.strokeStyle = color; ctx.lineWidth = lw;
  ctx.strokeRect(x, y, w, h);
}

export function traces(ctx, paths, color, lw = 0.32) {
  ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (const p of paths) {
    ctx.beginPath(); ctx.moveTo(p[0][0], p[0][1]);
    for (let i = 1; i < p.length; i++) ctx.lineTo(p[i][0], p[i][1]);
    ctx.stroke();
  }
}

export function vias(ctx, pts, r = 0.35) {
  for (const [x, y] of pts) {
    ctx.fillStyle = '#c9a54e';
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.arc(x, y, r * 0.45, 0, Math.PI * 2); ctx.fill();
  }
}

// deterministic random for repeatable detail
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function lighten(hex, amt) {
  const c = new THREE.Color(hex);
  const hsl = {}; c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.min(1, Math.max(0, hsl.l + amt)));
  return '#' + c.getHexString();
}

// A tiny chip face: package body with printed marking and a pin-1 dot.
export function chipTexture(w, d, lines, { color = '#16181b', ink = '#9aa3a8', dot = true } = {}) {
  const { c, ctx } = mmCanvas(w, d, 48);
  ctx.fillStyle = color; ctx.fillRect(0, 0, w, d);
  const g = ctx.createLinearGradient(0, 0, w, d);
  g.addColorStop(0, 'rgba(255,255,255,0.05)'); g.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, d);
  const size = Math.min(d / (lines.length + 1.6), w / 7);
  lines.forEach((l, i) => text(ctx, l, w / 2, d / 2 + (i - (lines.length - 1) / 2) * size * 1.25, size, { color: ink, align: 'center', weight: 600, font: 'JetBrains Mono, monospace' }));
  if (dot) { ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.arc(Math.min(w, d) * 0.16, Math.min(w, d) * 0.16, Math.min(w, d) * 0.07, 0, Math.PI * 2); ctx.fill(); }
  return canvasTexture(c);
}

// Laser engraving on clear acrylic: frosted white strokes on transparent.
export function engraveTexture(w, h, draw, s = 20) {
  const { c, ctx } = mmCanvas(w, h, s);
  draw(ctx, w, h);
  const t = canvasTexture(c);
  return t;
}

// Soft contact shadow / glow disc.
export function radialTexture(stops, size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) g.addColorStop(o, col);
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  return canvasTexture(c);
}

// ---------- OLED: SSD1306, 128 x 64, driven like the firmware ----------
// Text is drawn with a pixel font at the firmware's cursor positions
// (size 1 = 6x8 cells, size 2 = 12x16) and thresholded to on/off pixels.
export class OledScreen {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 128; this.canvas.height = 64;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.texture = canvasTexture(this.canvas, { nearest: true });
    this.key = '';
    this.fontReady = false;
    const f = '8px "Press Start 2P"';
    if (document.fonts?.load) document.fonts.load(f).then(() => { this.fontReady = true; const k = this.key; this.key = ''; this.lastLines && this.show(this.lastLines, k + '*'); }).catch(() => {});
  }
  // lines: [{ t: 'text', x, y, s: 1|2 }], bars: [{ x, y, w, h, fill }]
  show(lines, key) {
    if (key === this.key) return;
    this.key = key; this.lastLines = lines;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'top';
    for (const l of lines) {
      if (l.rect) {
        const [x, y, w, h, fill] = l.rect;
        if (fill) ctx.fillRect(x, y, w, h);
        else { ctx.fillRect(x, y, w, 1); ctx.fillRect(x, y + h - 1, w, 1); ctx.fillRect(x, y, 1, h); ctx.fillRect(x + w - 1, y, 1, h); }
        continue;
      }
      if (l.icon === 'heart') { this.heart(l.x, l.y); continue; }
      const s = l.s || 1;
      ctx.save();
      // Press Start 2P is an 8x8 cell; squeeze to the GFX font's 6x8 cell.
      ctx.setTransform(0.75 * s, 0, 0, s, l.x, l.y);
      ctx.font = '8px "Press Start 2P", monospace';
      ctx.fillText(l.t, 0, 0);
      ctx.restore();
    }
    // threshold to pure on/off pixels with a faint OLED bloom colour
    const img = ctx.getImageData(0, 0, 128, 64);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const on = d[i] > 110;
      d[i] = on ? 196 : 3; d[i + 1] = on ? 246 : 6; d[i + 2] = on ? 255 : 9; d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    this.texture.needsUpdate = true;
  }
  heart(x, y) {
    const rows = ['01100110', '11111111', '11111111', '01111110', '00111100', '00011000'];
    rows.forEach((r, j) => [...r].forEach((b, i) => { if (b === '1') this.ctx.fillRect(x + i, y + j, 1, 1); }));
  }
}
