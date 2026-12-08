// The Nunchaku mark: a procedural 3D nunchaku drawn in 1-bit ordered dither.
// Every pixel is either "ink" (one of a few material colours) or background,
// chosen by comparing the lit value against an 8x8 Bayer threshold, the way
// runkatana.com draws its sword. Two lacquered sticks with ray-skin wraps and
// gilt ferrules, joined by a steel chain; a sweep of light reveals it, then it
// hangs, sways, and every few seconds whips the free stick round.

export interface LogoPalette {
  bg: [number, number, number];
  ink: [number, number, number]; // steel, highlights
  gold: [number, number, number]; // ferrules
  wrap: [number, number, number]; // wrap silk
  lacquer: [number, number, number]; // stick body
}

export interface LogoOptions {
  /** CSS px per dither pixel. 1.5–3 reads like the reference. */
  pixel?: number;
  /** transparent background: unlit pixels are see-through */
  transparent?: boolean;
  /** follow the pointer with the glint and a slight turn */
  interactive?: boolean;
  /** play the whirl every few seconds */
  whirl?: boolean;
  /** hold time at this many seconds (for stills / icons) */
  freeze?: number | null;
  /** skip the reveal sweep */
  instant?: boolean;
  palette?: Partial<LogoPalette>;
  /** framing: fraction of the canvas the weapon may fill */
  fill?: number;
}

const DEFAULTS: LogoPalette = {
  bg: [0.012, 0.024, 0.02],
  ink: [0.89, 0.937, 0.91],
  gold: [0.9, 0.81, 0.55],
  wrap: [0.37, 0.82, 0.54],
  lacquer: [0.89, 0.937, 0.91],
};

// ---------- tiny matrix kit (column-major) ----------
type M4 = Float32Array;
function mul(a: M4, b: M4): M4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
const rotX = (a: number) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
const rotY = (a: number) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
const rotZ = (a: number) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); };
const move = (x: number, y: number, z: number) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const persp = (f: number, asp: number, n: number, fa: number) =>
  new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (fa + n) / (n - fa), -1, 0, 0, (2 * fa * n) / (n - fa), 0]);

type V3 = [number, number, number];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scl = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => scl(a, 1 / (len(a) || 1));
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Rodrigues rotation of v around unit axis k. */
function rot(v: V3, k: V3, a: number): V3 {
  const c = Math.cos(a), s = Math.sin(a);
  return add(add(scl(v, c), scl(cross(k, v), s)), scl(k, dot(k, v) * (1 - c)));
}
/** Matrix whose local X runs along `dir` and sits at `at`, rolled by `roll`. */
function frame(at: V3, dir: V3, roll = 0, up: V3 = [0, 0, 1]): M4 {
  const x = norm(dir);
  let y = cross(up, x);
  if (len(y) < 1e-4) y = cross([0, 1, 0], x);
  y = norm(y);
  let z = cross(x, y);
  if (roll) {
    y = rot(y, x, roll);
    z = rot(z, x, roll);
  }
  return new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, at[0], at[1], at[2], 1]);
}
const ease = (t: number) => { t = Math.min(Math.max(t, 0), 1); return t * t * (3 - 2 * t); };
const easeOut = (t: number) => { t = Math.min(Math.max(t, 0), 1); return 1 - Math.pow(1 - t, 4); };

// ---------- geometry ----------
interface Mesh { buf: WebGLBuffer; ibuf: WebGLBuffer; count: number }
interface Raw { p: number[]; n: number[]; uv: number[]; i: number[] }

/** A stick along +X from 0 to L: octagon-ish round body, thicker toward the far end, domed caps. */
function stickGeometry(L: number, r0: number, r1: number): Raw {
  const segs = 28;
  // profile: [x, radius, u]
  const prof: [number, number][] = [];
  const cap = 0.035;
  for (let k = 0; k <= 5; k++) {
    const a = (k / 5) * (Math.PI / 2);
    prof.push([cap * (1 - Math.sin(a)), r0 * Math.max(Math.sin(a) * 0.98, 0.02)]);
  }
  const rings = 48;
  for (let k = 1; k < rings; k++) {
    const t = k / rings;
    const x = cap + t * (L - 2 * cap);
    // slight swell: nunchaku are thicker at the striking end
    const r = r0 + (r1 - r0) * t;
    prof.push([x, r]);
  }
  for (let k = 0; k <= 5; k++) {
    const a = (k / 5) * (Math.PI / 2);
    prof.push([L - cap + cap * Math.sin(a), r1 * Math.max(Math.cos(a) * 0.98, 0.02)]);
  }
  const raw: Raw = { p: [], n: [], uv: [], i: [] };
  for (let j = 0; j < prof.length; j++) {
    const [x, r] = prof[j];
    // normal: from the profile slope
    const a = prof[Math.max(0, j - 1)], b = prof[Math.min(prof.length - 1, j + 1)];
    const dx = b[0] - a[0], dr = b[1] - a[1];
    const nl = Math.hypot(dx, dr) || 1;
    const nx = -dr / nl, nr = dx / nl;
    for (let s = 0; s <= segs; s++) {
      const th = (s / segs) * Math.PI * 2;
      const cy = Math.cos(th), sz = Math.sin(th);
      raw.p.push(x, r * cy, r * sz);
      raw.n.push(nx, nr * cy, nr * sz);
      raw.uv.push(x / L, s / segs);
    }
  }
  const row = segs + 1;
  for (let j = 0; j < prof.length - 1; j++)
    for (let s = 0; s < segs; s++) {
      const a = j * row + s, b = a + row;
      raw.i.push(a, b, a + 1, a + 1, b, b + 1);
    }
  return raw;
}

/** One oval chain link lying in the XY plane, length along X from 0 to 1 (scaled per frame). */
function linkGeometry(): Raw {
  const R = 0.5, rx = 0.5, ry = 0.34, tube = 0.12, segU = 28, segV = 10;
  const raw: Raw = { p: [], n: [], uv: [], i: [] };
  for (let i = 0; i <= segU; i++) {
    const t = (i / segU) * Math.PI * 2;
    // centre path: an ellipse (stadium-ish)
    const cx = R + rx * Math.cos(t), cy = ry * Math.sin(t);
    const tx = -rx * Math.sin(t), ty = ry * Math.cos(t);
    const tl = Math.hypot(tx, ty);
    const nx0 = ty / tl, ny0 = -tx / tl; // outward in-plane normal
    for (let j = 0; j <= segV; j++) {
      const p = (j / segV) * Math.PI * 2;
      const nx = nx0 * Math.cos(p), ny = ny0 * Math.cos(p), nz = Math.sin(p);
      raw.p.push(cx + nx * tube, cy + ny * tube, nz * tube);
      raw.n.push(nx, ny, nz);
      raw.uv.push(i / segU, j / segV);
    }
  }
  const row = segV + 1;
  for (let i = 0; i < segU; i++)
    for (let j = 0; j < segV; j++) {
      const a = i * row + j, b = a + row;
      raw.i.push(a, b, a + 1, a + 1, b, b + 1);
    }
  return raw;
}

// ---------- shaders ----------
const DITHER =
  "float b2(vec2 a){a=mod(floor(a),2.);return fract(a.x*.5+a.y*.75);}" +
  "float bayer(vec2 a){return max(b2(.25*a)*.0625+b2(.5*a)*.25+b2(a),0.)+.0078;}";

const VS =
  "attribute vec3 aP;attribute vec3 aN;attribute vec2 aV;" +
  "uniform mat4 uM,uVP;uniform vec2 uShift;uniform vec2 uSpan;" +
  "varying vec3 vW,vN;varying vec2 vU;varying float vS;" +
  "void main(){vec4 w=uM*vec4(aP,1.);vW=w.xyz;vN=normalize((uM*vec4(aN,0.)).xyz);vU=aV;" +
  "vS=uSpan.x+aV.x*uSpan.y;vec4 c=uVP*w;c.xy+=uShift*c.w;gl_Position=c;}";

const FS =
  "precision highp float;" +
  "uniform vec3 uCam,uL,uBg,uInk,uGold,uWrap,uLac;uniform float uMat,uFront,uGain,uAlpha;" +
  "varying vec3 vW,vN;varying vec2 vU;varying float vS;" +
  DITHER +
  "void main(){" +
  "vec3 V=normalize(uCam-vW);vec3 N=normalize(vN);if(dot(N,V)<0.)N=-N;" +
  "vec3 Ld=uL-vW;float ld=length(Ld);Ld/=ld;vec3 H=normalize(Ld+V);" +
  "float nh=max(dot(N,H),0.);float nl=max(dot(N,Ld),0.);float nv=clamp(dot(N,V),0.,1.);" +
  "float key=max(dot(N,normalize(vec3(-.35,.75,.55))),0.);" +
  "vec3 R=reflect(-V,N);float top=pow(clamp(dot(R,normalize(vec3(.1,.86,.5))),0.,1.),6.);" +
  "float rim=pow(1.-nv,3.);" +
  "float l;vec3 ink=uInk;" +
  "if(uMat<.5){" + // steel chain
  "l=pow(nh,90.)*2.4+pow(nh,10.)*.4+top*.75+rim*.55+nl*.22+key*.12+.03;" +
  "}else{" + // stick: gilt ferrules at both ends, lacquer body, wrapped grip
  "float u=vU.x,v=vU.y;" +
  "float g=step(u,.06)+step(.94,u)+step(abs(u-.1),.012)+step(abs(u-.9),.012);" +
  "float wrapZone=step(.36,u)*step(u,.86);" +
  "if(g>.5){ink=uGold;l=pow(nh,60.)*1.6+pow(nh,6.)*.4+top*.9+nl*.35+rim*.5+key*.25+.05;}" +
  "else if(wrapZone>.5){" +
  "float a=u*34.,b=v*14.;" + // diamond weave: two crossing bands, ray skin shows in the gaps
  "float d=abs(fract(a+b)-.5)+abs(fract(a-b)-.5);float silkM=smoothstep(.42,.58,d);" +
  "float lit=.35+.65*smoothstep(-.1,.6,nv);" +
  "float skin=(.45+key*.5+nl*1.4)*lit;" +
  "float silk=.04+key*.14+nl*.42+pow(nh,8.)*.18+rim*.3;" +
  "l=mix(skin,silk,silkM);ink=mix(uInk,uWrap,silkM);" +
  "}else{ink=uLac;l=pow(nh,140.)*2.4+pow(nh,10.)*.18+top*.45+rim*.45+key*.05+.018;}" +
  "}" +
  // the reveal: light runs along the weapon, the nunchaku appears behind it
  "float d=(vS-uFront)/.04;" +
  "l=l*smoothstep(0.,.14,uFront-vS)+exp(-min(d*d,40.))*1.6*step(uFront,1.5)*step(abs(d),6.);" +
  "l*=uGain;" +
  "bool on=l>=bayer(gl_FragCoord.xy)&&l>.004;" +
  "if(!on&&uAlpha<.5)discard;" +
  "gl_FragColor=on?vec4(ink,1.):vec4(uBg,1.);}";

const BVS = "attribute vec2 aQ;void main(){gl_Position=vec4(aQ,0.,1.);}";
const BFS =
  "precision highp float;uniform vec3 uBg,uInk;uniform vec2 uRes,uLp;uniform float uGlow,uAlpha;" +
  DITHER +
  "float hash(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}" +
  "void main(){vec2 p=gl_FragCoord.xy;float a=length(p-uLp)/uRes.y;" +
  "float l=uGlow*(.12*exp(-min(a*a*220.,40.))+.01*exp(-min(a*a*30.,40.)))*step(a,.7);" +
  "bool on=step(mix(bayer(p),hash(floor(p)),.5)+.006,l)>.5;" +
  "if(!on&&uAlpha<.5)discard;" +
  "gl_FragColor=on?vec4(uInk*.6,1.):vec4(uBg,1.);}";

// ---------- the logo ----------
/**
 * The whirl's angle over one cycle (seconds), with "energy" (0-1) for how much
 * the rest of the body reacts. Spin up, two turns at a steady speed, then the
 * stick crosses its rest angle still at that speed: from there it's a damped
 * spring whose starting velocity is the spin's, so the motion never brakes or
 * jumps. It overshoots past the held stick, swings back, and settles.
 */
const SPIN = 9; // rad/s at full speed
const SPIN_UP = 0.45;
const TURNS = 4 * Math.PI;
const SWING = 8; // rad/s, the pendulum's own frequency once released
const DAMP = 2.2; // how fast the swing dies away (1/s)
const RELEASE = SPIN_UP + (TURNS - 0.5 * SPIN * SPIN_UP) / SPIN;
function whirl(c: number): { angle: number; energy: number } {
  if (c <= SPIN_UP) {
    const k = c / SPIN_UP;
    return { angle: 0.5 * SPIN * SPIN_UP * k * k, energy: k * k * (3 - 2 * k) };
  }
  if (c <= RELEASE) return { angle: 0.5 * SPIN * SPIN_UP + SPIN * (c - SPIN_UP), energy: 1 };
  const t = c - RELEASE;
  const fade = Math.exp(-DAMP * t);
  return { angle: TURNS + (SPIN / SWING) * fade * Math.sin(SWING * t), energy: Math.exp(-DAMP * 0.75 * t) };
}

export function createLogo(canvas: HTMLCanvasElement, opts: LogoOptions = {}) {
  const o = { pixel: 2, transparent: true, interactive: true, whirl: true, freeze: null as number | null, instant: false, fill: 0.86, ...opts };
  const pal: LogoPalette = { ...DEFAULTS, ...(opts.palette ?? {}) };
  const calm = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  const gl = canvas.getContext("webgl", { antialias: false, alpha: o.transparent, premultipliedAlpha: true, depth: true, preserveDrawingBuffer: o.freeze !== null });
  if (!gl) return { destroy() {}, setPalette() {}, ok: false };

  function shader(type: number, src: string) {
    const s = gl!.createShader(type)!;
    gl!.shaderSource(s, src);
    gl!.compileShader(s);
    if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) throw new Error(gl!.getShaderInfoLog(s) ?? "shader");
    return s;
  }
  function program(vs: string, fs: string, attrs: string[]) {
    const p = gl!.createProgram()!;
    gl!.attachShader(p, shader(gl!.VERTEX_SHADER, vs));
    gl!.attachShader(p, shader(gl!.FRAGMENT_SHADER, fs));
    attrs.forEach((a, i) => gl!.bindAttribLocation(p, i, a));
    gl!.linkProgram(p);
    const u: Record<string, WebGLUniformLocation> = {};
    const n = gl!.getProgramParameter(p, gl!.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl!.getActiveUniform(p, i)!;
      u[info.name] = gl!.getUniformLocation(p, info.name)!;
    }
    return { p, u };
  }
  const main = program(VS, FS, ["aP", "aN", "aV"]);
  const back = program(BVS, BFS, ["aQ"]);

  function upload(raw: Raw): Mesh {
    const n = raw.p.length / 3;
    const inter = new Float32Array(n * 8);
    for (let k = 0; k < n; k++) {
      inter.set([raw.p[k * 3], raw.p[k * 3 + 1], raw.p[k * 3 + 2], raw.n[k * 3], raw.n[k * 3 + 1], raw.n[k * 3 + 2], raw.uv[k * 2], raw.uv[k * 2 + 1]], k * 8);
    }
    const buf = gl!.createBuffer()!;
    gl!.bindBuffer(gl!.ARRAY_BUFFER, buf);
    gl!.bufferData(gl!.ARRAY_BUFFER, inter, gl!.STATIC_DRAW);
    const ibuf = gl!.createBuffer()!;
    gl!.bindBuffer(gl!.ELEMENT_ARRAY_BUFFER, ibuf);
    gl!.bufferData(gl!.ELEMENT_ARRAY_BUFFER, new Uint16Array(raw.i), gl!.STATIC_DRAW);
    return { buf, ibuf, count: raw.i.length };
  }

  const STICK = 1.0;
  const stick = upload(stickGeometry(STICK, 0.074, 0.088));
  const link = upload(linkGeometry());
  const quad = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  const LINKS = 6;
  const CHAIN = 0.34; // chain length
  const FOV = (30 * Math.PI) / 180, TAN = Math.tan(FOV / 2);

  let bw = 1, bh = 1, cssW = 1, cssH = 1;
  function layout() {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    cssW = canvas.clientWidth || 1;
    cssH = canvas.clientHeight || 1;
    const block = Math.max(1, Math.round(dpr * o.pixel));
    bw = Math.max(1, Math.ceil((cssW * dpr) / block));
    bh = Math.max(1, Math.ceil((cssH * dpr) / block));
    canvas.width = bw;
    canvas.height = bh;
    gl!.viewport(0, 0, bw, bh);
  }
  layout();
  // Resizing clears the canvas; a frozen frame has to be drawn again.
  const ro = new ResizeObserver(() => {
    layout();
    if (o.freeze !== null) requestAnimationFrame(frameFn);
  });
  ro.observe(canvas);

  // pointer, in -1..1 over the canvas
  const ptr = { x: 0.2, y: 0.25, live: false, at: -1e9 };
  let stamp = 0;
  function aim(e: PointerEvent) {
    const r = canvas.getBoundingClientRect();
    ptr.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    ptr.y = 1 - ((e.clientY - r.top) / r.height) * 2;
    ptr.live = true;
    ptr.at = stamp;
  }
  if (o.interactive) window.addEventListener("pointermove", aim, { passive: true });

  let sx = 0, sy = 0, lx = 0.2, ly = 0.25;
  let born: number | null = null, last = 0, raf = 0, dead = false;

  /** The pose at time e (seconds since arrival): positions and directions of both sticks and the chain. */
  function pose(e: number, t: number) {
    // Hanging pose: two sticks in a Λ, tops close, chain arching above them.
    const tilt = 0.36 + (calm ? 0 : 0.03 * Math.sin(t * 0.8));
    const Pa: V3 = [-0.13, 0.46, 0];
    let dA: V3 = [-Math.sin(tilt), -Math.cos(tilt), 0];
    let dB: V3 = [Math.sin(tilt), -Math.cos(tilt), 0];
    let chainDir: V3 = [1, 0, 0];

    // Whirl: every 7.5s the free stick is thrown round the chain twice. It
    // keeps its speed through the last turn, so its momentum carries it on
    // past the held stick, then it swings back like a pendulum and settles.
    let w = 0;
    if (o.whirl && !calm && e > 3) {
      const { angle, energy } = whirl((e - 3) % 7.5);
      w = energy;
      // the held stick snaps up and back as it throws, and answers the swing
      dA = rot(dA, [0, 0, 1], -0.5 * w * Math.sin(angle * 0.5 + 0.4));
      // the chain whips along with the stick but never winds up
      chainDir = rot(chainDir, norm([0.2, 0.3, 1]), 0.32 * w * Math.sin(angle));
      dB = rot(dB, norm([0.55, 0.25, 0.8]), angle); // swings out toward the viewer, clear of the held stick
      dB = norm(add(dB, scl(chainDir, 0.25 * w)));
    }
    // a gentle sway the rest of the time
    const sway = calm ? 0 : 0.08 * Math.sin(t * 0.9) * (1 - w);
    dB = rot(dB, [0, 0, 1], sway);
    chainDir = rot(chainDir, [0, 0, 1], sway * 0.5);

    const Pb = add(Pa, scl(chainDir, CHAIN * 0.86));
    return { Pa, dA, Pb, dB, chainDir, w };
  }

  // Framing: sample every pose the animation can reach (rest, sway, a full
  // whirl) and fit that envelope, so nothing ever leaves the canvas.
  const env = (() => {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    const grow = (p: V3, r = 0.1) => {
      x0 = Math.min(x0, p[0] - r); x1 = Math.max(x1, p[0] + r);
      y0 = Math.min(y0, p[1] - r); y1 = Math.max(y1, p[1] + r);
    };
    const until = o.whirl && !calm ? 11 : 0.1;
    for (let e = 0; e <= until; e += 0.04) {
      for (const t of [0, 1.7, 3.5]) {
        const P = pose(e, t + e);
        grow(P.Pa); grow(add(P.Pa, scl(P.dA, STICK)));
        grow(P.Pb); grow(add(P.Pb, scl(P.dB, STICK)));
        grow(add(scl(add(P.Pa, P.Pb), 0.5), [0, 0.14, 0]), 0.06);
      }
    }
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, hw: (x1 - x0) / 2, hh: (y1 - y0) / 2 };
  })();

  function frameFn(now: number) {
    if (dead) return;
    if (o.freeze === null) raf = requestAnimationFrame(frameFn);
    stamp = now;
    if (document.hidden) return;
    if (born === null) born = now;
    const first = !last;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const e = o.freeze !== null ? o.freeze : (now - born) / 1000 + (o.instant || calm ? 30 : 0);
    const t = o.freeze !== null ? o.freeze : now / 1000;

    const live = ptr.live && now - ptr.at < 2500;
    let tx: number, ty: number;
    if (live) {
      tx = ptr.x;
      ty = ptr.y;
    } else if (calm) {
      tx = 0.18;
      ty = 0.2;
    } else {
      tx = 0.55 * Math.sin(t * 0.23 + 0.6);
      ty = 0.25 + 0.2 * Math.sin(t * 0.31);
    }
    const snap = o.freeze !== null || first;
    const kr = snap ? 1 : 1 - Math.exp(-dt * 3), kl = snap ? 1 : 1 - Math.exp(-dt * (live ? 8 : 2.2));
    sx += (tx - sx) * kr; sy += (ty - sy) * kr;
    lx += (tx - lx) * kl; ly += (ty - ly) * kl;

    const front = e < 2.1 ? -0.1 + 1.3 * ease((e - 0.1) / 1.8) : 2;
    const hand = ease((e - 1.6) / 1.4);
    const spin = -1.1 * (1 - easeOut(e / 2.6));

    const P = pose(Math.max(e, 0), t);
    // whole-object turn: arrival spin, then a slow turn toward the pointer
    const yaw = -0.35 + (o.interactive ? sx * 0.35 * hand : 0) + (calm ? 0 : 0.12 * Math.sin(t * 0.27)) * hand + spin;
    const pitch = (o.interactive ? -sy * 0.2 * hand : 0) + 0.12;
    const W = mul(rotX(pitch), rotY(yaw));

    // camera: fixed distance that fits the hanging pose
    const asp = bw / bh;
    // Fit the envelope: a little extra for the 3D turn toward the pointer.
    const dist = (Math.max(env.hh, env.hw / asp) * 1.12) / TAN / o.fill + 0.15;
    const VP = mul(persp(1 / TAN, asp, 0.1, 30), move(0, 0, -dist));
    const cam: V3 = [0, 0, dist];
    const center = move(-env.cx, -env.cy, 0);

    // light: toward the pointer, in front of the object
    const L: V3 = [lx * 1.1, ly * 0.9 + 0.2, 1.1];

    if (o.transparent) gl!.clearColor(0, 0, 0, 0);
    else gl!.clearColor(pal.bg[0], pal.bg[1], pal.bg[2], 1);
    gl!.clear(gl!.COLOR_BUFFER_BIT | gl!.DEPTH_BUFFER_BIT);

    // background breath of light around the glint
    gl!.disable(gl!.DEPTH_TEST);
    gl!.useProgram(back.p);
    gl!.bindBuffer(gl!.ARRAY_BUFFER, quad);
    gl!.enableVertexAttribArray(0);
    gl!.vertexAttribPointer(0, 2, gl!.FLOAT, false, 0, 0);
    gl!.disableVertexAttribArray(1);
    gl!.disableVertexAttribArray(2);
    gl!.uniform3fv(back.u.uBg, pal.bg);
    gl!.uniform3fv(back.u.uInk, pal.ink);
    gl!.uniform2f(back.u.uRes, bw, bh);
    gl!.uniform2f(back.u.uLp, (0.5 + lx * 0.18) * bw, (0.62 + ly * 0.12) * bh);
    gl!.uniform1f(back.u.uGlow, o.transparent ? 0 : ease((e - 1) / 2) * 0.9); // over app UI the dust reads as noise
    gl!.uniform1f(back.u.uAlpha, o.transparent ? 0 : 1);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);

    gl!.enable(gl!.DEPTH_TEST);
    gl!.useProgram(main.p);
    const u = main.u;
    gl!.uniformMatrix4fv(u.uVP, false, VP);
    gl!.uniform2f(u.uShift, 0, 0);
    gl!.uniform3fv(u.uCam, cam);
    gl!.uniform3fv(u.uL, L);
    gl!.uniform3fv(u.uBg, pal.bg);
    gl!.uniform3fv(u.uInk, pal.ink);
    gl!.uniform3fv(u.uGold, pal.gold);
    gl!.uniform3fv(u.uWrap, pal.wrap);
    gl!.uniform3fv(u.uLac, pal.lacquer);
    gl!.uniform1f(u.uFront, front);
    gl!.uniform1f(u.uGain, 1);
    gl!.uniform1f(u.uAlpha, o.transparent ? 0 : 1);

    const draw = (m: Mesh, model: M4, mat: number, span0: number, span: number) => {
      gl!.bindBuffer(gl!.ARRAY_BUFFER, m.buf);
      gl!.bindBuffer(gl!.ELEMENT_ARRAY_BUFFER, m.ibuf);
      gl!.enableVertexAttribArray(0);
      gl!.enableVertexAttribArray(1);
      gl!.enableVertexAttribArray(2);
      gl!.vertexAttribPointer(0, 3, gl!.FLOAT, false, 32, 0);
      gl!.vertexAttribPointer(1, 3, gl!.FLOAT, false, 32, 12);
      gl!.vertexAttribPointer(2, 2, gl!.FLOAT, false, 32, 24);
      gl!.uniformMatrix4fv(u.uM, false, mul(W, mul(center, model)));
      gl!.uniform1f(u.uMat, mat);
      gl!.uniform2f(u.uSpan, span0, span);
      gl!.drawElements(gl!.TRIANGLES, m.count, gl!.UNSIGNED_SHORT, 0);
    };

    // Reveal order along the weapon: stick A tip → A top → chain → B top → B tip.
    // Stick A runs from its top (chain end) downward; draw it reversed so u=0 is the chain end.
    draw(stick, frame(P.Pa, P.dA, 0.4), 1, 0.42, -0.42);
    draw(stick, frame(P.Pb, P.dB, 1.1), 1, 0.58, 0.42);

    // chain: links along a sagging arc from Pa to Pb, alternating 90° roll
    const lift: V3 = [0, 0.11 * (1 - P.w * 0.6), 0];
    const pts: V3[] = [];
    for (let k = 0; k <= LINKS; k++) {
      const s = k / LINKS;
      const a = scl(P.Pa, (1 - s) * (1 - s));
      const b = scl(scl(add(P.Pa, P.Pb), 0.5), 2 * s * (1 - s));
      const c = scl(P.Pb, s * s);
      pts.push(add(add(add(a, b), c), scl(lift, 4 * s * (1 - s))));
    }
    for (let k = 0; k < LINKS; k++) {
      const a = pts[k], b = pts[k + 1];
      const seg = sub(b, a);
      const L2 = len(seg);
      const over = 1.35; // links overlap so they read as interlocked
      const m = mul(frame(sub(a, scl(norm(seg), L2 * (over - 1) * 0.5)), seg, k % 2 ? Math.PI / 2 : 0), new Float32Array([L2 * over, 0, 0, 0, 0, 0.13, 0, 0, 0, 0, 0.13, 0, 0, 0, 0, 1]));
      draw(link, m, 0, 0.42 + (0.16 * k) / LINKS, 0.16 / LINKS);
    }
  }
  raf = requestAnimationFrame(frameFn);

  return {
    ok: true,
    setPalette(p: Partial<LogoPalette>) {
      Object.assign(pal, p);
    },
    destroy() {
      dead = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("pointermove", aim);
      const ext = gl!.getExtension("WEBGL_lose_context");
      ext?.loseContext();
    },
  };
}

/** Theme colour (any CSS colour) → linear-ish 0..1 RGB for the shader. */
export function cssColor(value: string): [number, number, number] {
  const c = document.createElement("canvas").getContext("2d")!;
  c.fillStyle = value;
  const hex = c.fillStyle as string;
  if (hex.startsWith("#")) {
    const n = parseInt(hex.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  const m = hex.match(/\d+(\.\d+)?/g)?.map(Number) ?? [255, 255, 255];
  return [m[0] / 255, m[1] / 255, m[2] / 255];
}
