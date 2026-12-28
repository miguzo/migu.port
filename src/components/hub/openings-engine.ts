import type { SpaceId } from "@/components/spaces/types";
import { FLAP, GLASS, PICTURE_H, PICTURE_W, POOL, POOL_FAR_LEG } from "./geometry";
import * as shaders from "./openings-shaders";
import { Mist, MIST_H, MIST_W } from "./mist";
import { GLASS_BOX, leftOnWall } from "./traces";
import { TEAR } from "@/components/spaces/cafeteria/hole";
import { SLIT } from "@/components/spaces/cafeteria/plan";
import { FACE, FACE_SRC } from "@/components/spaces/glass/standins";

/**
 * The picture is served at most 1920 wide, so more pixels would show nothing.
 * Up to a little over that, keeping the screen's own pixels is still worth it.
 */
const MAX_CANVAS_WIDTH = 2300;

/** The traced outlines are drawn at half the picture's size. */
const MASK_SCALE = 0.5;

const IDLE_FRAME_MS = 1000 / 30;

/** How far the fold travels, in picture pixels, when the strip is fully open. */
const FLAP_TRAVEL = 78;
const PEEL_MS = 460;
/** Paper that has been pulled off does not lie flat again. */
const FLAP_TORN = 0.42;

/** The room behind the torn wall, as much of it as the strip can uncover. */
const SLIT_SRC = "/next/image/spaces/cafeteria/slit.webp";

const DROPS = 12;
const GLINTS = 4;

type Box = readonly [number, number, number, number];
type Drop = { x: number; y: number; at: number; strength: number };
type Glint = { x: number; at: number; strength: number };

/** What each program may paint on. Nothing outside these is ever touched. */
const REGIONS: Record<SpaceId, Box> = {
  floor: [0, 1530, PICTURE_W, PICTURE_H],
  under: [788, 880, 1530, 1392],
  glass: [1170, 392, 1494, 864],
  cafeteria: [0, 980, 260, 1430],
};

/** Places where a drop has something to disturb: the television, the tiles. */
const DROP_SPOTS: readonly (readonly [number, number])[] = [
  [1012, 1086],
  [1300, 1172],
  [948, 1072],
  [1052, 1196],
];

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/** Eases towards a value, and really arrives. */
const approach = (from: number, to: number, dt: number, tau: number) =>
  Math.abs(from - to) < 0.004 ? to : to + (from - to) * Math.exp(-dt / tau);

export type OpeningsEngine = {
  hover: (id: SpaceId, on: boolean) => void;
  /** Pointer position in picture pixels, for the pool and the brass. */
  point: (x: number, y: number) => void;
  /** Touched, and not open yet: it answers until then, however long that is. */
  press: (id: SpaceId, x: number, y: number) => void;
  /** It is open. What answered dies away under it. */
  opened: (id: SpaceId) => void;
  /** One hard drop, where the pool was pressed. */
  drop: (x: number, y: number) => void;
  /** 0 to 1 while the strip is being pulled, null once it is let go. */
  pull: (amount: number | null) => void;
  /** Rolls the strip open, then calls back. */
  peel: (done: () => void) => void;
  /** Lets everything go back to rest. */
  release: () => void;
  setRunning: (on: boolean) => void;
  destroy: () => void;
};

/** Three box blurs, close enough to a gaussian. Works in place. */
function blur(data: Float32Array, w: number, h: number, radius: number) {
  const line = new Float32Array(Math.max(w, h));
  const pass = (count: number, length: number, step: number, stride: number) => {
    for (let i = 0; i < count; i++) {
      const start = i * stride;
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        sum += data[start + Math.min(length - 1, Math.max(0, k)) * step];
      }
      for (let k = 0; k < length; k++) {
        line[k] = sum / (2 * radius + 1);
        sum += data[start + Math.min(length - 1, k + radius + 1) * step];
        sum -= data[start + Math.max(0, k - radius) * step];
      }
      for (let k = 0; k < length; k++) data[start + k * step] = line[k];
    }
  };
  for (let n = 0; n < 3; n++) {
    pass(h, w, 1, w);
    pass(w, h, w, 1);
  }
}

/** r: water, g: glass, b: the strip, a: the strip again, soft. */
function drawMask(): { width: number; height: number; data: Uint8Array } | null {
  const width = Math.round(PICTURE_W * MASK_SCALE);
  const height = Math.round(PICTURE_H * MASK_SCALE);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const data = new Uint8Array(width * height * 4);

  type Outline = readonly (readonly [number, number])[];
  const channel = (index: number, region: Box, outline: Outline, hole: Outline | null, soft: number) => {
    const x0 = Math.max(0, Math.floor(region[0] * MASK_SCALE));
    const y0 = Math.max(0, Math.floor(region[1] * MASK_SCALE));
    const w = Math.min(width, Math.ceil(region[2] * MASK_SCALE)) - x0;
    const h = Math.min(height, Math.ceil(region[3] * MASK_SCALE)) - y0;
    const fill = (points: Outline, style: string) => {
      ctx.fillStyle = style;
      ctx.beginPath();
      for (const [x, y] of points) ctx.lineTo(x * MASK_SCALE, y * MASK_SCALE);
      ctx.closePath();
      ctx.fill();
    };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    fill(outline, "#fff");
    if (hole) fill(hole, "#000");
    const pixels = ctx.getImageData(x0, y0, w, h).data;
    const values = new Float32Array(w * h);
    for (let i = 0; i < values.length; i++) values[i] = pixels[i * 4];
    if (soft) blur(values, w, h, soft);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        data[((y + y0) * width + x + x0) * 4 + index] = values[y * w + x];
      }
    }
  };
  channel(0, REGIONS.under, POOL, POOL_FAR_LEG, 3);
  channel(1, REGIONS.glass, GLASS, null, 1);
  channel(2, REGIONS.cafeteria, FLAP, null, 0);
  channel(3, REGIONS.cafeteria, FLAP, null, 6);
  return { width, height, data };
}

/** Null when there is no WebGL: the openings then still open, they just wait. */
export function createOpenings(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  enabled: ReadonlySet<SpaceId>,
  reduced: boolean
): OpeningsEngine | null {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) return null;

  const ids = (Object.keys(REGIONS) as SpaceId[]).filter((id) => enabled.has(id));
  const sources: Record<SpaceId, string> = {
    floor: shaders.FLOOR,
    under: shaders.POOL,
    glass: shaders.GLASS,
    cafeteria: shaders.FLAP,
  };

  const mist = new Mist();

  // ---------- GPU SIDE ----------
  type Program = { program: WebGLProgram; at: (name: string) => WebGLUniformLocation | null };
  let programs: Partial<Record<SpaceId, Program>> = {};
  let pictureTexture: WebGLTexture | null = null;
  let maskTexture: WebGLTexture | null = null;
  let slitTexture: WebGLTexture | null = null;
  let slit: HTMLImageElement | null = null;
  let herTexture: WebGLTexture | null = null;
  let her: HTMLImageElement | null = null;
  let mistTexture: WebGLTexture | null = null;
  let quad: WebGLBuffer | null = null;
  let uploaded = "";
  let textureWidth = 0;

  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      if (!gl.isContextLost()) console.warn(gl.getShaderInfoLog(shader));
      return null;
    }
    return shader;
  };

  const texture = (filter: number) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return t;
  };

  /** Until it is there, or without it, there is only light. */
  const uploadSlit = () => {
    if (!slit?.naturalWidth || gl.isContextLost()) return;
    gl.activeTexture(gl.TEXTURE2);
    slitTexture ??= texture(gl.LINEAR_MIPMAP_LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, slitTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, slit);
    gl.generateMipmap(gl.TEXTURE_2D);
  };

  /** Until she is there the mist cannot be opened. */
  const uploadHer = () => {
    if (!her?.naturalWidth || gl.isContextLost()) return;
    gl.activeTexture(gl.TEXTURE4);
    herTexture ??= texture(gl.LINEAR_MIPMAP_LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, herTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, her);
    gl.generateMipmap(gl.TEXTURE_2D);
  };

  const uploadMist = () => {
    if (!mist.changed) return;
    mist.changed = false;
    gl.activeTexture(gl.TEXTURE3);
    mistTexture ??= texture(gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, mistTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, MIST_W, MIST_H, 0, gl.RED, gl.UNSIGNED_BYTE, mist.bytes);
  };

  const setup = () => {
    programs = {};
    uploaded = "";
    for (const id of ids) {
      const vert = compile(gl.VERTEX_SHADER, shaders.VERT);
      const frag = compile(gl.FRAGMENT_SHADER, sources[id]);
      const program = gl.createProgram();
      if (!vert || !frag || !program) continue;
      gl.attachShader(program, vert);
      gl.attachShader(program, frag);
      gl.bindAttribLocation(program, 0, "aPos");
      gl.linkProgram(program);
      gl.deleteShader(vert);
      gl.deleteShader(frag);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) continue;
      const known = new Map<string, WebGLUniformLocation | null>();
      programs[id] = {
        program,
        at: (name) => {
          if (!known.has(name)) known.set(name, gl.getUniformLocation(program, name));
          return known.get(name) ?? null;
        },
      };
    }
    quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const m = drawMask();
    if (m) {
      gl.activeTexture(gl.TEXTURE1);
      maskTexture = texture(gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, m.width, m.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, m.data);
    }
    gl.activeTexture(gl.TEXTURE0);
    pictureTexture = texture(gl.LINEAR_MIPMAP_LINEAR);
    slitTexture = null;
    herTexture = null;
    mistTexture = null;
    mist.changed = true;
    uploadSlit();
    uploadHer();
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
  };

  /** The <img>'s own bytes, again only when the browser has swapped them. */
  const upload = () => {
    if (!image.complete || !image.naturalWidth || uploaded === image.currentSrc) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, pictureTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    uploaded = image.currentSrc;
    // naturalWidth is corrected by `sizes`. The file itself may be larger.
    textureWidth = Number(/[?&]w=(\d+)/.exec(uploaded)?.[1]) || image.naturalWidth;
  };

  // ---------- STATE ----------
  let time = 0;
  let running = true;
  let destroyed = false;
  let raf = 0;
  let last = 0;
  let painted = false;

  const over: Record<SpaceId, boolean> = { floor: false, under: false, glass: false, cafeteria: false };
  const warmth: Record<SpaceId, number> = { floor: 0, under: 0, glass: 0, cafeteria: 0 };
  const pointer = { x: PICTURE_W / 2, y: 1150, moved: false };
  /** The last touch, and whether it still waits for its space to open. */
  const pressed = { id: null as SpaceId | null, x: 0, y: 0, at: -10, waits: false };
  const waiting = (id: SpaceId) => pressed.waits && pressed.id === id;
  let glow = 0;
  let inside = false;

  const glints: Glint[] = [];
  let nextGlint = 2.4;

  const drops: Drop[] = [];
  let nextDrop = 4.2;
  let spot = 0;
  const lastRing = { x: 0, y: 0, at: -10 };

  let fog = 0;
  let fogRadius = 70;
  let nextBreath = 1.2;
  let exhaleUntil = -1;

  let gustFrom = -10;
  let nextGust = 5.6;
  let lift = 0;
  let liftSpeed = 0;
  let pulled: number | null = null;
  let peeling: { from: number; at: number; done: (() => void) | null } | null = null;
  let open = false;

  const addDrop = (x: number, y: number, strength: number, delay = 0) => {
    drops.push({ x, y, at: time + delay, strength });
    if (drops.length > DROPS) drops.shift();
  };

  // ---------- MOVING ----------
  const stepFloor = (dt: number) => {
    const length = PICTURE_W + 500;
    const speed = length / (over.floor ? 4.2 : 5.6);
    for (const g of glints) g.x += speed * dt;
    while (glints.length && glints[0].x > PICTURE_W + 260) glints.shift();
    if (over.floor) {
      const newest = glints[glints.length - 1];
      if (!newest) glints.push({ x: Math.max(-200, pointer.x - 420), at: time, strength: 1 });
      else if (newest.x > PICTURE_W * 0.52 && glints.length < GLINTS) {
        glints.push({ x: -240, at: time, strength: 1 });
      }
      nextGlint = time + 7;
    } else if (time > nextGlint) {
      glints.push({ x: -240, at: time, strength: 0.85 });
      nextGlint = time + 11 + Math.random() * 3;
    }
  };

  const stepPool = () => {
    while (drops.length && time - drops[0].at > 6.5) drops.shift();
    if (waiting("under")) {
      if (time - lastRing.at > 0.55) {
        addDrop(pressed.x, pressed.y, 1.5);
        lastRing.at = time;
      }
    } else if (over.under) {
      const far = Math.hypot(pointer.x - lastRing.x, (pointer.y - lastRing.y) / 0.56);
      const since = time - lastRing.at;
      if ((pointer.moved && far > 46 && since > 0.13) || since > 1.1) {
        addDrop(pointer.x, pointer.y, since > 1.1 ? 1.25 : 0.95);
        lastRing.x = pointer.x;
        lastRing.y = pointer.y;
        lastRing.at = time;
      }
      pointer.moved = false;
      nextDrop = Math.max(nextDrop, time + 3);
    } else if (time > nextDrop) {
      const [x, y] = DROP_SPOTS[spot++ % DROP_SPOTS.length];
      const jx = x + (Math.random() - 0.5) * 24;
      addDrop(jx, y, 1);
      // The small one that jumps up and lands again.
      addDrop(jx + 3, y, 0.45, 0.42);
      nextDrop = time + 7.4 + Math.random() * 1.4;
    }
  };

  const stepGlass = (dt: number) => {
    if (time > nextBreath) {
      exhaleUntil = time + 1.35;
      nextBreath = time + 6.6 + Math.random() * 0.8;
    }
    // Not over what a hand is opening.
    const breathing = time < exhaleUntil && !over.glass && !mist.open;
    fog = breathing ? approach(fog, 0.5, dt, 0.55) : approach(fog, 0, dt, over.glass ? 0.4 : 1.7);
    fogRadius = approach(fogRadius, 72 + 60 * Math.min(1, fog * 2.6), dt, 0.6);
  };

  const stepFlap = (dt: number) => {
    if (peeling) {
      const t = Math.min(1, (time - peeling.at) / (PEEL_MS / 1000));
      lift = peeling.from + (1 - peeling.from) * ease(t);
      liftSpeed = 0;
      if (t === 1) {
        const { done } = peeling;
        peeling = null;
        open = true;
        done?.();
      }
      return;
    }
    if (open) {
      lift = 1;
      return;
    }
    const rest = leftOnWall().torn ? FLAP_TORN : 0;
    let target = rest;
    if (pulled !== null) target = Math.max(rest, pulled);
    else if (over.cafeteria) target = 0.62 + 0.06 * Math.sin(time * 2.3) + 0.03 * Math.sin(time * 5.1);
    else {
      if (time > nextGust) {
        gustFrom = time;
        nextGust = time + 6.5 + Math.random() * 2.5;
      }
      const g = (time - gustFrom) / 2.8;
      if (g >= 0 && g < 1) target = rest + 0.21 * Math.pow(Math.sin(Math.PI * g), 1.4) * (1 + 0.16 * Math.sin(time * 7.3));
    }
    const stiffness = pulled !== null ? 420 : 70;
    const damping = pulled !== null ? 38 : 12;
    // Small steps, so a slow frame cannot make the spring explode.
    for (let left = dt; left > 0; left -= 0.008) {
      const h = Math.min(0.008, left);
      liftSpeed += ((target - lift) * stiffness - liftSpeed * damping) * h;
      lift += liftSpeed * h;
    }
    if (lift < 0) {
      lift = 0;
      liftSpeed = 0;
    }
    if (target === 0 && lift < 0.004 && Math.abs(liftSpeed) < 0.02) lift = liftSpeed = 0;
  };

  /** It closes by itself, and at once when somebody goes up to it. */
  const stepMist = (dt: number) => {
    if (!inside && !waiting("glass")) mist.takeBack();
    mist.step(dt, waiting("glass"));
  };

  /** Reduced motion: nothing by itself, and a still picture under a pointer. */
  const stepStill = () => {
    glints.length = 0;
    drops.length = 0;
    fog = 0;
    fogRadius = 118;
    lift = open ? 1 : pulled ?? (over.cafeteria ? 0.6 : leftOnWall().torn ? FLAP_TORN : 0);
    if (peeling) {
      const { done } = peeling;
      peeling = null;
      open = true;
      lift = 1;
      done?.();
    }
  };

  // ---------- PAINTING ----------
  const begin = (id: SpaceId): Program | null => {
    const it = programs[id];
    if (!it) return null;
    const box = REGIONS[id];
    gl.useProgram(it.program);
    gl.uniform4f(it.at("uBox"), box[0], box[1], box[2], box[3]);
    gl.uniform1i(it.at("uPicture"), 0);
    gl.uniform1i(it.at("uMask"), 1);
    gl.uniform1f(it.at("uLod"), Math.max(0, Math.log2(textureWidth / canvas.width) - 0.25));
    gl.uniform1f(it.at("uTime"), reduced ? 1 : time % 1000);
    return it;
  };
  const paint = () => gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  const draw = () => {
    const glintData = new Float32Array(GLINTS * 2);
    if (reduced && warmth.floor > 0.01) {
      glintData[0] = pointer.x;
      glintData[1] = warmth.floor * 0.8;
    }
    glints.slice(0, GLINTS).forEach((g, i) => {
      glintData[i * 2] = g.x;
      glintData[i * 2 + 1] = g.strength * Math.min(1, (time - g.at) / 0.5);
    });
    const dropData = new Float32Array(DROPS * 4);
    let wet = false;
    if (reduced && warmth.under > 0.01) {
      dropData.set([pointer.x, pointer.y, 0.75, warmth.under * 1.1]);
      wet = true;
    }
    drops.forEach((d, i) => {
      const age = time - d.at;
      if (age <= 0) return;
      dropData.set([d.x, d.y, age, d.strength], i * 4);
      wet = true;
    });

    const has = {
      floor: enabled.has("floor") && (warmth.floor > 0.004 || glintData.some((v, i) => i % 2 === 1 && v > 0)),
      under: enabled.has("under") && wet,
      glass: enabled.has("glass") && (fog > 0 || mist.open),
      cafeteria: enabled.has("cafeteria") && lift > 0,
    };
    if (glow > 0) has.floor = true;
    if (enabled.has("under") && warmth.under > 0.004) has.under = true;
    const any = has.floor || has.under || has.glass || has.cafeteria;
    if (!any && !painted) return;

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    painted = any;
    if (!uploaded) return;

    if (has.floor) {
      const it = begin("floor");
      if (it) {
        gl.uniform2fv(it.at("uGlints"), glintData);
        gl.uniform1f(it.at("uWarm"), warmth.floor);
        gl.uniform3f(it.at("uPress"), pressed.x, reduced ? 9 : time - pressed.at, glow);
        paint();
      }
    }
    if (has.under) {
      const it = begin("under");
      if (it) {
        gl.uniform4fv(it.at("uDrops"), dropData);
        // On a phone the whole pool is as wide as a thumb: larger rings.
        gl.uniform1f(it.at("uSize"), Math.min(2.8, Math.max(1, PICTURE_W / (canvas.clientWidth || 1) / 1.9)));
        gl.uniform1f(it.at("uStir"), reduced ? 0 : warmth.under);
        paint();
      }
    }
    if (has.glass) {
      const it = begin("glass");
      if (it) {
        gl.uniform1f(it.at("uFog"), fog);
        gl.uniform1f(it.at("uRadius"), fogRadius);
        gl.uniform1f(it.at("uDrift"), 14 * fog);
        uploadMist();
        gl.uniform1i(it.at("uMist"), 3);
        gl.uniform4f(it.at("uMistBox"), ...GLASS_BOX);
        gl.uniform1i(it.at("uHer"), 4);
        gl.uniform1f(it.at("uHerOn"), herTexture ? 1 : 0);
        gl.uniform4f(it.at("uHerBox"), FACE.x, FACE.y, FACE.x + FACE.w, FACE.y + FACE.h);
        paint();
      }
    }
    if (has.cafeteria) {
      const it = begin("cafeteria");
      if (it) {
        const travel = lift * FLAP_TRAVEL;
        gl.uniform1f(it.at("uLift"), travel);
        gl.uniform1f(it.at("uCurl"), 2.2 + 8 * Math.min(1, travel / 46));
        gl.uniform1i(it.at("uSlit"), 2);
        gl.uniform1f(it.at("uSlitOn"), slitTexture ? 1 : 0);
        gl.uniform1f(it.at("uDark"), leftOnWall().dark ? 1 : 0);
        gl.uniform4f(it.at("uSlitBox"), TEAR.x - SLIT.w / 2, TEAR.y - SLIT.h / 2, SLIT.w, SLIT.h);
        gl.uniform1f(it.at("uFlutter"), open || peeling || reduced ? 0 : 1);
        paint();
      }
    }
  };

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    // The strip follows the hand at full speed. The rest is happy with 30.
    const quick = pulled !== null || peeling !== null;
    if (!quick && now - last < IDLE_FRAME_MS - 3) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    time += dt;
    for (const id of ids) {
      warmth[id] = approach(warmth[id], over[id] ? 1 : 0, dt, reduced ? 0.12 : 0.28);
    }
    glow = approach(glow, waiting("floor") ? 1 : 0, dt, waiting("floor") ? 0.05 : 0.22);
    stepMist(dt);
    if (reduced) stepStill();
    else {
      if (enabled.has("floor")) stepFloor(dt);
      if (enabled.has("under")) stepPool();
      if (enabled.has("glass")) stepGlass(dt);
      if (enabled.has("cafeteria")) stepFlap(dt);
    }
    draw();
  };

  const schedule = () => {
    cancelAnimationFrame(raf);
    if (destroyed || !running || document.hidden || gl.isContextLost()) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };

  // ---------- PLACE ----------
  /**
   * The canvas and the image are given the same CSS box, so the browser snaps
   * both to the same screen pixels, whatever its rule for that is. All that is
   * left to do here is to have as many pixels as that box really covers.
   */
  const layout = () => {
    const dpr = window.devicePixelRatio || 1;
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const width = Math.round(box.right * dpr) - Math.round(box.left * dpr);
    const height = Math.round(box.bottom * dpr) - Math.round(box.top * dpr);
    const shrink = Math.min(1, MAX_CANVAS_WIDTH / width);
    const cw = Math.max(1, Math.round(width * shrink));
    const ch = Math.max(1, Math.round(height * shrink));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
      painted = true;
    }
    upload();
  };

  const onLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(raf);
  };
  const onRestored = () => {
    setup();
    layout();
    schedule();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  document.addEventListener("visibilitychange", schedule);
  window.addEventListener("resize", layout);
  image.addEventListener("load", layout);

  setup();
  layout();
  schedule();

  if (enabled.has("glass")) {
    const image = new Image();
    image.src = FACE_SRC;
    image.decode().then(() => {
      if (destroyed) return;
      her = image;
      uploadHer();
    }, () => { /* then the mist stays closed */ });
  }

  if (enabled.has("cafeteria")) {
    const image = new Image();
    image.src = SLIT_SRC;
    image.decode().then(() => {
      if (destroyed) return;
      slit = image;
      uploadSlit();
    }, () => { /* only light, then */ });
  }

  return {
    hover: (id, on) => {
      over[id] = on;
      if (id === "glass" && on) mist.lift();
      if (id === "under" && on) lastRing.at = -10;
    },
    point: (x, y) => {
      pointer.x = x;
      pointer.y = y;
      pointer.moved = true;
      if (over.glass) mist.wipe(x, y);
    },
    press: (id, x, y) => {
      Object.assign(pressed, { id, x, y, at: time, waits: true });
      // The hand is there already, whatever the eye has seen of it so far.
      if (id !== "cafeteria") warmth[id] = Math.max(warmth[id], 0.7);
    },
    opened: (id) => {
      inside = true;
      pressed.waits = false;
      over[id] = false;
    },
    drop: (x, y) => {
      pointer.x = x;
      pointer.y = y;
      if (!reduced) addDrop(x, y, 2);
    },
    pull: (amount) => {
      if (!open && !peeling) pulled = amount;
    },
    peel: (done) => {
      if (open) return done();
      pulled = null;
      // Nothing is painted while the loop is stopped, so nothing to wait for.
      if (!running || document.hidden || gl.isContextLost()) {
        open = true;
        lift = 1;
        return done();
      }
      peeling = { from: lift, at: time, done };
    },
    release: () => {
      for (const id of ids) over[id] = false;
      pressed.waits = inside = false;
      pulled = null;
      peeling = null;
      open = false;
    },
    setRunning: (on) => {
      if (on === running) return;
      running = on;
      schedule();
    },
    destroy: () => {
      destroyed = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      document.removeEventListener("visibilitychange", schedule);
      window.removeEventListener("resize", layout);
      image.removeEventListener("load", layout);
      for (const id of ids) {
        const it = programs[id];
        if (it) gl.deleteProgram(it.program);
      }
      gl.deleteTexture(pictureTexture);
      gl.deleteTexture(maskTexture);
      gl.deleteTexture(slitTexture);
      gl.deleteTexture(herTexture);
      gl.deleteTexture(mistTexture);
      gl.deleteBuffer(quad);
    },
  };
}
