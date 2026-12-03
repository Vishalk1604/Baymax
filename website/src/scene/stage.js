// WebGL stage: aurora backdrop (drawn in the same scene so the acrylic
// refracts it), the device, light rig, effect layers and a camera that
// follows a pose chosen by the scroll director.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildDevice } from './device.js';
import * as T from './textures.js';

const deg = Math.PI / 180;

const THEMES = {
  dark: { base: '#03141a', c1: '#0e7490', c2: '#0f766e', c3: '#1d4ed8', c4: '#155e75', glow: 1.0, exposure: 1.05 },
  light: { base: '#e3f3f6', c1: '#7dd3e6', c2: '#a7f3d0', c3: '#fbcfb8', c4: '#bfdbfe', glow: 0.85, exposure: 1.0 },
};

export class Stage {
  constructor(canvas, { reduced = false } = {}) {
    this.canvas = canvas;
    this.reduced = reduced;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.05;
    this.renderer = renderer;
    this.maxDpr = Math.min(window.devicePixelRatio || 1, 1.75);
    this.dpr = this.maxDpr;
    renderer.setPixelRatio(this.dpr);

    const scene = new THREE.Scene();
    this.scene = scene;
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.9;

    this.camera = new THREE.PerspectiveCamera(28, 1, 5, 6000);

    // lights: soft key, cool rim, warm fill
    const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(-300, 600, 400); scene.add(key);
    const rim = new THREE.DirectionalLight(0x7ee8ff, 1.4); rim.position.set(500, 200, -500); scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffe3cf, 0.45); fill.position.set(300, -100, 600); scene.add(fill);
    scene.add(new THREE.HemisphereLight(0xdff8ff, 0x0a2a33, 0.35));

    // fluid trail behind the cursor: bends the aurora and reveals its contours
    this.trail = new FluidTrail(renderer, reduced);
    window.addEventListener('pointermove', (e) => this.trail.pointer(e.clientX, e.clientY), { passive: true });

    // aurora backdrop
    this.aurora = makeAurora();
    this.aurora.uniforms.uTrail.value = this.trail.texture;
    scene.add(this.aurora.mesh);

    // device
    this.device = buildDevice({ anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) });
    this.pivot = new THREE.Group(); // idle spin / drag
    this.pivot.add(this.device.root);
    this.device.root.position.y = 3.2; // stands on its feet at y = 0
    // the glass reflects a studio of thin softboxes instead of the room, so
    // panels catch long clean highlights rather than flat white patches
    const studio = pmrem.fromScene(makeStudio(), 0.02).texture;
    for (const m of [this.device.M.acrylic, this.device.M.gate]) { m.envMap = studio; m.envMapIntensity = 1.6; m.needsUpdate = true; }
    scene.add(this.pivot);

    // contact shadow + floor glow
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
      map: T.radialTexture([[0, 'rgba(0,0,0,0.55)'], [0.45, 'rgba(0,0,0,0.22)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false, toneMapped: false,
    }));
    shadow.rotation.x = -Math.PI / 2; shadow.scale.set(250, 320, 1); shadow.position.y = 0.05; shadow.renderOrder = 1;
    this.pivot.add(shadow);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
      map: T.radialTexture([[0, 'rgba(34,211,238,0.55)'], [0.4, 'rgba(34,211,238,0.16)'], [1, 'rgba(34,211,238,0)']]), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    glow.rotation.x = -Math.PI / 2; glow.scale.set(420, 520, 1); glow.position.y = 0.02; glow.renderOrder = 0;
    this.pivot.add(glow);
    this.shadow = shadow; this.floorGlow = glow;

    this.fx = makeEffects(this.device);
    this.device.root.add(this.fx.group);

    // pose state (smoothed)
    this.pose = null;
    this.drag = { yaw: 0, pitch: 0, vy: 0, active: false };
    this.time = 0;
    this.theme = 'dark';
    this.size = { w: 1, h: 1 };
    this.setTheme('dark');
    this.resize();
  }

  setTheme(name) {
    this.theme = name;
    const th = THEMES[name] || THEMES.dark;
    const u = this.aurora.uniforms;
    u.uBase.value.set(th.base); u.uC1.value.set(th.c1); u.uC2.value.set(th.c2); u.uC3.value.set(th.c3); u.uC4.value.set(th.c4);
    u.uLight.value = name === 'light' ? 1 : 0;
    u.uAccent.value.set(name === 'light' ? '#0e7490' : '#5eead4');
    this.renderer.toneMappingExposure = th.exposure;
    this.device.setTheme(name);
    this.floorGlow.material.opacity = name === 'light' ? 0.5 : 1;
    this.shadow.material.opacity = name === 'light' ? 0.75 : 1;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.size = { w, h };
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.aurora.uniforms.uRes.value.set(w, h);
    this.trail.resize(w, h);
  }

  // compile every material now, including effects that are hidden until later
  // sections, so their first appearance mid-scroll never stalls a frame
  async warm() {
    const hidden = [];
    this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    try {
      if (this.renderer.compileAsync) await this.renderer.compileAsync(this.scene, this.camera);
      else this.renderer.compile(this.scene, this.camera);
    } catch (e) { /* compile lazily instead */ }
    for (const o of hidden) o.visible = false;
  }

  // pose: { az, el, dist, tx, ty, tz, sx, sy, explode, spin, exit }
  applyPose(target, dt) {
    if (!this.pose) this.pose = { ...target };
    const k = 1 - Math.exp(-dt * (this.reduced ? 30 : 7));
    for (const key of Object.keys(target)) this.pose[key] += (target[key] - this.pose[key]) * k;
    const p = this.pose;
    const cam = this.camera;
    const { w, h } = this.size;
    const aspect = w / h;
    // portrait screens need the camera further back to fit the long body
    const fit = aspect < 1 ? Math.min(2.3, 1.18 / aspect) : aspect < 1.25 ? 1.15 : 1;
    const az = (p.az + this.drag.yaw) * deg, el = Math.max(-5, Math.min(80, p.el + this.drag.pitch)) * deg;
    const d = p.dist * fit;
    const tgt = new THREE.Vector3(p.tx, p.ty, p.tz);
    cam.position.set(tgt.x + d * Math.cos(el) * Math.sin(az), tgt.y + d * Math.sin(el), tgt.z + d * Math.cos(el) * Math.cos(az));
    cam.lookAt(tgt);
    // shift the device on screen without changing perspective
    const sx = aspect < 1 ? 0 : p.sx;
    const sy = aspect < 1 ? p.syM : p.sy;
    cam.setViewOffset(w, h, -sx * w, sy * h, w, h);
    // exit: fly up and away
    const e = p.exit;
    this.pivot.position.y = e * e * 420;
    this.pivot.rotation.z = e * 0.25;
    this.pivot.visible = e < 0.98;
    this.device.setExplode(p.explode);
  }

  update(dt, director) {
    this.time += dt;
    const t = this.time;
    const { pose, fx } = director;
    // idle spin: a slow sway that never goes far from the chosen angle
    const spin = this.reduced ? 0 : pose.spin;
    if (!this.drag.active) {
      this.drag.yaw *= Math.exp(-dt * 1.6);
      this.drag.pitch *= Math.exp(-dt * 1.6);
    }
    this.pivot.rotation.y = spin * Math.sin(t * 0.22) * 0.32;
    this.applyPose(pose, dt);

    // aurora
    const u = this.aurora.uniforms;
    u.uTime.value = this.reduced ? 12 : t;
    u.uScroll.value = director.scroll;

    // effects
    this.fx.update(dt, t, fx, this.device, this.camera, this.reduced);

    // OLED and LED
    this.device.oled.show(fx.oled.lines, fx.oled.key);
    const bt = fx.btConnected ? 1 : 0.5 + 0.5 * Math.sin(t * 4.2);
    this.device.btLedMat.emissiveIntensity = 0.4 + 2.2 * bt;
    this.device.btGlow.material.opacity = 0.25 + 0.75 * bt;

    // servos + pill
    for (let i = 0; i < 3; i++) this.device.setServo(i, fx.servo[i]);
    this.device.setPill(fx.pill);
    this.device.setHighlight(fx.highlight);

    this.trail.step(dt, t);
    this.aurora.uniforms.uTrail.value = this.trail.texture;
    if (this.pivot.visible || this.trail.live || !this._lastAurora || t - this._lastAurora > 1 / 30) {
      this._lastAurora = t;
      this.renderer.render(this.scene, this.camera);
    }
  }

  project(obj, out = new THREE.Vector3()) {
    obj.getWorldPosition(out);
    out.project(this.camera);
    return { x: (out.x * 0.5 + 0.5) * this.size.w, y: (-out.y * 0.5 + 0.5) * this.size.h, z: out.z };
  }

  // adaptive resolution: drop the pixel ratio when frames are slow
  tune(avgMs) {
    if (avgMs > 26 && this.dpr > 1) { this.dpr = Math.max(1, this.dpr - 0.25); this.renderer.setPixelRatio(this.dpr); this.resize(); }
    else if (avgMs < 12 && this.dpr < this.maxDpr) { this.dpr = Math.min(this.maxDpr, this.dpr + 0.25); this.renderer.setPixelRatio(this.dpr); this.resize(); }
  }
}

// ------------------------------------------------------------------ fluid trail
// A small, cheap fluid: velocity and dye in a half-float texture, advected by
// its own velocity each frame, fed by the cursor's motion, fading over ~1 s.
class FluidTrail {
  constructor(renderer, reduced) {
    this.renderer = renderer;
    this.reduced = reduced;
    const opts = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false };
    this.a = new THREE.WebGLRenderTarget(8, 8, opts);
    this.b = new THREE.WebGLRenderTarget(8, 8, opts);
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uPrev: { value: null }, uMouse: { value: new THREE.Vector2(-1, -1) }, uVel: { value: new THREE.Vector2() },
        uDt: { value: 0.016 }, uAspect: { value: 1 }, uForce: { value: 0 }, uTexel: { value: new THREE.Vector2() }, uTime: { value: 0 },
      },
      depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */`
        uniform sampler2D uPrev; uniform vec2 uMouse; uniform vec2 uVel; uniform float uDt; uniform float uAspect;
        uniform float uForce; uniform vec2 uTexel; uniform float uTime;
        varying vec2 vUv;
        void main() {
          vec2 v0 = texture2D(uPrev, vUv).xy;
          // a slow swirl so the trail curls instead of streaking
          vec2 sw = vec2(sin(vUv.y * 9.0 + uTime * 0.7), cos(vUv.x * 8.0 - uTime * 0.6)) * 0.02;
          vec2 back = vUv - (v0 + sw) * uDt;
          vec4 c = texture2D(uPrev, back);
          vec4 n = texture2D(uPrev, back + vec2(0.0, uTexel.y)) + texture2D(uPrev, back - vec2(0.0, uTexel.y))
                 + texture2D(uPrev, back + vec2(uTexel.x, 0.0)) + texture2D(uPrev, back - vec2(uTexel.x, 0.0));
          c = mix(c, n * 0.25, 0.22);
          vec2 vel = c.xy * exp(-uDt * 1.4);
          float dye = c.z * exp(-uDt * 0.62);
          vec2 d = vUv - uMouse; d.x *= uAspect;
          float g = exp(-dot(d, d) / 0.0055);
          vel += (uVel - vel) * g * 0.55 * uForce;
          dye = max(dye, g * uForce);
          gl_FragColor = vec4(vel, clamp(dye, 0.0, 1.0), 1.0);
        }`,
    });
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat));
    this.last = null; this.acc = new THREE.Vector2(); this.moved = 0; this.live = false; this.lastMove = -10;
    this.w = 1; this.h = 1;
  }
  get texture() { return this.a.texture; }
  resize(w, h) {
    this.w = w; this.h = h;
    const s = Math.min(1, 220 / Math.max(w, h));
    const W = Math.max(32, Math.round(w * s)), H = Math.max(32, Math.round(h * s));
    this.a.setSize(W, H); this.b.setSize(W, H);
    for (const rt of [this.a, this.b]) { this.renderer.setRenderTarget(rt); this.renderer.clear(); }
    this.renderer.setRenderTarget(null);
    this.mat.uniforms.uTexel.value.set(1 / W, 1 / H);
    this.mat.uniforms.uAspect.value = w / h;
  }
  pointer(x, y) {
    if (this.reduced) return;
    const u = x / this.w, v = 1 - y / this.h;
    if (this.last) { this.acc.x += u - this.last.x; this.acc.y += v - this.last.y; }
    this.last = new THREE.Vector2(u, v);
    this.mat.uniforms.uMouse.value.set(u, v);
    this.moved = 1;
  }
  step(dt, t) {
    if (this.reduced) return;
    const now = t;
    if (this.moved) this.lastMove = now;
    this.live = now - this.lastMove < 5;
    if (!this.live) return; // the field has faded; skip the work
    const U = this.mat.uniforms;
    const vel = this.acc.clone().divideScalar(Math.max(dt, 1 / 240));
    const len = vel.length();
    if (len > 6) vel.multiplyScalar(6 / len);
    U.uVel.value.copy(vel);
    U.uForce.value = this.moved ? Math.min(1, 0.25 + len * 0.5) : 0;
    U.uDt.value = dt; U.uTime.value = t;
    U.uPrev.value = this.a.texture;
    this.renderer.setRenderTarget(this.b);
    this.renderer.render(this.scene, this.cam);
    this.renderer.setRenderTarget(null);
    [this.a, this.b] = [this.b, this.a];
    this.acc.set(0, 0); this.moved = 0;
  }
}

// ------------------------------------------------------------------ aurora
function makeStudio() {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 vDir; void main(){ float y = vDir.y; vec3 c = mix(vec3(0.004, 0.012, 0.016), vec3(0.05, 0.11, 0.13), smoothstep(-0.2, 1.0, y)); gl_FragColor = vec4(c, 1.0); }',
  })));
  const strip = (w, h, x, y, z, col) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...col), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m);
  };
  strip(90, 7, 0, 78, 14, [2.4, 2.6, 2.7]); // long overhead bar, reflected in the lid
  strip(60, 4, 10, 70, -40, [1.1, 1.5, 1.6]);
  strip(9, 80, -66, 14, 48, [2.6, 2.7, 2.7]); // key strip, front left
  strip(7, 70, 70, 10, -38, [0.9, 2.0, 2.4]); // cool rim strip
  strip(46, 5, 24, -4, 76, [0.6, 0.7, 0.75]); // low front fill
  return s;
}

function makeAurora() {
  const uniforms = {
    uTime: { value: 0 }, uScroll: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uLight: { value: 0 },
    uBase: { value: new THREE.Color() }, uC1: { value: new THREE.Color() }, uC2: { value: new THREE.Color() },
    uC3: { value: new THREE.Color() }, uC4: { value: new THREE.Color() },
    uTrail: { value: null }, uAccent: { value: new THREE.Color('#5eead4') },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false, depthWrite: false, toneMapped: false,
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform float uScroll; uniform vec2 uRes; uniform float uLight;
      uniform vec3 uBase; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3; uniform vec3 uC4;
      uniform sampler2D uTrail; uniform vec3 uAccent;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
      }
      float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 1.7; a *= 0.5; } return v; }
      float blob(vec2 p, vec2 c, float r) { vec2 d = p - c; return exp(-dot(d, d) / (r * r)); }
      void main() {
        float asp = uRes.x / uRes.y;
        vec2 p = vec2((vUv.x - 0.5) * max(asp, 1.0), (vUv.y - 0.5) * max(1.0 / asp, 1.0));
        float t = uTime * 0.045;
        float s = uScroll;
        vec4 tr = texture2D(uTrail, vUv);
        float rev = smoothstep(0.01, 0.55, tr.z);
        p -= tr.xy * 0.035; // the trail pushes the light around like ink in water
        vec2 w = vec2(fbm(p * 1.3 + vec2(t, -t)), fbm(p * 1.3 + vec2(-t + 3.1, t * 0.7))) - 0.5;
        p += w * 0.42;
        vec3 col = uBase;
        float b1 = blob(p, vec2(-0.55 + 0.12 * sin(t * 2.1 + s * 1.7), 0.32 + 0.1 * cos(t * 1.6 + s)), 0.62);
        float b2 = blob(p, vec2(0.6 + 0.1 * cos(t * 1.8 - s * 1.3), -0.18 + 0.12 * sin(t * 1.3 + s * 0.8)), 0.58);
        float b3 = blob(p, vec2(0.1 * sin(t * 1.1 + s * 2.2), -0.62 + 0.1 * cos(t * 2.4)), 0.5);
        float b4 = blob(p, vec2(0.35 * cos(t * 0.9 + s), 0.58 + 0.06 * sin(t * 1.9 - s)), 0.42);
        float k = mix(0.9, 0.75, uLight);
        col = mix(col, uC1, b1 * k);
        col = mix(col, uC2, b2 * k * 0.9);
        col = mix(col, uC3, b3 * k * mix(0.55, 0.7, uLight));
        col = mix(col, uC4, b4 * k * 0.7);
        // fine silk ribbons
        float rib = smoothstep(0.62, 0.0, abs(fbm(p * 2.2 + vec2(t * 2.0, s)) - 0.5) * 6.0);
        col += mix(vec3(0.02, 0.06, 0.07), vec3(0.05), uLight) * rib;
        // revealed under the trail: brighter light and the field's contour lines
        float f = fbm(p * 2.4 + vec2(t * 1.4, -s * 0.6));
        float q = f * 9.0;
        float iso = abs(fract(q) - 0.5);
        float line = 1.0 - smoothstep(0.0, fwidth(q) * 1.6 + 0.012, iso - 0.0);
        vec3 lit = mix(col * 1.5 + uAccent * 0.07, col * 1.05 + uAccent * 0.03, uLight);
        lit += uAccent * line * mix(0.75, 0.5, uLight) * (0.5 + 0.5 * rev);
        col = mix(col, lit, rev);
        // vignette (dark only)
        float v = smoothstep(1.25, 0.25, length(vUv - 0.5) * 1.6);
        col *= mix(mix(0.72, 1.0, v), 1.0, uLight);
        // dither
        col += (hash(vUv * uRes + fract(uTime)) - 0.5) / 255.0 * 1.5;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, uniforms };
}

// ------------------------------------------------------------------ effects
function makeEffects(device) {
  const group = new THREE.Group();

  // holographic finger resting on the pulse sensor (tip over the window)
  const fresnel = (color, power = 2.2) => new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 0 }, uTime: { value: 0 }, uPower: { value: power } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: /* glsl */`
      varying vec3 vN; varying vec3 vV; varying vec3 vW;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uOpacity; uniform float uTime; uniform float uPower;
      varying vec3 vN; varying vec3 vV; varying vec3 vW;
      void main() {
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), uPower);
        float scan = 0.65 + 0.35 * smoothstep(0.2, 0.8, fract(vW.y * 0.35 - uTime * 0.8));
        gl_FragColor = vec4(uColor * (f * 1.4 + 0.06) * scan, 1.0) * uOpacity;
      }`,
  });
  const finger = new THREE.Group();
  const fingerMat = fresnel('#5eead4');
  const f1 = new THREE.Mesh(new THREE.CapsuleGeometry(7.4, 34, 12, 28), fingerMat);
  f1.rotation.x = Math.PI / 2; f1.scale.set(1, 1, 0.82);
  const nail = new THREE.Mesh(new THREE.CapsuleGeometry(4.6, 4, 8, 16), fresnel('#a5f3fc', 1.6));
  nail.rotation.x = Math.PI / 2; nail.scale.set(1, 1, 0.3); nail.position.set(0, 6.2, -14);
  finger.add(f1, nail);
  group.add(finger);

  // pulse rings rising from the sensor with each heartbeat
  const ringTex = T.radialTexture([[0, 'rgba(255,255,255,0)'], [0.72, 'rgba(255,255,255,0)'], [0.86, 'rgba(255,255,255,1)'], [1, 'rgba(255,255,255,0)']], 256);
  const beatRings = [0, 1].map(() => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: ringTex, color: 0xff5a6a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0 }));
    m.rotation.x = -Math.PI / 2; group.add(m); return m;
  });

  // infrared cone above the thermometer
  const coneMat = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */`
      uniform float uOpacity; uniform float uTime; varying vec2 vUv;
      void main(){
        float h = vUv.y; // 0 at apex (sensor) .. 1 at the open end
        float bands = 0.55 + 0.45 * smoothstep(0.35, 0.95, fract(h * 5.0 - uTime * 1.2));
        float fade = smoothstep(0.0, 0.12, h) * smoothstep(1.0, 0.45, h);
        vec3 c = mix(vec3(1.0, 0.45, 0.2), vec3(1.0, 0.25, 0.35), h);
        gl_FragColor = vec4(c * bands * fade * 0.55, 1.0) * uOpacity;
      }`,
  });
  const coneGeo = new THREE.ConeGeometry(24, 64, 48, 1, true);
  coneGeo.rotateX(Math.PI); coneGeo.translate(0, 32, 0); // apex at origin, opening upward
  // flip uv.y so 0 is at the apex
  const uv = coneGeo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  const cone = new THREE.Mesh(coneGeo, coneMat);
  group.add(cone);
  // forehead plane hint: a soft warm disc at the top of the cone
  const foreheadMat = new THREE.MeshBasicMaterial({ map: T.radialTexture([[0, 'rgba(255,150,110,0.9)'], [0.5, 'rgba(255,110,90,0.3)'], [1, 'rgba(255,90,80,0)']]), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0 });
  const forehead = new THREE.Mesh(new THREE.PlaneGeometry(56, 56), foreheadMat);
  forehead.rotation.x = -Math.PI / 2; group.add(forehead);

  // bluetooth waves from the antenna (camera-facing rings)
  const btWaves = [0, 1, 2].map(() => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, color: 0x60a5fa, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0 }));
    group.add(s); return s;
  });

  const tmp = new THREE.Vector3();
  return {
    group,
    update(dt, t, fx, dev, camera, reduced) {
      const tt = reduced ? 0 : t;
      // finger
      const fa = dev.fingerAnchor; dev.root.worldToLocal(fa.getWorldPosition(tmp));
      const fIn = fx.finger;
      finger.visible = fIn > 0.01;
      finger.position.set(tmp.x, tmp.y + 6.2 + (1 - fIn) * 34, tmp.z + 14);
      fingerMat.uniforms.uOpacity.value = fIn; fingerMat.uniforms.uTime.value = tt;
      nail.material.uniforms.uOpacity.value = fIn; nail.material.uniforms.uTime.value = tt;
      // heartbeat at fx.bpm
      const beat = fx.beat;
      const period = 60 / (fx.bpm || 72);
      const ph = (tt % period) / period;
      const pulse = Math.exp(-ph * 9) + 0.5 * Math.exp(-Math.abs(ph - 0.22) * 18);
      dev.maxGlow.material.opacity = Math.max(fIn * 0.25, beat * (0.35 + 0.65 * pulse));
      beatRings.forEach((r, i) => {
        const p = ((ph + i * 0.5) % 1);
        r.visible = beat > 0.01;
        r.position.set(tmp.x, tmp.y - 1.6 + p * 4, tmp.z - 14 + 14);
        const s = 10 + p * 46; r.scale.set(s, s, 1);
        r.material.opacity = beat * (1 - p) * 0.8;
      });
      // IR cone
      const ma = dev.mlxAnchor; dev.root.worldToLocal(ma.getWorldPosition(tmp));
      cone.position.copy(tmp); cone.visible = fx.ir > 0.01;
      coneMat.uniforms.uOpacity.value = fx.ir; coneMat.uniforms.uTime.value = tt;
      forehead.position.set(tmp.x, tmp.y + 64, tmp.z); foreheadMat.opacity = fx.ir * 0.9; forehead.visible = fx.ir > 0.01;
      // BT waves
      const aa = dev.antennaAnchor; dev.root.worldToLocal(aa.getWorldPosition(tmp));
      btWaves.forEach((s, i) => {
        const p = ((tt * 0.55 + i / 3) % 1);
        s.visible = fx.bt > 0.01;
        s.position.copy(tmp);
        const sc = 8 + p * 120; s.scale.set(sc, sc, 1);
        s.material.opacity = fx.bt * (1 - p) * 0.9;
      });
    },
  };
}
