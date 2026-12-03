// The Baymax device, built part by part at real size (1 unit = 1 mm).
// x: width (-60..60), y: up (floor at 0, lid top at 80), z: length (back -100 .. front +100).
// Front bay (z > 21.5): expansion board + ESP32, PCA9685, sensors on the lid.
// Back (z < 18.5): six compartments in three rows; under each row a servo turns
// a notched gate disc that releases one tablet onto a chute to the side tray.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as T from './textures.js';

const deg = Math.PI / 180;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ materials
function clearGlass(color, opacity) {
  return new THREE.MeshPhysicalMaterial({
    color, roughness: 0.05, metalness: 0, transparent: true, opacity, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    specularIntensity: 1, envMapIntensity: 0.85, side: THREE.DoubleSide,
  });
}
function makeMaterials() {
  const std = (color, roughness = 0.5, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const m = {
    // Clear acrylic is drawn as see-through glass, not with three's transmission:
    // transmission only shows opaque things behind it, so glass behind glass
    // would vanish. Premultiplied blending keeps reflections at full strength
    // while the panel only slightly tints what is behind it.
    acrylic: clearGlass(0x000000, 0.13),
    frosted: new THREE.MeshPhysicalMaterial({
      color: 0xd9eef2, roughness: 0.5, metalness: 0, transparent: true, opacity: 0.26, depthWrite: false,
      clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.9, side: THREE.DoubleSide,
    }),
    gate: new THREE.MeshPhysicalMaterial({
      color: 0x1fc2da, roughness: 0.16, metalness: 0, transparent: true, opacity: 0.55, depthWrite: false,
      clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.3, side: THREE.DoubleSide,
    }),
    servo: new THREE.MeshPhysicalMaterial({
      color: 0x3d6ee0, roughness: 0.3, metalness: 0, transmission: 0.55, thickness: 10, ior: 1.46,
      attenuationColor: new THREE.Color('#1d47b8'), attenuationDistance: 12, clearcoat: 0.5,
    }),
    black: std(0x16181b, 0.55),
    blackGloss: std(0x0b0c0e, 0.25),
    rubber: std(0x0c0d0e, 0.92),
    nylon: std(0xf1efe8, 0.5),
    gold: std(0xe2b65a, 0.24, 1),
    tin: std(0xd5d9dd, 0.26, 1),
    steel: std(0xb9bfc5, 0.32, 1),
    brass: std(0xc8a04e, 0.3, 1),
    alu: std(0xc9ced3, 0.22, 1),
    capSleeve: std(0x14306b, 0.42),
    terminal: std(0x1f8a4c, 0.45),
    jackBlack: std(0x101113, 0.6),
    yellowHdr: std(0xe8c52c, 0.45),
    redHdr: std(0xc2302a, 0.45),
    wire: {},
    pcbSide: {},
  };
  for (const [k, c] of Object.entries({ black: 0x1b1c1f, red: 0xd0312d, yellow: 0xf2c230, blue: 0x2d6fe0, green: 0x22a05a, white: 0xeeeeea, brown: 0x6b3a1f, orange: 0xf08a24, purple: 0x7d4bd6 })) {
    m.wire[k] = std(c, 0.38, 0, { envMapIntensity: 0.9 });
  }
  m.edge = new THREE.LineBasicMaterial({ color: 0xc8f7ff, transparent: true, opacity: 0.5, depthWrite: false });
  m.edgeSoft = new THREE.LineBasicMaterial({ color: 0xc8f7ff, transparent: true, opacity: 0.22, depthWrite: false });
  return m;
}

// ------------------------------------------------------------------ helpers
function boxGeo(w, h, d, r = 0) {
  if (r > 0) return new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 0.01, h / 2 - 0.01, d / 2 - 0.01));
  return new THREE.BoxGeometry(w, h, d);
}
// box from bounds
function bx(parent, mat, x0, x1, y0, y1, z0, z1, r = 0) {
  const m = new THREE.Mesh(boxGeo(x1 - x0, y1 - y0, z1 - z0, r), mat);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  parent.add(m);
  return m;
}
function cyl(parent, mat, r, h, x, y0, z, seg = 24, rTop = r) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, r, h, seg), mat);
  m.position.set(x, y0 + h / 2, z);
  parent.add(m);
  return m;
}
function edgesOf(geo, mat, threshold = 20) {
  return new THREE.LineSegments(new THREE.EdgesGeometry(geo, threshold), mat);
}

// Pins and header blocks as instanced meshes, one bank per assembly.
class Pins {
  constructor() { this.items = { pin: [], gold: [], base: [], red: [], yellow: [] }; }
  add(kind, x, y0, z, h, w = 0.64) { this.items[kind].push([x, y0, z, h, w]); }
  // a row of n male pins with black base, starting at (x, z) stepping (dx, dz)
  row(x, z, n, dx, dz, y0, { up = 6, down = 0, base = 2.5, kind = 'gold', baseKind = 'base' } = {}) {
    for (let i = 0; i < n; i++) {
      const px = x + dx * i, pz = z + dz * i;
      if (base) this.add(baseKind, px, y0, pz, base, 2.5);
      this.add(kind, px, y0 - down, pz, base + up + down);
    }
  }
  build(mats) {
    const g = new THREE.Group();
    const unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const matFor = { pin: mats.tin, gold: mats.gold, base: mats.black, red: mats.redHdr, yellow: mats.yellowHdr };
    const o = new THREE.Object3D();
    for (const [kind, list] of Object.entries(this.items)) {
      if (!list.length) continue;
      const im = new THREE.InstancedMesh(unit, matFor[kind], list.length);
      list.forEach(([x, y, z, h, w], i) => {
        o.position.set(x, y, z); o.scale.set(w, h, w); o.updateMatrix();
        im.setMatrixAt(i, o.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      g.add(im);
    }
    return g;
  }
}

// A printed circuit board: solder-mask body + silkscreen top drawn in mm.
// Local origin: board centre, bottom face at y = 0. at(x, z) maps board mm
// (origin back-left, z toward the front) to local coordinates.
function makeBoard(w, d, color, draw, { t = 1.6, s = 18 } = {}) {
  const g = new THREE.Group();
  const { c, ctx } = T.mmCanvas(w, d, s);
  ctx.fillStyle = color; ctx.fillRect(0, 0, w, d);
  // subtle mask sheen
  const gr = ctx.createLinearGradient(0, 0, w, d);
  gr.addColorStop(0, 'rgba(255,255,255,0.06)'); gr.addColorStop(1, 'rgba(0,0,0,0.10)');
  ctx.fillStyle = gr; ctx.fillRect(0, 0, w, d);
  draw?.(ctx, w, d);
  const tex = T.canvasTexture(c);
  const side = new THREE.MeshStandardMaterial({ color: T.lighten(color, -0.06), roughness: 0.6 });
  const body = new THREE.Mesh(boxGeo(w, t, d, 0.45), side);
  body.position.y = t / 2;
  const top = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.25, d - 0.25), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.42, metalness: 0.08 }));
  top.rotation.x = -Math.PI / 2; top.position.y = t + 0.012;
  g.add(body, top);
  g.userData = { w, d, t };
  g.at = (x, z) => [x - w / 2, z - d / 2];
  return g;
}

// tiny SMD parts scattered with intent (rows near chips)
function smd(parent, mats, list, y) {
  const res = new THREE.BoxGeometry(1.6, 0.5, 0.8);
  const cap = new THREE.BoxGeometry(1.6, 0.7, 0.8);
  const resMat = mats.black, capMat = new THREE.MeshStandardMaterial({ color: 0xb98a5a, roughness: 0.6 });
  const endGeo = new THREE.BoxGeometry(0.3, 0.52, 0.82);
  for (const [x, z, kind, rot = 0] of list) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(kind === 'c' ? cap : res, kind === 'c' ? capMat : resMat);
    body.position.y = (kind === 'c' ? 0.35 : 0.25);
    const e1 = new THREE.Mesh(endGeo, mats.tin); e1.position.set(-0.65, 0.26, 0);
    const e2 = e1.clone(); e2.position.x = 0.65;
    g.add(body, e1, e2);
    g.position.set(x, y, z); g.rotation.y = rot;
    parent.add(g);
  }
}

function chip(parent, w, h, d, x, y0, z, lines, mats, opts = {}) {
  const tex = T.chipTexture(w, d, lines, opts);
  const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 });
  const side = opts.sideMat || mats.blackGloss;
  const m = new THREE.Mesh(boxGeo(w, h, d, Math.min(0.25, h / 3)), [side, side, top, side, side, side]);
  m.position.set(x, y0 + h / 2, z);
  parent.add(m);
  return m;
}

// gull-wing legs along the long sides of an IC
function legs(parent, mats, x, y0, z, w, d, n, pitch, alongZ = true) {
  const geo = new THREE.BoxGeometry(alongZ ? 0.9 : 0.3, 0.25, alongZ ? 0.3 : 0.9);
  for (let i = 0; i < n; i++) {
    const off = (i - (n - 1) / 2) * pitch;
    for (const s of [-1, 1]) {
      const l = new THREE.Mesh(geo, mats.tin);
      if (alongZ) l.position.set(x + s * (w / 2 + 0.35), y0 + 0.12, z + off);
      else l.position.set(x + off, y0 + 0.12, z + s * (d / 2 + 0.35));
      parent.add(l);
    }
  }
}

function screwHead(parent, mats, x, y, z, r = 2.75, up = true) {
  const g = new THREE.Group();
  const head = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), mats.steel);
  head.scale.y = 0.55;
  const hex = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.42, r * 0.42, 0.4, 6), mats.blackGloss);
  hex.position.y = r * 0.53;
  g.add(head, hex);
  g.position.set(x, y, z);
  if (!up) g.rotation.x = Math.PI;
  parent.add(g);
  return g;
}

function hexStandoff(parent, mats, x, y0, z, h) {
  const s = cyl(parent, mats.brass, 2.7, h, x, y0, z, 6);
  s.rotation.y = Math.PI / 6;
  return s;
}

function elcap(parent, mats, x, y0, z, r, h) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 28), mats.capSleeve);
  body.position.y = h / 2;
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.003, r * 1.003, h * 0.92, 28, 1, true, -0.35, 0.7), new THREE.MeshStandardMaterial({ color: 0xd9e2f2, roughness: 0.5 }));
  stripe.position.y = h / 2;
  const top = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.92, r * 0.92, 0.2, 28), mats.alu);
  top.position.y = h + 0.05;
  const cross1 = new THREE.Mesh(new THREE.BoxGeometry(r * 1.4, 0.1, 0.25), mats.blackGloss); cross1.position.y = h + 0.17;
  const cross2 = cross1.clone(); cross2.rotation.y = Math.PI / 2;
  g.add(body, stripe, top, cross1, cross2);
  g.position.set(x, y0, z);
  parent.add(g);
  return g;
}

function ledSmd(parent, color, x, y0, z, mats, intensity = 0) {
  const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.3 });
  const m = bx(parent, mat, x - 0.8, x + 0.8, y0, y0 + 0.6, z - 0.4, z + 0.4);
  return m;
}

// Dupont female housing on a pin (vertical), bottom at y0
function dupont(parent, mats, x, y0, z, h = 14, w = 2.5) {
  const m = bx(parent, mats.black, x - w / 2, x + w / 2, y0, y0 + h, z - 1.25, z + 1.25, 0.2);
  return m;
}

// ------------------------------------------------------------------ device
export function buildDevice({ anisotropy = 4 } = {}) {
  T.setAnisotropy(anisotropy);
  const M = makeMaterials();
  const root = new THREE.Group();
  root.name = 'baymax';

  const W = 120, L = 200, H = 80, TH = 3;
  const X0 = -W / 2, X1 = W / 2, Z0 = -L / 2, Z1 = L / 2;
  const LID0 = H - TH; // 77
  const PART_Z0 = 18.5, PART_Z1 = 21.5;

  // assemblies, each with an explode vector and a stagger
  const asm = {};
  const A = (name, vec, delay = 0) => {
    const g = new THREE.Group(); g.name = name;
    g.userData.explode = vec; g.userData.delay = delay;
    asm[name] = g; root.add(g); return g;
  };
  const base = A('base', V(0, -26, 0), 0.16);
  const wallF = A('wallF', V(0, 0, 62), 0.08);
  const wallB = A('wallB', V(0, 0, -62), 0.08);
  const wallL = A('wallL', V(-58, 0, 0), 0.08);
  const wallR = A('wallR', V(52, 0, 0), 0.1);
  const tray = A('tray', V(104, 0, 0), 0.14);
  const lid = A('lid', V(0, 122, 0), 0);
  const partition = A('partition', V(0, 58, 0), 0.18);
  const cart = A('cartridge', V(0, 88, 0), 0.05);
  const gates = A('gates', V(0, 58, 0), 0.12);
  const servos = A('servos', V(0, 30, 0), 0.2);
  const ramp = A('ramp', V(0, 0, 0), 0);
  const shield = A('shield', V(0, 0, 0), 0);
  const devkit = A('devkit', V(0, 38, 0), 0.24);
  const pca = A('pca', V(12, 16, 0), 0.26);

  const labels = []; // { id, group, anchor, name, sub, desc }
  const label = (id, group, pos, name, sub, desc) => {
    const a = new THREE.Object3D(); a.position.copy(pos); group.add(a);
    labels.push({ id, group, anchor: a, name, sub, desc });
  };
  const edgeLines = []; // for theme switching

  // ---------------- acrylic panels ----------------
  const glassPanel = (parent, x0, x1, y0, y1, z0, z1, mat = M.acrylic, r = 0.6) => {
    const m = bx(parent, mat, x0, x1, y0, y1, z0, z1, r);
    const e = edgesOf(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat === M.acrylic ? M.edge : M.edgeSoft);
    e.position.copy(m.position); parent.add(e); edgeLines.push(e);
    return m;
  };
  // extruded panel with holes. plane: 'xz' (lid/floor, thickness up), 'xy' (thickness +z), 'zy' (thickness +x)
  const holedPanel = (parent, plane, outline, holes, at, thick, mat = M.acrylic) => {
    const shape = new THREE.Shape();
    const [ax, ay, bw, bh, r] = outline;
    roundedRectPath(shape, ax, ay, bw, bh, r);
    for (const h of holes) {
      const p = new THREE.Path();
      if (h.r !== undefined && h.w === undefined) p.absarc(h.x, h.y, h.r, 0, Math.PI * 2, true);
      else roundedRectPath(p, h.x, h.y, h.w, h.h, h.r || 0.6, true);
      shape.holes.push(p);
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 24 });
    const m = new THREE.Mesh(geo, mat);
    const e = edgesOf(geo, mat === M.acrylic ? M.edge : M.edgeSoft, 25);
    const g = new THREE.Group(); g.add(m, e); edgeLines.push(e);
    if (plane === 'xz') { g.rotation.x = -Math.PI / 2; } // (sx, sy, d) -> (sx, d, -sy)
    if (plane === 'zy') { g.rotation.y = Math.PI / 2; } // (sx, sy, d) -> (d, sy, -sx)
    g.position.copy(at);
    parent.add(g);
    return g;
  };

  // floor + feet + corner posts
  glassPanel(base, X0, X1, 0, TH, Z0, Z1);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    cyl(base, M.rubber, 6, 3.2, sx * 48, -3.2, sz * 86, 32, 5.4);
    if (sz < 0) continue; // back corners are held by the compartment block
    // corner posts (frosted) that take the lid screws
    glassPanel(base, sx > 0 ? X1 - TH - 8 : X0 + TH, sx > 0 ? X1 - TH : X0 + TH + 8, TH, LID0, sz > 0 ? Z1 - TH - 8 : Z0 + TH, sz > 0 ? Z1 - TH : Z0 + TH + 8, M.frosted, 0.8);
  }
  // shield standoffs + screws on the floor (stay with base)
  const SH = { x0: -55, z0: 30, w: 76, d: 56 }; // expansion board footprint
  const SH_Y = TH + 10; // board bottom
  const shieldHoles = [[3.5, 3.5], [SH.w - 3.5, 3.5], [3.5, SH.d - 3.5], [SH.w - 3.5, SH.d - 3.5]];
  for (const [hx, hz] of shieldHoles) hexStandoff(base, M, SH.x0 + hx, TH, SH.z0 + hz, 10);
  const PC = { x0: 29.3, z0: 26, w: 25.4, d: 62.5 };
  const PC_Y = TH + 6;
  for (const [hx, hz] of [[3, 3], [PC.w - 3, 3], [3, PC.d - 3], [PC.w - 3, PC.d - 3]]) hexStandoff(base, M, PC.x0 + hx, TH, PC.z0 + hz, 6);
  // ramp supports
  label('shell', wallF, V(-44, 30, Z1), '3 mm acrylic shell', 'Nothing hidden', 'A clear enclosure, so you can see exactly what Baymax is doing at every step.');

  // walls
  holedPanel(wallF, 'xy', [X0, TH, W, LID0 - TH, 0.6], [], V(0, 0, Z1 - TH), TH);
  glassPanel(wallB, X0, X1, TH, LID0, Z0, Z0 + TH);
  // left wall: DC jack + USB openings. 'zy' maps shape x -> -z
  holedPanel(wallL, 'zy', [-(Z1 - TH), TH, L - 2 * TH, LID0 - TH, 0.6], [
    { x: -(44 + 5.5), y: 14.8, w: 11, h: 12, r: 1.5 }, // DC jack (z 38.5..49.5)
    { x: -(58 + 5), y: 23.4, w: 10, h: 5.5, r: 1.6 },  // USB (z 53..63)
  ], V(X0, 0, 0), TH);
  // right wall: chute exit to the tray
  holedPanel(wallR, 'zy', [-(Z1 - TH), TH, L - 2 * TH, LID0 - TH, 0.6], [
    { x: -6, y: TH + 0.5, w: 92, h: 13, r: 2 }, // z from 6 down to -86
  ], V(X1 - TH, 0, 0), TH);

  // engraving on the front wall: wordmark + pulse line
  {
    const tex = T.engraveTexture(76, 16, (ctx, w, h) => {
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      T.text(ctx, 'BAYMAX', 20, h / 2 + 0.4, 9.4, { color: 'rgba(255,255,255,0.92)', weight: 800, font: 'Figtree, Arial' });
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.1; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(1.5, h / 2); ctx.lineTo(5, h / 2); ctx.lineTo(7, h / 2 - 4.5); ctx.lineTo(9.6, h / 2 + 4.5); ctx.lineTo(11.4, h / 2); ctx.lineTo(16, h / 2); ctx.stroke();
      T.text(ctx, 'HEALTH COMPANION', 75, h / 2 + 0.3, 3.1, { color: 'rgba(255,255,255,0.75)', align: 'right', weight: 600, font: 'Figtree, Arial' });
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(76, 16), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }));
    m.position.set(0, 64, Z1 + 0.06);
    wallF.add(m);
    root.userData.engraving = m;
  }

  // ---------------- tray (side, frosted) ----------------
  {
    const tx0 = X1, tx1 = X1 + 38, tz0 = -90, tz1 = 8, ty1 = 30;
    glassPanel(tray, tx0, tx1, 0, TH, tz0, tz1, M.frosted, 0.8);
    glassPanel(tray, tx1 - TH, tx1, TH, ty1, tz0, tz1, M.frosted, 0.8);
    glassPanel(tray, tx0, tx1 - TH, TH, ty1, tz0, tz0 + TH, M.frosted, 0.8);
    glassPanel(tray, tx0, tx1 - TH, TH, ty1, tz1 - TH, tz1, M.frosted, 0.8);
    // rubber pad where tablets land
    bx(tray, new THREE.MeshStandardMaterial({ color: 0x1b4d57, roughness: 0.9 }), tx0 + 4, tx1 - 6, TH, TH + 0.6, tz0 + 6, tz1 - 6, 0.25);
    label('tray', tray, V(tx1 - 4, 18, -40), 'Dispense tray', 'Where the dose lands', 'A tablet is released only after the app’s dose lock allows it and the device confirms with “DISPENSED”.');
  }

  // ---------------- partition between bay and compartments ----------------
  holedPanel(partition, 'xy', [X0 + TH, TH, W - 2 * TH, LID0 - TH, 0.4], [
    { x: -7, y: 20, w: 14, h: 10, r: 2 }, // servo cable pass-through
  ], V(0, 0, PART_Z0), TH, M.frosted);

  // ---------------- chute (ramp) ----------------
  const RAMP_Y0 = 23, RAMP_K = 17.5 / 114; // top surface height at x = -57, slope
  const rampTop = (x) => RAMP_Y0 - (x + 57) * RAMP_K;
  {
    const len = Math.hypot(114, 17.5);
    const g = new THREE.Group();
    const plate = bx(g, M.frosted, -len / 2, len / 2, -2, 0, -95, 16.5, 0.6);
    const fin1 = bx(g, M.acrylic, -len / 2, len / 2, 0, 6, -95, -93, 0.4);
    const fin2 = bx(g, M.acrylic, -len / 2, len / 2, 0, 6, 14.5, 16.5, 0.4);
    // ribs that keep tablets from sticking
    for (let i = 0; i < 9; i++) bx(g, M.frosted, -len / 2 + 10 + i * 11.5, -len / 2 + 10.8 + i * 11.5, 0, 0.6, -93, 14.5, 0.2);
    g.rotation.z = -Math.atan2(17.5, 114);
    g.position.set(0, rampTop(0), 0);
    ramp.add(g);
    for (const z of [-80, 2]) glassPanel(ramp, -57, -51, TH, rampTop(-51) - 2.2, z - 3, z + 3, M.frosted, 0.6);
    label('ramp', ramp, V(26, rampTop(26) + 1, 10), 'Chute', 'Slopes to the tray', 'Released tablets slide down a ribbed 8.7° chute and out through the side wall into the tray.');
  }

  // ---------------- compartments (cartridge) ----------------
  // interior z: -95 .. 16.5, three rows; x: -55 .. 55 split at 0
  const CART_Y0 = 55.2, CART_FLOOR = 57.2;
  const rows = [[-19.33, 16.5], [-57.17, -21.33], [-95, -59.17]]; // front, middle, back
  const shafts = [-3.42, -41.25, -79.08]; // servo shaft z per row (row 0 = front = servo 0)
  const HOLE_X = 11, HOLE_R = 5;
  {
    holedPanel(cart, 'xz', [-57, -(18.5), 114, 115.5, 1.2], shafts.flatMap((z) => [{ x: -HOLE_X, y: -z, r: HOLE_R }, { x: HOLE_X, y: -z, r: HOLE_R }]), V(0, CART_Y0, 0), 2, M.acrylic);
    // walls of the cartridge merged into one mesh
    const geos = [];
    const add = (x0, x1, z0, z1) => { const gg = new THREE.BoxGeometry(x1 - x0, LID0 - 0.4 - CART_FLOOR, z1 - z0); gg.translate((x0 + x1) / 2, (CART_FLOOR + LID0 - 0.4) / 2, (z0 + z1) / 2); geos.push(gg); };
    add(-57, -55, -97, 18.5); add(55, 57, -97, 18.5); add(-55, 55, -97, -95); add(-55, 55, 16.5, 18.5);
    add(-1, 1, -95, 16.5);
    add(-55, 55, -59.17, -57.17); add(-55, 55, -21.33, -19.33);
    const merged = mergeGeometries(geos);
    const mm = new THREE.Mesh(merged, M.acrylic); cart.add(mm);
    const e = new THREE.LineSegments(mergeGeometries(geos.map((gg) => new THREE.EdgesGeometry(gg))), M.edge); cart.add(e); edgeLines.push(e);
    // funnel rings around each drop hole
    for (const z of shafts) for (const sx of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(HOLE_R + 0.8, 0.8, 10, 32), M.frosted);
      ring.rotation.x = Math.PI / 2; ring.position.set(sx * HOLE_X, CART_FLOOR + 0.2, z); cart.add(ring);
    }
  }
  // tablets: per compartment a different medicine
  const pills = buildPills(M, rows, HOLE_X, CART_FLOOR, shafts, HOLE_R);
  cart.add(pills.group);
  label('cartridge', cart, V(-28, LID0 - 6, -38), 'Six compartments', '1–4 Baymax · 5–6 yours', 'Paracetamol, cetirizine, ibuprofen and famotidine in 1–4; the person’s own medicines in 5 and 6. Locked shut.');

  // ---------------- gate discs ----------------
  const GATE_Y = 53.8;
  const gateDiscs = [];
  // notch angles (disc-local, from +x toward -z) so that the firmware angle opens the right hole
  const notchSets = [[110, 300], [240, 300], [240, 300]];
  shafts.forEach((z, i) => {
    const shape = new THREE.Shape(); shape.absarc(0, 0, 16, 0, Math.PI * 2, false);
    for (const a of notchSets[i]) { const p = new THREE.Path(); p.absarc(HOLE_X * Math.cos(a * deg), HOLE_X * Math.sin(a * deg), HOLE_R + 0.3, 0, Math.PI * 2, true); shape.holes.push(p); }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 1.4, bevelEnabled: false, curveSegments: 40 });
    geo.rotateX(-Math.PI / 2);
    const disc = new THREE.Mesh(geo, M.gate);
    const e = edgesOf(geo, M.edge, 30); disc.add(e); edgeLines.push(e);
    const pivot = new THREE.Group(); pivot.position.set(0, GATE_Y, z); pivot.add(disc);
    gates.add(pivot);
    gateDiscs.push(pivot);
  });
  label('gate', gates, V(12, GATE_Y + 1.4, shafts[1] + 4), 'Rotary gate', 'One tablet per turn', 'A notched disc under each pair of compartments. At rest both holes are covered; turned one way it frees the left compartment, the other way the right.');

  // ---------------- servo deck + SG90 servos ----------------
  const DECK_Y0 = 39.4, DECK_Y1 = 41.9;
  holedPanel(servos, 'xz', [-57, -18.5, 114, 115.5, 1.2], [
    ...shafts.map((z) => ({ x: -6.1, y: -(z + 16.85), w: 12.2, h: 22.8, r: 0.8 })),
    ...shafts.flatMap((z) => [{ x: -HOLE_X, y: -z, r: HOLE_R + 1.2 }, { x: HOLE_X, y: -z, r: HOLE_R + 1.2 }]),
  ], V(0, DECK_Y0, 0), DECK_Y1 - DECK_Y0, M.frosted);
  const servoHorns = [];
  shafts.forEach((z, i) => {
    const s = buildServo(M, i);
    s.group.position.set(0, DECK_Y1 - 15.9, z); // shaft at local origin (x,z), body bottom at y=0
    servos.add(s.group);
    servoHorns.push(s.horn);
    // tab screws
    for (const tz of [-8.4, 19.1]) screwHead(servos, M, 0, DECK_Y1 + 2.5, z + tz, 1.6);
  });
  label('servo', servos, V(6, 34, shafts[2] + 10), 'SG90 servos ×3', 'One per row', 'Each turns its gate disc 1° every 20 ms, holds it open for 10 s, then returns to rest at 90°.');

  // ---------------- expansion board ----------------
  const shieldBoard = makeBoard(SH.w, SH.d, '#1c1f24', (ctx, w, d) => drawShield(ctx, w, d), { s: 16 });
  shieldBoard.position.set(SH.x0 + SH.w / 2, SH_Y, SH.z0 + SH.d / 2);
  shield.add(shieldBoard);
  const SHT = SH_Y + 1.6; // shield top
  const sp = new Pins();
  const shX = (x) => SH.x0 + x, shZ = (z) => SH.z0 + z;
  const pinX = (idx) => shX(41 + 17.78 - idx * 2.54);
  // female headers for the devkit
  for (const zl of [28 - 11.43, 28 + 11.43]) {
    const fh = bx(shield, M.black, pinX(14) - 1.27, pinX(0) + 1.27, SHT, SHT + 8.5, shZ(zl) - 1.27, shZ(zl) + 1.27, 0.2);
    fh.userData.kind = 'femaleHeader';
    // holes on top
    const holeGeo = new THREE.BoxGeometry(1, 0.1, 1);
    for (let i = 0; i < 15; i++) { const h = new THREE.Mesh(holeGeo, M.blackGloss); h.position.set(pinX(i), SHT + 8.52, shZ(zl)); shield.add(h); }
  }
  // breakout rows S/V/G on both sides
  const rowZ = { A: { S: 28 - 16.51, V: 28 - 19.05, G: 28 - 21.59 }, B: { S: 28 + 16.51, V: 28 + 19.05, G: 28 + 21.59 } };
  for (const side of ['A', 'B']) for (const r of ['S', 'V', 'G']) {
    for (let i = 0; i < 15; i++) sp.add('base', pinX(i), SHT, shZ(rowZ[side][r]), 2.5, 2.5);
    for (let i = 0; i < 15; i++) sp.add('gold', pinX(i), SHT, shZ(rowZ[side][r]), 8.5);
  }
  // I2C / power header on the right edge (5 pins along z)
  const i2cPins = ['GND', '5V', '3V3', 'SCL', 'SDA'];
  const i2cX = shX(73.5), i2cZ = (k) => shZ(30 + k * 2.54);
  sp.row(i2cX, i2cZ(0), 5, 0, 2.54, SHT, { up: 6 });
  shield.add(sp.build(M));
  // DC jack, regulator, caps, LED, switch
  {
    const jx0 = shX(-1), jz = shZ(14);
    bx(shield, M.jackBlack, jx0, jx0 + 14, SHT, SHT + 11, jz - 4.5, jz + 4.5, 0.6);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 1.2, 28), M.blackGloss);
    barrel.rotation.z = Math.PI / 2; barrel.position.set(jx0 - 0.1, SHT + 6.2, jz); shield.add(barrel);
    const pinM = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1.4, 12), M.tin); pinM.rotation.z = Math.PI / 2; pinM.position.set(jx0 - 0.2, SHT + 6.2, jz); shield.add(pinM);
    chip(shield, 6.5, 1.6, 3.5, shX(11), SHT, shZ(26), ['AMS1117', '3.3'], M);
    bx(shield, M.tin, shX(11) - 1.5, shX(11) + 1.5, SHT, SHT + 0.4, shZ(26) - 3.4, shZ(26) - 1.75);
    elcap(shield, M, shX(6), SHT, shZ(36), 3.15, 7);
    elcap(shield, M, shX(13), SHT, shZ(36), 3.15, 7);
    ledSmd(shield, 0xff2a2a, shX(5), SHT, shZ(46), M, 1.6);
    bx(shield, M.blackGloss, shX(8), shX(16.5), SHT, SHT + 3.6, shZ(47.5), shZ(51.5), 0.3); // slide switch
    bx(shield, M.nylon, shX(10), shX(12.4), SHT + 3.6, SHT + 5.2, shZ(48.4), shZ(50.6), 0.3);
    smd(shield, M, [[shX(18), shZ(30), 'r'], [shX(18), shZ(33), 'c'], [shX(18), shZ(36), 'r'], [shX(5), shZ(26), 'c', Math.PI / 2], [shX(66), shZ(36), 'r', Math.PI / 2], [shX(66), shZ(40), 'r', Math.PI / 2]], SHT);
  }
  // board screws
  for (const [hx, hz] of shieldHoles) screwHead(shield, M, shX(hx), SHT, shZ(hz), 2.4);
  label('shield', shield, V(shX(10), SHT + 4, shZ(44)), 'Expansion board', 'Power & breakout', 'DC jack and 3.3 V regulator, and a signal, power and ground pin for every GPIO of the ESP32.');

  // ---------------- ESP32 DevKit (30 pin) ----------------
  const DK = { x0: -39.75, z0: 43.85, w: 51.5, d: 28.3 };
  const DK_Y = SHT + 8.5;
  const dkBoard = makeBoard(DK.w, DK.d, '#1b5e3b', (ctx, w, d) => drawDevkit(ctx, w, d), { s: 22 });
  dkBoard.position.set(DK.x0 + DK.w / 2, DK_Y, DK.z0 + DK.d / 2);
  devkit.add(dkBoard);
  const DKT = DK_Y + 1.6;
  const dkX = (x) => DK.x0 + x, dkZ = (z) => DK.z0 + z;
  // male pins under the board (go into the female header)
  const dp = new Pins();
  for (const zl of [1.27, DK.d - 1.27]) for (let i = 0; i < 15; i++) {
    const px = pinX(i), pz = dkZ(zl);
    dp.add('gold', px, DK_Y - 6, pz, 6.2);
    dp.add('base', px, DK_Y - 2.5, pz, 2.5, 2.5);
  }
  devkit.add(dp.build(M));
  // WROOM-32 module: PCB, shield can, antenna
  {
    const mx0 = dkX(30), mx1 = dkX(55.5), mz0 = dkZ(5.15), mz1 = dkZ(23.15);
    const modBoard = makeBoard(mx1 - mx0, mz1 - mz0, '#151a2a', (ctx, w, d) => drawAntenna(ctx, w, d), { t: 0.8, s: 24 });
    modBoard.position.set((mx0 + mx1) / 2, DKT, (mz0 + mz1) / 2);
    devkit.add(modBoard);
    const canTex = T.engraveTexture(17.8, 15.8, (ctx, w, h) => {
      ctx.fillStyle = '#c3c8cd'; ctx.fillRect(0, 0, w, h);
      const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(0,0,0,0.12)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      T.text(ctx, 'ESP32-WROOM-32', w / 2, 4.2, 1.55, { color: '#4b5157', align: 'center', weight: 700, font: 'JetBrains Mono, monospace' });
      T.text(ctx, 'Wi-Fi + Bluetooth', w / 2, 6.6, 1.15, { color: '#5b6167', align: 'center', weight: 600 });
      T.text(ctx, 'dual-core 240 MHz', w / 2, 8.6, 1.1, { color: '#5b6167', align: 'center', weight: 500 });
      ctx.strokeStyle = '#7b8187'; ctx.lineWidth = 0.15; ctx.strokeRect(1.2, 10.4, 4.2, 4.2);
      for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) if ((i * 7 + j * 3) % 4 < 2) { ctx.fillStyle = '#5b6167'; ctx.fillRect(1.5 + i * 0.6, 10.7 + j * 0.6, 0.5, 0.5); }
    }, 40);
    // the can is rotated so its long side runs along x
    const canMat = new THREE.MeshStandardMaterial({ map: canTex, metalness: 0.9, roughness: 0.32 });
    const can = new THREE.Mesh(boxGeo(17.8, 2.4, 15.8, 0.35), [M.alu, M.alu, canMat, M.alu, M.alu, M.alu]);
    can.position.set(mx0 + 1 + 8.9, DKT + 0.8 + 1.2, (mz0 + mz1) / 2);
    devkit.add(can);
    // castellated pads along module edges
    for (let i = 0; i < 12; i++) bx(devkit, M.gold, mx0 + 1.5 + i * 1.27, mx0 + 2.2 + i * 1.27, DKT, DKT + 0.85, mz0 - 0.1, mz0 + 0.5);
    for (let i = 0; i < 12; i++) bx(devkit, M.gold, mx0 + 1.5 + i * 1.27, mx0 + 2.2 + i * 1.27, DKT, DKT + 0.85, mz1 - 0.5, mz1 + 0.1);
  }
  // USB, buttons, CP2102, regulator, LEDs
  {
    const ux0 = dkX(-1), uz = dkZ(DK.d / 2);
    bx(devkit, M.alu, ux0, ux0 + 5.6, DKT, DKT + 2.8, uz - 3.75, uz + 3.75, 0.4);
    bx(devkit, M.blackGloss, ux0 - 0.05, ux0 + 0.3, DKT + 0.6, DKT + 2.2, uz - 2.8, uz + 2.8, 0.2);
    for (const bz of [4.4, DK.d - 4.4]) {
      bx(devkit, M.alu, dkX(4.2), dkX(10.2), DKT, DKT + 1.4, dkZ(bz) - 1.8, dkZ(bz) + 1.8, 0.3);
      cyl(devkit, M.blackGloss, 1.1, 0.9, dkX(7.2), DKT + 1.4, dkZ(bz), 16);
    }
    chip(devkit, 5, 0.9, 5, dkX(15.5), DKT, dkZ(DK.d / 2), ['CP2102', 'SiLabs'], M);
    chip(devkit, 6.5, 1.6, 3.5, dkX(22.5), DKT, dkZ(8), ['AMS1117'], M);
    ledSmd(devkit, 0xff2a2a, dkX(25.5), DKT, dkZ(DK.d - 4.5), M, 1.4);
    smd(devkit, M, [[dkX(19.5), dkZ(20), 'r'], [dkX(19.5), dkZ(22.5), 'c'], [dkX(26.5), dkZ(15), 'r', Math.PI / 2], [dkX(28.5), dkZ(15), 'c', Math.PI / 2], [dkX(12), dkZ(6), 'r'], [dkX(12), dkZ(22.3), 'c']], DKT);
  }
  // GPIO2 blue LED: Bluetooth status (pulses while waiting, steady when connected)
  const btLedMat = new THREE.MeshStandardMaterial({ color: 0x3aa0ff, emissive: 0x2f8bff, emissiveIntensity: 2, roughness: 0.3 });
  const btLed = bx(devkit, btLedMat, dkX(25.5) - 0.8, dkX(25.5) + 0.8, DKT, DKT + 0.6, dkZ(4.5) - 0.4, dkZ(4.5) + 0.4);
  const btGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.radialTexture([[0, 'rgba(90,170,255,1)'], [0.25, 'rgba(60,140,255,0.45)'], [1, 'rgba(40,120,255,0)']], 128), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  btGlow.scale.set(9, 9, 1); btGlow.position.set(dkX(25.5), DKT + 1, dkZ(4.5)); devkit.add(btGlow);
  label('esp32', devkit, V(dkX(40), DKT + 4, dkZ(DK.d / 2)), 'ESP32-WROOM-32', 'Brain + Bluetooth', 'Runs the measurement and dispense state machine and talks to the app over Bluetooth with a plain text protocol: “start”, “1”…“6”.');
  label('led', devkit, V(dkX(25.5), DKT + 0.6, dkZ(4.5)), 'Status LED', 'Bluetooth link', 'The GPIO 2 LED pulses while Baymax waits for the phone and stays on once it is connected.');
  const antennaAnchor = new THREE.Object3D(); antennaAnchor.position.set(dkX(53), DKT + 1, dkZ(DK.d / 2)); devkit.add(antennaAnchor);

  // ---------------- PCA9685 ----------------
  const pcaBoard = makeBoard(PC.w, PC.d, '#1f4f9e', (ctx, w, d) => drawPca(ctx, w, d), { s: 18 });
  pcaBoard.position.set(PC.x0 + PC.w / 2, PC_Y, PC.z0 + PC.d / 2);
  pca.add(pcaBoard);
  const PCT = PC_Y + 1.6;
  const pcX = (x) => PC.x0 + x, pcZ = (z) => PC.z0 + z;
  const chZ = (k) => pcZ(7.5 + k * 2.54 + Math.floor(k / 4) * 1.9);
  {
    const pp = new Pins();
    for (let k = 0; k < 16; k++) {
      pp.add('yellow', pcX(3.0), PCT, chZ(k), 2.5, 2.5); pp.add('gold', pcX(3.0), PCT, chZ(k), 8.5);
      pp.add('red', pcX(5.54), PCT, chZ(k), 2.5, 2.5); pp.add('gold', pcX(5.54), PCT, chZ(k), 8.5);
      pp.add('base', pcX(8.08), PCT, chZ(k), 2.5, 2.5); pp.add('gold', pcX(8.08), PCT, chZ(k), 8.5);
    }
    pp.row(pcX(6.35), pcZ(2.2), 6, 2.54, 0, PCT, { up: 6 });
    pp.row(pcX(6.35), pcZ(PC.d - 2.2), 6, 2.54, 0, PCT, { up: 6 });
    pca.add(pp.build(M));
    chip(pca, 4.4, 1.1, 9.7, pcX(15.5), PCT, pcZ(31), ['PCA9685', 'PW'], M);
    legs(pca, M, pcX(15.5), PCT, pcZ(31), 4.4, 9.7, 14, 0.65, true);
    // screw terminal V+ / GND
    bx(pca, M.terminal, pcX(18), pcX(25.4), PCT, PCT + 9.6, pcZ(26), pcZ(36), 0.5);
    for (const tz of [28.5, 33.5]) {
      cyl(pca, M.steel, 1.6, 0.6, pcX(21.7), PCT + 9.6, pcZ(tz), 18);
      bx(pca, M.blackGloss, pcX(21.7) - 1.3, pcX(21.7) + 1.3, PCT + 10.2, PCT + 10.35, pcZ(tz) - 0.25, pcZ(tz) + 0.25);
    }
    elcap(pca, M, pcX(19.5), PCT, pcZ(46), 3.15, 7.5);
    ledSmd(pca, 0xff3030, pcX(20), PCT, pcZ(14), M, 1.4);
    smd(pca, M, [[pcX(12.5), pcZ(22), 'r'], [pcX(12.5), pcZ(40), 'r'], [pcX(12.5), pcZ(42.5), 'c'], [pcX(18.5), pcZ(22), 'c'], [pcX(18.5), pcZ(14), 'r', Math.PI / 2], [pcX(12.5), pcZ(19.5), 'r']], PCT);
  }
  label('pca', pca, V(pcX(15.5), PCT + 2, pcZ(31)), 'PCA9685', '16-channel servo driver', 'Generates the servo pulses over I²C at 50 Hz, so the ESP32 only has to say which angle.');

  // ---------------- lid with sensors ----------------
  const LIDT = H; // lid top surface
  const OL = { x: -27, z: 62, w: 27.3, d: 27.8 };
  const MX = { x: 5, z: 64, w: 14, d: 16 };
  const ML = { x: 29, z: 64, w: 11.5, d: 17 };
  const headerZ = (o) => o.z - o.d / 2 + 2;
  holedPanel(lid, 'xz', [X0, -Z1, W, L, 0.6], [
    { x: OL.x - 5.1, y: -(headerZ(OL) + 1.4), w: 10.2, h: 2.8, r: 0.6 },
    { x: MX.x - 3.8, y: -(headerZ(MX) + 1.4), w: 7.6, h: 2.8, r: 0.6 },
    { x: ML.x - 5.1, y: -(headerZ(ML) + 1.4), w: 10.2, h: 2.8, r: 0.6 },
    { x: 0, y: 88, r: 4.2 }, // lock
  ], V(0, LID0, 0), TH);
  // lid screws
  for (const sx of [-1, 1]) { screwHead(lid, M, sx * 53, LIDT, 93, 2.6); screwHead(lid, M, sx * 55.6, LIDT, -95.6, 2.2); }
  for (const sx of [-1, 1]) screwHead(lid, M, sx * 53, LIDT, 20, 2.6);
  // lid engraving: compartment numbers, sensor hints
  {
    const tex = T.engraveTexture(W, L, (ctx, w, d) => {
      const toC = (x, z) => [x + w / 2, z + d / 2];
      const rowsZ = rows.map(([a, b]) => (a + b) / 2);
      rowsZ.forEach((z, r) => [-1, 1].forEach((sx, side) => {
        const [cx, cy] = toC(sx * 28, z);
        ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.stroke();
        T.text(ctx, String(r * 2 + side + 1), cx, cy + 0.5, 7.5, { color: 'rgba(255,255,255,0.95)', align: 'center', weight: 700 });
      }));
      const [fx, fy] = toC(MX.x, MX.z + 13.5);
      T.text(ctx, 'FINGER', fx, fy, 3, { color: 'rgba(255,255,255,0.9)', align: 'center', weight: 700 });
      const [hx, hy] = toC(ML.x, ML.z + 13.5);
      T.text(ctx, 'FOREHEAD', hx, hy, 3, { color: 'rgba(255,255,255,0.9)', align: 'center', weight: 700 });
      // finger cradle outline around the pulse sensor
      const [mx, my] = toC(MX.x, MX.z);
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 0.5;
      ctx.beginPath(); ctx.roundRect(mx - 10, my - 11, 20, 22, 6); ctx.stroke();
      const [lx, ly] = toC(0, -88);
      ctx.beginPath(); ctx.arc(lx, ly, 8, 0, Math.PI * 2); ctx.stroke();
      T.text(ctx, 'SERVICE', lx, ly + 11, 2.6, { color: 'rgba(255,255,255,0.8)', align: 'center', weight: 700 });
    }, 10);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(W, L), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.42, depthWrite: false, toneMapped: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(0, LIDT + 0.04, 0);
    lid.add(m);
    root.userData.lidEngraving = m;
  }
  // key lock: brass cylinder + escutcheon + cam under the lid
  {
    cyl(lid, M.brass, 6, 0.8, 0, LIDT, -88, 40);
    const plug = cyl(lid, M.brass, 4, 1.6, 0, LIDT, -88, 40);
    bx(lid, M.blackGloss, -0.5, 0.5, LIDT + 1.55, LIDT + 1.65, -90.6, -85.4);
    cyl(lid, M.brass, 4, 6, 0, LID0 - 6, -88, 32);
    bx(lid, M.brass, -2, 2, LID0 - 6, LID0 - 4.5, -88, -78, 0.4);
    plug.userData.lock = true;
    label('lock', lid, V(0, LIDT + 1.6, -88), 'Key lock', 'Refilled by an adult', 'The compartments can’t be opened by hand. A responsible adult or booth operator refills and seals them.');
  }
  // --- OLED module (SSD1306 0.96") ---
  const oled = new T.OledScreen();
  {
    const b = makeBoard(OL.w, OL.d, '#1d4fa3', (ctx, w, d) => drawOled(ctx, w, d), { s: 22 });
    b.position.set(OL.x, LIDT, OL.z); lid.add(b);
    const top = LIDT + 1.6;
    // glass panel + active area
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x050608, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.02, metalness: 0.1 });
    bx(lid, glassMat, OL.x - 13.35, OL.x + 13.35, top, top + 1.4, OL.z - 7.2, OL.z + 12.1, 0.25);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(21.74, 10.87), new THREE.MeshBasicMaterial({ map: oled.texture, toneMapped: false }));
    screen.rotation.x = -Math.PI / 2; screen.position.set(OL.x, top + 1.42, OL.z + 2.2);
    lid.add(screen);
    // flex ribbon folding round the bottom edge
    bx(lid, new THREE.MeshStandardMaterial({ color: 0xb86a1e, roughness: 0.4, transparent: true, opacity: 0.9 }), OL.x - 6, OL.x + 6, top, top + 0.15, OL.z + 12, OL.z + 13.6);
    const op = new Pins();
    for (let i = 0; i < 4; i++) op.add('gold', OL.x - 3.81 + i * 2.54, LID0 - 8.5, headerZ(OL), 8.5 + 3 + 1.6 + 1.2);
    for (let i = 0; i < 4; i++) op.add('base', OL.x - 3.81 + i * 2.54, LID0 - 2.5, headerZ(OL), 2.5, 2.5);
    lid.add(op.build(M));
    label('oled', lid, V(OL.x - 6, top + 1.4, OL.z + 2), 'SSD1306 OLED', '0.96″ · 128 × 64', 'Tells the person what to do next — “Put finger on sensor”, “Put head near sensor” — and shows live readings.');
  }
  // --- MAX30102 pulse oximeter ---
  const maxGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.radialTexture([[0, 'rgba(255,60,60,1)'], [0.3, 'rgba(255,30,40,0.5)'], [1, 'rgba(255,0,20,0)']], 128), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity: 0 }));
  {
    const b = makeBoard(MX.w, MX.d, '#2b2140', (ctx, w, d) => drawMax(ctx, w, d), { s: 30 });
    b.position.set(MX.x, LIDT, MX.z); lid.add(b);
    const top = LIDT + 1.6;
    // sensor package with glass window (two LEDs + photodiode)
    const winTex = T.engraveTexture(5.6, 3.3, (ctx, w, h) => {
      ctx.fillStyle = '#20262c'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#5a6670'; ctx.fillRect(0.4, 0.4, 2.0, 2.5);
      ctx.fillStyle = '#d6b14e'; ctx.fillRect(2.9, 0.5, 2.2, 2.3);
      ctx.fillStyle = '#ff4b4b'; ctx.fillRect(0.8, 0.8, 0.6, 0.6);
      ctx.fillStyle = '#9b6bff'; ctx.fillRect(0.8, 1.8, 0.6, 0.6);
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(0, 0, w, h * 0.35);
    }, 60);
    const pkgTop = new THREE.MeshPhysicalMaterial({ map: winTex, roughness: 0.08, clearcoat: 1, metalness: 0 });
    const pkg = new THREE.Mesh(boxGeo(5.6, 1.55, 3.3, 0.2), [M.blackGloss, M.blackGloss, pkgTop, M.blackGloss, M.blackGloss, M.blackGloss]);
    pkg.position.set(MX.x, top + 0.78, MX.z + 1.5); lid.add(pkg);
    chip(lid, 2.9, 1, 1.6, MX.x - 3.2, top, MX.z - 3.2, ['662K'], M, { dot: false });
    chip(lid, 2.9, 1, 1.6, MX.x + 3.2, top, MX.z - 3.2, ['LGB'], M, { dot: false });
    smd(lid, M, [[MX.x - 4.6, MX.z + 5.5, 'c'], [MX.x - 2.2, MX.z + 5.5, 'r'], [MX.x + 2.2, MX.z + 5.5, 'r'], [MX.x + 4.6, MX.z + 5.5, 'c'], [MX.x + 5.2, MX.z + 1.5, 'r', Math.PI / 2], [MX.x - 5.2, MX.z + 1.5, 'r', Math.PI / 2]], top);
    const mp = new Pins();
    for (let i = 0; i < 4; i++) mp.add('gold', MX.x - 3.81 + i * 2.54, LID0 - 8.5, headerZ(MX), 8.5 + 3 + 1.6 + 1.2);
    for (let i = 0; i < 4; i++) mp.add('base', MX.x - 3.81 + i * 2.54, LID0 - 2.5, headerZ(MX), 2.5, 2.5);
    lid.add(mp.build(M));
    maxGlow.scale.set(26, 26, 1); maxGlow.position.set(MX.x, top + 3, MX.z + 1.5); lid.add(maxGlow);
    label('max', lid, V(MX.x, top + 1.6, MX.z + 1.5), 'MAX30102', 'Heart rate + SpO₂', 'Shines red and infrared light through the fingertip, 400 samples a second. Waits 5 s to settle, then averages 20 heart-rate and 15 SpO₂ readings.');
  }
  const fingerAnchor = new THREE.Object3D(); fingerAnchor.position.set(MX.x, LIDT + 3.2, MX.z + 1.5); lid.add(fingerAnchor);
  // --- MLX90614 IR thermometer (GY-906) ---
  const mlxAnchor = new THREE.Object3D();
  {
    const b = makeBoard(ML.w, ML.d, '#1f55a8', (ctx, w, d) => drawMlx(ctx, w, d), { s: 30 });
    b.position.set(ML.x, LIDT, ML.z); lid.add(b);
    const top = LIDT + 1.6;
    const cz = ML.z + 2.5;
    cyl(lid, M.steel, 4.75, 0.6, ML.x, top, cz, 40);
    cyl(lid, M.steel, 4.6, 4.2, ML.x, top + 0.6, cz, 40);
    cyl(lid, M.steel, 4.1, 0.25, ML.x, top + 4.8, cz, 40);
    const win = cyl(lid, new THREE.MeshPhysicalMaterial({ color: 0x2b2340, roughness: 0.05, metalness: 0.4, clearcoat: 1, iridescence: 0.8, iridescenceIOR: 1.6 }), 2.3, 0.12, ML.x, top + 5.05, cz, 32);
    win.userData.window = true;
    bx(lid, M.steel, ML.x + 3.9, ML.x + 5.6, top, top + 0.6, cz - 0.5, cz + 0.5); // can tab
    chip(lid, 2.9, 1, 1.6, ML.x - 2.8, top, ML.z - 4.2, ['662K'], M, { dot: false });
    smd(lid, M, [[ML.x + 2.5, ML.z - 4.2, 'r'], [ML.x + 2.5, ML.z - 6.4, 'r'], [ML.x - 2.8, ML.z - 6.4, 'c']], top);
    const lp = new Pins();
    for (let i = 0; i < 4; i++) lp.add('gold', ML.x - 3.81 + i * 2.54, LID0 - 8.5, headerZ(ML), 8.5 + 3 + 1.6 + 1.2);
    for (let i = 0; i < 4; i++) lp.add('base', ML.x - 3.81 + i * 2.54, LID0 - 2.5, headerZ(ML), 2.5, 2.5);
    lid.add(lp.build(M));
    mlxAnchor.position.set(ML.x, top + 5.2, cz); lid.add(mlxAnchor);
    label('mlx', lid, V(ML.x, top + 5.1, cz), 'MLX90614', 'Infrared thermometer', 'Reads forehead skin temperature without contact for 10 s. The app converts it: 33.6 °C on the forehead is about 36.6 °C body temperature.');
  }

  // ---------------- wires (rebuilt when the device explodes) ----------------
  const wires = [];
  const wireGroup = new THREE.Group(); root.add(wireGroup);
  // anchor: [group, localPoint]; route: function(a, b) -> points
  const addWire = (ga, pa, gb, pb, color, r = 0.5, route = defaultRoute) => wires.push({ ga, pa, gb, pb, mat: M.wire[color], r, route, mesh: null });
  // jumper housings on both ends (static parts of their assemblies)
  const lidHousing = (x, z) => { dupont(lid, M, x, LID0 - 2.5 - 14, z); return V(x, LID0 - 2.5 - 14, z); };
  const shieldHousing = (x, z) => { dupont(shield, M, x, SHT + 2.5, z); return V(x, SHT + 2.5 + 14, z); };

  // OLED: GND VCC SCL SDA  (bus 1: GPIO22 = SCL, GPIO21 = SDA)
  const oledPins = [0, 1, 2, 3].map((i) => lidHousing(OL.x - 3.81 + i * 2.54, headerZ(OL)));
  addWire(shield, shieldHousing(pinX(1), shZ(rowZ.B.G)), lid, oledPins[0], 'black');
  addWire(shield, shieldHousing(pinX(2), shZ(rowZ.B.V)), lid, oledPins[1], 'red');
  addWire(shield, shieldHousing(pinX(1), shZ(rowZ.B.S)), lid, oledPins[2], 'yellow');
  addWire(shield, shieldHousing(pinX(4), shZ(rowZ.B.S)), lid, oledPins[3], 'blue');
  // MAX30102: VIN SDA SCL GND (bus 2: GPIO25 = SDA, GPIO26 = SCL)
  const maxPins = [0, 1, 2, 3].map((i) => lidHousing(MX.x - 3.81 + i * 2.54, headerZ(MX)));
  addWire(shield, shieldHousing(pinX(7), shZ(rowZ.A.V)), lid, maxPins[0], 'red');
  addWire(shield, shieldHousing(pinX(7), shZ(rowZ.A.S)), lid, maxPins[1], 'green');
  addWire(shield, shieldHousing(pinX(8), shZ(rowZ.A.S)), lid, maxPins[2], 'white');
  addWire(shield, shieldHousing(pinX(7), shZ(rowZ.A.G)), lid, maxPins[3], 'black');
  // MLX90614 chained from the MAX header under the lid: VIN GND SCL SDA
  const mlxPins = [0, 1, 2, 3].map((i) => lidHousing(ML.x - 3.81 + i * 2.54, headerZ(ML)));
  addWire(shield, shieldHousing(pinX(9), shZ(rowZ.A.V)), lid, mlxPins[0], 'red');
  addWire(shield, shieldHousing(pinX(9), shZ(rowZ.A.G)), lid, mlxPins[1], 'black');
  addWire(lid, maxPins[2].clone().setY(LID0 - 2.5 - 14), lid, mlxPins[2], 'white', 0.55, chainRoute);
  addWire(lid, maxPins[1].clone().setY(LID0 - 2.5 - 14), lid, mlxPins[3], 'green', 0.55, chainRoute);
  // PCA9685 control header (front end): GND OE SCL SDA VCC V+  <- shield I2C header
  const pcaHdr = (i) => { const x = pcX(6.35 + i * 2.54), z = pcZ(PC.d - 2.2); dupont(pca, M, x, PCT + 2.5, z); return V(x, PCT + 2.5 + 14, z); };
  const shI2C = (k) => { dupont(shield, M, i2cX, SHT + 2.5, i2cZ(k)); return V(i2cX, SHT + 2.5 + 14, i2cZ(k)); };
  addWire(shield, shI2C(0), pca, pcaHdr(0), 'black', 0.5, shortRoute);
  addWire(shield, shI2C(3), pca, pcaHdr(2), 'yellow', 0.5, shortRoute);
  addWire(shield, shI2C(4), pca, pcaHdr(3), 'blue', 0.5, shortRoute);
  addWire(shield, shI2C(2), pca, pcaHdr(4), 'red', 0.5, shortRoute);
  // servo cables: brown (GND) red (V+) orange (PWM) to channels 0..2
  shafts.forEach((z, i) => {
    const conX = pcX(5.54), conZ = chZ(i);
    bx(pca, M.black, conX - 3.9, conX + 3.9, PCT + 2.5, PCT + 16.5, conZ - 1.3, conZ + 1.3, 0.3);
    const top = V(conX, PCT + 16.5, conZ);
    const start = V(0, DECK_Y1 - 15.9 + 1.5, z + 16.85); // bottom of the servo's far end
    ['brown', 'red', 'orange'].forEach((c, k) => {
      const off = (k - 1) * 1.15;
      wires.push({ ga: servos, pa: start.clone().add(V(off, 0, 0)), gb: pca, pb: top.clone().add(V((1 - k) * 2.54, 0, 0)), mat: M.wire[c], r: 0.55, route: servoRoute(i, off), mesh: null });
    });
  });

  // ---------------- explode / state ----------------
  const state = { explode: -1, servo: [90, 90, 90], highlight: null, ledPulse: 0 };
  const tmp = new THREE.Vector3();
  const anchorPos = (g, p) => tmp.copy(p).add(g.position).clone();

  function rebuildWires() {
    for (const w of wires) {
      const a = anchorPos(w.ga, w.pa), b = anchorPos(w.gb, w.pb);
      const pts = w.route(a, b);
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);
      const segs = Math.min(96, 24 + Math.round(curve.getLength() / 3));
      const geo = new THREE.TubeGeometry(curve, segs, w.r, 7, false);
      if (w.mesh) { w.mesh.geometry.dispose(); w.mesh.geometry = geo; }
      else { w.mesh = new THREE.Mesh(geo, w.mat); wireGroup.add(w.mesh); }
    }
  }

  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  function setExplode(e) {
    e = Math.max(0, Math.min(1, e));
    if (Math.abs(e - state.explode) < 1e-4) return;
    state.explode = e;
    for (const g of Object.values(asm)) {
      const { explode, delay } = g.userData;
      const t = Math.max(0, Math.min(1, (e - delay * 0.6) / (1 - 0.6 * 0.26)));
      g.position.copy(explode).multiplyScalar(ease(t));
    }
    rebuildWires();
  }

  // servo angle (firmware degrees, 90 = rest) -> gate disc + horn rotation
  function setServo(i, angle) {
    state.servo[i] = angle;
    const th = (angle - 90) * deg;
    gateDiscs[i].rotation.y = th;
    servoHorns[i].rotation.y = th;
  }

  // highlight: cloned materials per labelled part, emissive teal
  const partMeshes = {};
  for (const l of labels) {
    const list = [];
    l.group.traverse((o) => { if (o.isMesh && !o.isSprite && o.material && !Array.isArray(o.material)) list.push(o); });
    partMeshes[l.id] = list;
  }
  const hlColor = new THREE.Color('#22d3ee');
  const hlMats = new Map();
  function setHighlight(id) {
    if (state.highlight === id) return;
    // restore
    for (const [mesh, orig] of hlMats) mesh.material = orig;
    hlMats.clear();
    state.highlight = id;
    if (!id) return;
    const l = labels.find((x) => x.id === id); if (!l) return;
    for (const mesh of partMeshes[id]) {
      const orig = mesh.material;
      if (!orig.emissive) continue;
      const c = orig.clone(); c.emissive = hlColor.clone(); c.emissiveIntensity = orig.transparent ? 0.045 : 0.3;
      hlMats.set(mesh, orig); mesh.material = c;
    }
  }

  function setTheme(theme) {
    const dark = theme !== 'light';
    // on a light page clear acrylic reads as a faint cyan tint, not a grey film
    M.acrylic.opacity = dark ? 0.13 : 0.07; M.acrylic.color.set(dark ? 0x000000 : 0x0a3a44);
    M.frosted.opacity = dark ? 0.26 : 0.34;
    M.edge.color.set(dark ? 0xc8f7ff : 0x0b6f86); M.edge.opacity = dark ? 0.5 : 0.42;
    M.edgeSoft.color.set(dark ? 0xc8f7ff : 0x0b6f86); M.edgeSoft.opacity = dark ? 0.22 : 0.2;
    root.userData.engraving.material.opacity = dark ? 0.55 : 0.5;
    root.userData.engraving.material.color.set(dark ? 0xffffff : 0x9fdfe8);
    root.userData.lidEngraving.material.color.set(dark ? 0xffffff : 0xa8e2ea);
  }

  // ---------------- the dispensed tablet (paracetamol caplet) ----------------
  const heroPill = pills.makeCaplet(M);
  heroPill.visible = false;
  root.add(heroPill);
  // drop point for compartment 1 (front row, left hole)
  const dropX = -HOLE_X, dropZ = shafts[0];
  const pillPath = (t) => {
    // 0..0.25 fall, 0.25..0.7 slide, 0.7..1 drop into tray and settle
    const p = new THREE.Vector3(); let rx = 0, rz = 0;
    if (t < 0.25) {
      const k = t / 0.25; const y0 = CART_FLOOR + 3, y1 = rampTop(dropX) + 2.6;
      p.set(dropX, y0 + (y1 - y0) * k * k, dropZ); rz = k * 0.6;
    } else if (t < 0.7) {
      const k = (t - 0.25) / 0.45; const kk = k * k * (1.4 - 0.4 * k);
      const x = dropX + (57 - dropX) * kk; p.set(x, rampTop(x) + 2.6, dropZ); rz = -Math.atan(RAMP_K) + 0.6 * (1 - k); rx = kk * 0.5;
    } else {
      const k = (t - 0.7) / 0.3;
      const x = 57 + 20 * (1 - Math.pow(1 - k, 2)); const yTop = rampTop(57) + 2.6, yEnd = TH + 0.6 + 2.6;
      const fall = Math.min(1, k * 1.6);
      const bounce = k > 0.62 ? Math.sin((k - 0.62) / 0.38 * Math.PI) * 2.2 * (1 - k) : 0;
      p.set(x, yTop + (yEnd - yTop) * fall * fall + bounce, dropZ + 2 * k); rz = (1 - fall) * -0.3; rx = 0.5 + k * 0.4;
    }
    return { p, rx, rz };
  };
  function setPill(t) {
    if (t <= 0 || t > 1.0001) { heroPill.visible = false; return; }
    heroPill.visible = true;
    const { p, rx, rz } = pillPath(t);
    heroPill.position.copy(p).add(tray.position.clone().multiplyScalar(p.x > 58 ? 1 : 0));
    heroPill.rotation.set(rx, 0.2, rz);
  }

  setExplode(0);
  shafts.forEach((_, i) => setServo(i, 90));

  return {
    root, M, asm, labels, oled, setExplode, setServo, setHighlight, setTheme, setPill,
    fingerAnchor, mlxAnchor, antennaAnchor, maxGlow, btLed, btLedMat, btGlow, edgeLines,
    pillsGroup: pills.group,
    get explode() { return state.explode; },
    bounds: { W, L, H },
  };
}

// ------------------------------------------------------------------ routes
function defaultRoute(a, b) {
  // rise from the board, swing across above the electronics, drop onto the lid header
  const up = Math.max(a.y + 9, 36);
  const mid = new THREE.Vector3((a.x + b.x) / 2, (up + b.y) / 2 + 2, (a.z + b.z) / 2 + (b.z > a.z ? 2 : -2));
  return [a, new THREE.Vector3(a.x, a.y + 4, a.z), new THREE.Vector3(a.x + (b.x - a.x) * 0.2, up, a.z + (b.z - a.z) * 0.2), mid, new THREE.Vector3(b.x, b.y - 6, b.z), b];
}
function chainRoute(a, b) {
  const sag = 7;
  return [a, new THREE.Vector3(a.x, a.y - 3, a.z), new THREE.Vector3((a.x + b.x) / 2, Math.min(a.y, b.y) - sag, (a.z + b.z) / 2 - 2), new THREE.Vector3(b.x, b.y - 3, b.z), b];
}
function shortRoute(a, b) {
  const top = Math.max(a.y, b.y) + 8;
  return [a, new THREE.Vector3(a.x, a.y + 3, a.z), new THREE.Vector3(a.x + (b.x - a.x) * 0.3, top, a.z + (b.z - a.z) * 0.3), new THREE.Vector3(a.x + (b.x - a.x) * 0.7, top, a.z + (b.z - a.z) * 0.7), new THREE.Vector3(b.x, b.y + 3, b.z), b];
}
function servoRoute(i, off) {
  return (a, b) => {
    const lowY = Math.min(a.y - 2, 25);
    const x = off * 0.9 + (i - 1) * 4.2;
    return [
      a,
      new THREE.Vector3(a.x, lowY, a.z + 2),
      new THREE.Vector3(x, lowY, 10),
      new THREE.Vector3(x, 25, 20),
      new THREE.Vector3(x * 0.6 + 6, 33, 26 + i * 2),
      new THREE.Vector3(22 + i * 1.5, 33.5 - i * 0.5, b.z - 2),
      new THREE.Vector3(b.x, b.y + 6, b.z),
      b,
    ];
  };
}

function roundedRectPath(p, x, y, w, h, r, reverse = false) {
  r = Math.min(r, w / 2, h / 2);
  if (!reverse) {
    p.moveTo(x + r, y); p.lineTo(x + w - r, y); p.quadraticCurveTo(x + w, y, x + w, y + r);
    p.lineTo(x + w, y + h - r); p.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    p.lineTo(x + r, y + h); p.quadraticCurveTo(x, y + h, x, y + h - r);
    p.lineTo(x, y + r); p.quadraticCurveTo(x, y, x + r, y);
  } else {
    p.moveTo(x + r, y); p.quadraticCurveTo(x, y, x, y + r); p.lineTo(x, y + h - r);
    p.quadraticCurveTo(x, y + h, x + r, y + h); p.lineTo(x + w - r, y + h);
    p.quadraticCurveTo(x + w, y + h, x + w, y + h - r); p.lineTo(x + w, y + r);
    p.quadraticCurveTo(x + w, y, x + w - r, y); p.lineTo(x + r, y);
  }
}

// ------------------------------------------------------------------ SG90
function buildServo(M, index) {
  // local: shaft axis at (0, *, 0), body bottom at y = 0, body extends toward +z
  const g = new THREE.Group();
  const bodyZ0 = -5.9, bodyZ1 = 16.6;
  bx(g, M.servo, -5.9, 5.9, 0, 22.7, bodyZ0, bodyZ1, 0.8);
  bx(g, M.servo, -5.9, 5.9, 15.9, 18.4, bodyZ0 - 5, bodyZ1 + 5, 0.6); // mounting tabs
  // tab holes as dark rings
  for (const z of [bodyZ0 - 2.5, bodyZ1 + 2.5]) cyl(g, M.blackGloss, 1.1, 0.1, 0, 18.4, z, 16);
  cyl(g, M.servo, 5.9, 2.6, 0, 22.7, 0, 36);
  cyl(g, M.servo, 2.7, 1.6, 0, 22.7, 6.6, 24);
  cyl(g, M.nylon, 2.4, 1.5, 0, 25.3, 0, 18); // spline
  // round horn under the gate disc
  const horn = new THREE.Group(); horn.position.set(0, 26.8, 0);
  cyl(horn, M.nylon, 8.5, 1.0, 0, 0, 0, 40);
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; cyl(horn, M.blackGloss, 0.55, 0.05, Math.cos(a) * 6, 1.0, Math.sin(a) * 6, 10); }
  g.add(horn);
  // sticker on the side
  const tex = T.engraveTexture(22.5, 10, (ctx, w, h) => {
    ctx.fillStyle = 'rgba(245,247,250,0.92)'; ctx.fillRect(0, 0, w, h);
    T.text(ctx, 'SG90', 2, 3.6, 3.6, { color: '#1c2b5a', weight: 800 });
    T.text(ctx, '9g Micro Servo', 2, 7.4, 2.0, { color: '#3b4a73', weight: 600 });
    T.text(ctx, String(index), w - 2.2, h / 2 + 0.2, 4.6, { color: '#0e7490', align: 'right', weight: 800 });
  }, 24);
  const st = new THREE.Mesh(new THREE.PlaneGeometry(20, 8.5), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, transparent: true }));
  st.rotation.y = Math.PI / 2; st.position.set(5.95, 8.5, (bodyZ0 + bodyZ1) / 2); g.add(st);
  const st2 = st.clone(); st2.rotation.y = -Math.PI / 2; st2.position.x = -5.95; g.add(st2);
  // cable grommet at the far end
  bx(g, M.black, -2.4, 2.4, 0.6, 2.6, bodyZ1, bodyZ1 + 1.2, 0.3);
  return { group: g, horn };
}

// ------------------------------------------------------------------ tablets
function buildPills(M, rows, holeX, floorY, shafts, holeR) {
  const group = new THREE.Group();
  const rnd = T.rng(7);
  const white = new THREE.MeshPhysicalMaterial({ color: 0xf4f3ee, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  // footprint (fx along x, fz along z) sets the packing pitch
  const kinds = [
    { name: 'paracetamol', geo: capletGeo(), mat: white, fx: 17.7, fz: 7.2, round: false },
    { name: 'cetirizine', geo: roundGeo(3.5, 1.5), mat: white, fx: 7, fz: 7, round: true },
    { name: 'ibuprofen', geo: roundGeo(5.5, 2.2), mat: new THREE.MeshPhysicalMaterial({ color: 0xf2a25c, roughness: 0.3, clearcoat: 0.8 }), fx: 11, fz: 11, round: true },
    { name: 'famotidine', geo: roundGeo(3.8, 1.6), mat: new THREE.MeshPhysicalMaterial({ color: 0xf3d77a, roughness: 0.35, clearcoat: 0.6 }), fx: 7.6, fz: 7.6, round: true },
    { name: 'own-a', geo: capsuleGeo(), mat: new THREE.MeshPhysicalMaterial({ color: 0xd8443c, roughness: 0.2, clearcoat: 1 }), fx: 16.4, fz: 5.4, two: new THREE.MeshPhysicalMaterial({ color: 0xf5c33b, roughness: 0.2, clearcoat: 1 }) },
    { name: 'own-b', geo: capsuleGeo(), mat: new THREE.MeshPhysicalMaterial({ color: 0x2f7de1, roughness: 0.2, clearcoat: 1 }), fx: 16.4, fz: 5.4, two: new THREE.MeshPhysicalMaterial({ color: 0xf2f4f7, roughness: 0.2, clearcoat: 1 }) },
  ];
  const o = new THREE.Object3D();
  kinds.forEach((k, idx) => {
    const r = Math.floor(idx / 2), side = idx % 2 ? 1 : -1;
    const [z0, z1] = rows[r];
    const x0 = side < 0 ? -53.5 : 3.5, x1 = side < 0 ? -3.5 : 53.5;
    const hx = side * holeX, hz = shafts[r];
    // a neat bed of tablets on a loose grid, kept clear of the drop hole,
    // with a few resting on top
    const px = k.fx + 1.6, pz = k.fz + 1.4;
    const cols = Math.max(1, Math.floor((x1 - x0 - 2) / px)), nrows = Math.max(1, Math.floor((z1 - z0 - 3) / pz));
    const gx = x0 + (x1 - x0 - cols * px) / 2 + px / 2, gz = z0 + (z1 - z0 - nrows * pz) / 2 + pz / 2;
    const spots = [];
    for (let i = 0; i < cols; i++) for (let j = 0; j < nrows; j++) {
      const x = gx + i * px + (rnd() - 0.5) * 1.2, z = gz + j * pz + (rnd() - 0.5) * 1.0;
      const clear = Math.max(Math.abs(x - hx) - k.fx / 2, Math.abs(z - hz) - k.fz / 2);
      if (clear < holeR + 2.5) continue; // keep the funnel ring clear
      if (rnd() < 0.12) continue;
      spots.push([x, z, 0]);
    }
    const top = [];
    for (let i = 0; i < cols - 1; i++) for (let j = 0; j < nrows - 1; j++) {
      if (rnd() > 0.34) continue;
      const x = gx + (i + 0.5) * px, z = gz + (j + 0.5) * pz;
      const clear = Math.max(Math.abs(x - hx) - k.fx / 2, Math.abs(z - hz) - k.fz / 2);
      if (clear < holeR + 3.5) continue;
      top.push([x, z, 1]);
    }
    const all = spots.concat(top);
    const h = k.geo.userData.h || 1.5;
    const imA = new THREE.InstancedMesh(k.geo, k.mat, all.length);
    const imB = k.two ? new THREE.InstancedMesh(k.geo.userData.half, k.two, all.length) : null;
    all.forEach(([x, z, layer], i) => {
      o.position.set(x, floorY + h + layer * h * 1.55, z);
      const yaw = k.round ? rnd() * Math.PI * 2 : (rnd() - 0.5) * 0.22 + (rnd() < 0.5 ? 0 : Math.PI);
      o.rotation.set(layer ? (rnd() - 0.5) * 0.3 : 0, yaw, layer ? (rnd() - 0.5) * 0.3 : 0);
      o.updateMatrix();
      imA.setMatrixAt(i, o.matrix); if (imB) imB.setMatrixAt(i, o.matrix);
    });
    group.add(imA); if (imB) group.add(imB);
  });
  return {
    group,
    makeCaplet: () => { const m = new THREE.Mesh(capletGeo(), white); return m; },
  };
}
function capletGeo() {
  const g = new THREE.CapsuleGeometry(3.6, 10.5, 8, 20);
  g.rotateZ(Math.PI / 2); g.scale(1, 0.72, 1);
  g.userData.h = 2.6;
  return g;
}
function roundGeo(r, h) {
  const g = new THREE.SphereGeometry(r, 28, 14);
  g.scale(1, h / (2 * r) * 1.6, 1);
  g.userData.h = h * 0.8;
  return g;
}
function capsuleGeo() {
  const full = new THREE.CapsuleGeometry(2.7, 11, 8, 18);
  full.rotateZ(Math.PI / 2);
  // split: colour A is the full capsule slightly shrunk, B is a cap over one half
  const half = new THREE.CapsuleGeometry(2.78, 5.5, 8, 18, 1);
  half.rotateZ(Math.PI / 2); half.translate(3.2, 0, 0);
  full.userData = { h: 2.7, half };
  return full;
}

// ------------------------------------------------------------------ silkscreens
function drawShield(ctx, w, d) {
  const lt = '#2a2e35';
  T.traces(ctx, [[[2, 6], [70, 6]], [[2, 50], [70, 50]], [[16, 6], [16, 50]], [[64, 8], [72, 30]]], lt, 0.6);
  const pinX = (i) => 41 + 17.78 - i * 2.54;
  // pad rows
  for (const zl of [28 - 11.43, 28 + 11.43, 28 - 16.51, 28 - 19.05, 28 - 21.59, 28 + 16.51, 28 + 19.05, 28 + 21.59]) for (let i = 0; i < 15; i++) T.pad(ctx, pinX(i), zl, 0.9, 0.5);
  const A = ['EN', 'VP', 'VN', '34', '35', '32', '33', '25', '26', '27', '14', '12', '13', 'GND', 'VIN'];
  const B = ['23', '22', 'TX', 'RX', '21', '19', '18', '5', 'T2', 'R2', '4', '2', '15', 'GND', '3V3'];
  for (let i = 0; i < 15; i++) {
    T.text(ctx, A[i], pinX(i), 28 - 23.6, 1.15, { align: 'center', weight: 700 });
    T.text(ctx, B[i], pinX(i), 28 + 23.6, 1.15, { align: 'center', weight: 700 });
  }
  T.text(ctx, 'S', 21.4, 28 - 16.51, 1.2, { align: 'center', weight: 800 }); T.text(ctx, 'V', 21.4, 28 - 19.05, 1.2, { align: 'center', weight: 800 }); T.text(ctx, 'G', 21.4, 28 - 21.59, 1.2, { align: 'center', weight: 800 });
  T.text(ctx, 'S', 21.4, 28 + 16.51, 1.2, { align: 'center', weight: 800 }); T.text(ctx, 'V', 21.4, 28 + 19.05, 1.2, { align: 'center', weight: 800 }); T.text(ctx, 'G', 21.4, 28 + 21.59, 1.2, { align: 'center', weight: 800 });
  T.rect(ctx, 15, 1.5, 52, 53);
  T.text(ctx, 'ESP32 EXPANSION BOARD', 41, 28, 2.1, { align: 'center', weight: 800, color: 'rgba(244,247,245,0.18)' });
  T.text(ctx, 'DC 6.5-16V', 8, 4, 1.4, { align: 'center', weight: 700 });
  // I2C header
  const labels = ['GND', '5V', '3V3', 'SCL', 'SDA'];
  labels.forEach((l, k) => { T.pad(ctx, 73.5, 30 + k * 2.54, 0.9, 0.5); T.text(ctx, l, 71.4, 30 + k * 2.54, 0.95, { align: 'right', weight: 700 }); });
  T.rect(ctx, 71.8, 28.3, 3.4, 13.2);
  T.text(ctx, 'I2C', 73.5, 26.6, 1.2, { align: 'center', weight: 800 });
  for (const [x, z] of [[3.5, 3.5], [w - 3.5, 3.5], [3.5, d - 3.5], [w - 3.5, d - 3.5]]) T.mountHole(ctx, x, z, 1.6);
  T.vias(ctx, [[12, 18], [18, 40], [64, 12], [66, 44], [30, 6], [52, 50], [20, 52], [8, 30]]);
}

function drawDevkit(ctx, w, d) {
  const lt = '#24774b';
  T.traces(ctx, [[[6, 6], [14, 9], [28, 9]], [[6, 22], [14, 19], [28, 19]], [[18, 14], [28, 14]], [[10, 12], [10, 17]], [[22, 4], [30, 4]], [[22, 24], [30, 24]]], lt, 0.35);
  for (let i = 0; i < 15; i++) {
    const x = w / 2 + 17.78 - i * 2.54; // antenna end at +x, aligned with the shield header
    T.pad(ctx, x, 1.27, 0.85, 0.48); T.pad(ctx, x, d - 1.27, 0.85, 0.48);
  }
  const A = ['EN', 'VP', 'VN', 'D34', 'D35', 'D32', 'D33', 'D25', 'D26', 'D27', 'D14', 'D12', 'D13', 'GND', 'VIN'];
  const B = ['D23', 'D22', 'TX0', 'RX0', 'D21', 'D19', 'D18', 'D5', 'TX2', 'RX2', 'D4', 'D2', 'D15', 'GND', '3V3'];
  for (let i = 0; i < 15; i++) {
    const x = w / 2 + 17.78 - i * 2.54;
    T.text(ctx, A[i], x, 3.6, 0.78, { align: 'center', weight: 700, rot: 0 });
    T.text(ctx, B[i], x, d - 3.6, 0.78, { align: 'center', weight: 700 });
  }
  T.text(ctx, 'EN', 7.2, 6.3, 0.9, { align: 'center', weight: 700 });
  T.text(ctx, 'BOOT', 7.2, d - 6.3, 0.9, { align: 'center', weight: 700 });
  T.text(ctx, 'ESP32 DEVKIT V1', 15.5, d / 2 - 5, 1.1, { align: 'center', weight: 800 });
  T.vias(ctx, [[12, 11], [18, 18], [24, 10], [26, 20], [9, 14]], 0.3);
}

function drawAntenna(ctx, w, d) {
  // module carrier: copper meander on the antenna section (last ~6.7 mm)
  ctx.strokeStyle = '#c99b44'; ctx.lineWidth = 0.5;
  const ax = w - 6.4;
  ctx.beginPath(); ctx.moveTo(ax, d - 2);
  for (let i = 0; i < 6; i++) {
    const y = d - 2 - i * 2.4;
    ctx.lineTo(w - 1, y); ctx.lineTo(w - 1, y - 1.2); ctx.lineTo(ax + 0.6, y - 1.2); ctx.lineTo(ax + 0.6, y - 2.4);
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fillRect(ax - 0.5, 0, 0.25, d);
}

function drawPca(ctx, w, d) {
  const lt = '#2b62bd';
  T.traces(ctx, [[[11, 6], [11, 56]], [[13, 20], [18, 14]], [[13, 42], [18, 50]], [[6.35, 4], [19, 4]]], lt, 0.45);
  const chZ = (k) => 7.5 + k * 2.54 + Math.floor(k / 4) * 1.9;
  for (let k = 0; k < 16; k++) {
    for (const x of [3.0, 5.54, 8.08]) T.pad(ctx, x, chZ(k), 0.9, 0.5);
    T.text(ctx, String(k), 10.2, chZ(k), 1.1, { align: 'center', weight: 700 });
  }
  T.text(ctx, 'PWM', 3.0, 5.2, 0.9, { align: 'center', weight: 700 }); T.text(ctx, 'V+', 5.54, 5.2, 0.9, { align: 'center', weight: 700 }); T.text(ctx, 'GND', 8.08, 5.2, 0.9, { align: 'center', weight: 700 });
  const ctl = ['GND', 'OE', 'SCL', 'SDA', 'VCC', 'V+'];
  ctl.forEach((l, i) => { T.pad(ctx, 6.35 + i * 2.54, 2.2, 0.9, 0.5); T.pad(ctx, 6.35 + i * 2.54, d - 2.2, 0.9, 0.5); T.text(ctx, l, 6.35 + i * 2.54, d - 4.6, 0.9, { align: 'center', weight: 700 }); });
  T.text(ctx, '16-CH 12-BIT PWM/SERVO DRIVER', 15.2, 52, 1.0, { align: 'center', weight: 800, rot: -Math.PI / 2 });
  T.text(ctx, 'I2C 0x40', 22.8, 52, 1.1, { align: 'center', weight: 800, rot: -Math.PI / 2 });
  T.text(ctx, 'V+  GND', 21.7, 23.5, 1.1, { align: 'center', weight: 800 });
  for (const [x, z] of [[3, 3], [w - 3, 3], [3, d - 3], [w - 3, d - 3]]) T.mountHole(ctx, x, z, 1.4);
  T.vias(ctx, [[13, 26], [18, 40], [20, 56], [14, 12]], 0.32);
}

function drawOled(ctx, w, d) {
  for (const [x, z] of [[2, 2], [w - 2, 2], [2, d - 2], [w - 2, d - 2]]) T.mountHole(ctx, x, z, 1.0);
  ['GND', 'VCC', 'SCL', 'SDA'].forEach((l, i) => { const x = w / 2 - 3.81 + i * 2.54; T.pad(ctx, x, 2, 0.8, 0.45); T.text(ctx, l, x, 4.0, 0.85, { align: 'center', weight: 800 }); });
}

function drawMax(ctx, w, d) {
  ['VIN', 'SDA', 'SCL', 'GND'].forEach((l, i) => { const x = w / 2 - 3.81 + i * 2.54; T.pad(ctx, x, 2, 0.8, 0.45); T.text(ctx, l, x, 4.0, 0.72, { align: 'center', weight: 800 }); });
  T.text(ctx, 'MAX30102', w / 2, d - 1.3, 1.0, { align: 'center', weight: 800 });
  T.traces(ctx, [[[2, 8], [4.5, 9.5]], [[w - 2, 8], [w - 4.5, 9.5]]], '#3d3060', 0.3);
}

function drawMlx(ctx, w, d) {
  ['VIN', 'GND', 'SCL', 'SDA'].forEach((l, i) => { const x = w / 2 - 3.81 + i * 2.54; T.pad(ctx, x, 2, 0.8, 0.45); T.text(ctx, l, x, 4.0, 0.72, { align: 'center', weight: 800 }); });
  T.text(ctx, 'GY-906', w / 2, d - 1.2, 1.0, { align: 'center', weight: 800 });
}
