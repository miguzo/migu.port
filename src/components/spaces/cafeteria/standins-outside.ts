/** Stand-ins for what is behind the window: the snow, and somebody. */
import { EYE, OUTSIDE, PERSON } from "./plan";

/** The person is drawn 16 times: 0 to 9 the hand goes up, 10 to 15 it waves. */
export const POSES = { cols: 4, rows: 4, up: 9, count: 16 };
/** A drawing covers this many metres, with the feet this far from its bottom. */
export const CELL = { w: 0.95, h: 1.9, foot: 0.05 };
/** Where the breath comes out, in metres from the feet. */
export const MOUTH = { x: 0.02, y: 1.325 };

export function drawOutside(c: HTMLCanvasElement) {
  const ctx = c.getContext("2d", { alpha: false })!;
  const { x0, x1, y0, y1, w, h } = OUTSIDE;
  const X = (x: number, z: number) => ((x / z - x0) / (x1 - x0)) * w;
  const Y = (y: number, z: number) => ((y1 - (y - EYE[1]) / z) / (y1 - y0)) * h;
  const K = w / (x1 - x0);
  const horizon = Y(EYE[1], 1);

  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, "#1b2a49");
  sky.addColorStop(1, "#43608f");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, horizon + 2);
  const snow = ctx.createLinearGradient(0, horizon, 0, h);
  snow.addColorStop(0, "#46638f");
  snow.addColorStop(0.35, "#5b7cab");
  snow.addColorStop(1, "#7f9fcb");
  ctx.fillStyle = snow;
  ctx.fillRect(0, horizon, w, h - horizon);

  // Trees, two rows, eaten by the snow in the air.
  const seed = (n: number) => {
    const s = Math.sin(n * 127.1) * 43758.5453;
    return s - Math.floor(s);
  };
  for (const [z, colour, tall] of [[70, "#3a5480", 11], [44, "#2c4169", 8]] as const) {
    ctx.fillStyle = colour;
    for (let i = 0; i < 46; i++) {
      const x = -30 + i * 1.25 + seed(i + z) * 1.1;
      const t = tall * (0.45 + 0.55 * seed(i * 3 + z));
      ctx.beginPath();
      ctx.moveTo(X(x - t * 0.17, z), Y(0, z));
      ctx.lineTo(X(x, z), Y(t, z));
      ctx.lineTo(X(x + t * 0.17, z), Y(0, z));
      ctx.fill();
    }
  }
  // One street lamp, far to the left, so that the snow has somewhere to fall.
  const lz = 27;
  const lx = -5.4;
  ctx.fillStyle = "#1b2948";
  ctx.fillRect(X(lx - 0.05, lz), Y(4.2, lz), (0.1 / lz) * K, Y(0, lz) - Y(4.2, lz));
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const glow = (x: number, y: number, r: number, squash: number, a: number) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, squash);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, `rgb(210 225 255 / ${a})`);
    g.addColorStop(0.25, `rgb(150 185 240 / ${a * 0.4})`);
    g.addColorStop(1, "rgb(120 160 230 / 0)");
    ctx.fillStyle = g;
    ctx.fillRect(-r, -r, 2 * r, 2 * r);
    ctx.restore();
  };
  glow(X(lx, lz), Y(4.2, lz), (3.2 / lz) * K, 1, 0.75);
  glow(X(lx, lz), Y(0, lz), (4.5 / lz) * K, 0.16, 0.5);
  ctx.restore();

  // They came from the right, alone, some time ago: the snow has begun to fill it.
  ctx.fillStyle = "rgb(48 72 116 / 0.55)";
  for (let i = 0; i < 26; i++) {
    const k = i / 25;
    const z = PERSON.z + 0.15 + 17 * k ** 1.7;
    const x = 0.25 + 5.4 * k ** 1.25 + Math.sin(k * 7) * 0.3 + (i % 2 ? 0.09 : -0.09);
    ctx.beginPath();
    ctx.ellipse(X(x, z), Y(0, z), (0.085 / z) * K, (0.03 / z) * K, 0, 0, 7);
    ctx.fill();
  }
  // Their shadow, soft, towards us.
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, "rgb(30 48 88 / 0.65)");
  g.addColorStop(1, "rgb(30 48 88 / 0)");
  ctx.save();
  ctx.translate(X(0, PERSON.z - 0.1), Y(0, PERSON.z - 0.1));
  ctx.scale((0.42 / PERSON.z) * K, (0.09 / PERSON.z) * K);
  ctx.fillStyle = g;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
  return c;
}

const COAT = "#1c2947";
const COAT_LIT = "#33466d";
const WOOL = "#a8662b";
const HAT = "#7c3038";

export function drawPerson(c: HTMLCanvasElement) {
  const ctx = c.getContext("2d")!;
  const w = c.width / POSES.cols;
  const h = c.height / POSES.rows;
  for (let i = 0; i < POSES.count; i++) {
    ctx.save();
    ctx.beginPath();
    ctx.rect((i % POSES.cols) * w, Math.floor(i / POSES.cols) * h, w, h);
    ctx.clip();
    ctx.translate((i % POSES.cols) * w + w / 2, Math.floor(i / POSES.cols) * h + h);
    ctx.scale(w / CELL.w, -h / CELL.h);
    ctx.translate(0, CELL.foot);
    pose(ctx, i);
    ctx.restore();
  }
  return c;
}

/** One drawing, in metres, feet at 0, y up. Seen from the front. */
function pose(ctx: CanvasRenderingContext2D, i: number) {
  const up = Math.min(1, i / POSES.up);
  const lift = up * up * (3 - 2 * up);
  const wave = i > POSES.up ? Math.sin(((i - POSES.up) / 6) * Math.PI * 2) * 0.24 : 0;
  const shape = (fill: string | CanvasGradient, path: () => void) => {
    ctx.beginPath();
    path();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  const limb = (pts: [number, number][], wide: number, colour: string) => {
    ctx.beginPath();
    pts.forEach(([x, y], n) => (n ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.lineWidth = wide;
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.strokeStyle = colour;
    ctx.stroke();
  };

  // Legs and boots, a little apart, one foot turned out.
  limb([[-0.075, 0.45], [-0.08, 0.1]], 0.095, "#131b30");
  limb([[0.075, 0.45], [0.09, 0.1]], 0.095, "#131b30");
  shape("#0f1526", () => { ctx.ellipse(-0.088, 0.045, 0.065, 0.05, 0, 0, 7); ctx.ellipse(0.108, 0.045, 0.07, 0.05, 0, 0, 7); });

  // The arm with the bag, straight down.
  limb([[0.18, 1.2], [0.225, 0.95], [0.222, 0.72]], 0.095, COAT);
  shape(WOOL, () => ctx.ellipse(0.222, 0.67, 0.045, 0.052, 0, 0, 7));
  ctx.lineWidth = 0.012;
  ctx.strokeStyle = "#8d94a3";
  ctx.beginPath();
  ctx.moveTo(0.17, 0.5);
  ctx.quadraticCurveTo(0.222, 0.78, 0.285, 0.5);
  ctx.stroke();
  shape("#8b91a0", () => ctx.roundRect(0.125, 0.22, 0.2, 0.3, 0.02));
  shape("#6d7488", () => ctx.roundRect(0.255, 0.22, 0.07, 0.3, 0.02));

  // The coat: too big for them, down to the knees.
  const cloth = ctx.createLinearGradient(-0.25, 0, 0.25, 0);
  cloth.addColorStop(0, COAT_LIT);
  cloth.addColorStop(0.4, COAT);
  cloth.addColorStop(1, "#141d36");
  shape(cloth, () => {
    ctx.moveTo(-0.08, 1.31);
    ctx.quadraticCurveTo(-0.2, 1.28, -0.215, 1.17);
    ctx.quadraticCurveTo(-0.2, 0.85, -0.25, 0.44);
    ctx.quadraticCurveTo(0, 0.4, 0.25, 0.44);
    ctx.quadraticCurveTo(0.2, 0.85, 0.215, 1.17);
    ctx.quadraticCurveTo(0.2, 1.28, 0.08, 1.31);
  });
  ctx.lineWidth = 0.009;
  ctx.strokeStyle = "rgb(8 12 26 / 0.7)";
  ctx.beginPath();
  ctx.moveTo(0.02, 1.2);
  ctx.lineTo(0.025, 0.43);
  ctx.stroke();
  for (const y of [1.05, 0.88, 0.71]) shape("#53658c", () => ctx.arc(-0.02, y, 0.013, 0, 7));

  // Head: a round face, a hat pulled down, a scarf up to the chin.
  shape("#a78a86", () => ctx.ellipse(0, 1.405, 0.085, 0.105, 0, 0, 7));
  shape("rgb(190 140 122 / 0.75)", () => ctx.ellipse(0.02, 1.385, 0.055, 0.07, 0, 0, 7));
  shape("rgb(176 84 82 / 0.5)", () => { ctx.ellipse(-0.045, 1.378, 0.021, 0.015, 0, 0, 7); ctx.ellipse(0.05, 1.378, 0.021, 0.015, 0, 0, 7); });
  shape("rgb(168 92 84 / 0.75)", () => ctx.ellipse(0.002, 1.388, 0.011, 0.012, 0, 0, 7));
  shape("#241d2a", () => { ctx.ellipse(-0.031, 1.412, 0.008, 0.011, 0, 0, 7); ctx.ellipse(0.034, 1.412, 0.008, 0.011, 0, 0, 7); });
  shape("rgb(112 60 62 / 0.85)", () => ctx.ellipse(0.003, 1.352, 0.018, 0.0045, 0, 0, 7));
  shape(HAT, () => {
    ctx.moveTo(-0.098, 1.435);
    ctx.quadraticCurveTo(-0.105, 1.55, 0, 1.558);
    ctx.quadraticCurveTo(0.105, 1.55, 0.098, 1.435);
    ctx.quadraticCurveTo(0, 1.462, -0.098, 1.435);
  });
  limb([[-0.09, 1.447], [0, 1.462], [0.09, 1.447]], 0.034, "#92404a");
  shape("#a7a0a8", () => ctx.arc(0.004, 1.578, 0.036, 0, 7));
  limb([[-0.085, 1.3], [0, 1.275], [0.085, 1.3]], 0.075, WOOL);
  limb([[0.06, 1.27], [0.075, 1.02]], 0.062, "#8f5423");
  limb([[-0.07, 1.315], [0, 1.293], [0.07, 1.315]], 0.02, "#bd7a3a");

  // Snow that has had time to settle.
  limb([[-0.198, 1.243], [-0.15, 1.288], [-0.105, 1.305]], 0.028, "#c3d4f0");
  limb([[0.198, 1.243], [0.15, 1.288], [0.105, 1.305]], 0.028, "#b4c7e8");
  limb([[-0.05, 1.553], [0, 1.566], [0.052, 1.552]], 0.018, "#c3d4f0");
  limb([[0.135, 0.52], [0.31, 0.52]], 0.014, "#b4c7e8");

  // The other arm. The hand comes up in front of them, not high, not sure: seen
  // from here the forearm gets short, then long again. It never leaves the cell.
  const s: [number, number] = [-0.18, 1.2];
  const a = 0.17 + 0.15 * lift;
  const e: [number, number] = [s[0] - Math.sin(a) * 0.27, s[1] - Math.cos(a) * 0.27];
  const b = 2.95 * lift;
  const out = 0.045 + 0.02 * Math.sin(b) + wave * 0.24;
  const m: [number, number] = [e[0] - out, e[1] - Math.cos(b) * 0.24];
  limb([s, e, m], 0.112, "#0f1730");
  limb([s, e, m], 0.095, COAT_LIT);
  // The mitten goes on in the direction of the arm, and the thumb is inside.
  const up1 = -Math.cos(b);
  const q: [number, number] = [m[0] - out * 0.2, m[1] + up1 * 0.055];
  const turn = up1 > 0 ? wave * 0.9 + 0.12 : -0.1;
  shape("#c98240", () => ctx.ellipse(q[0], q[1], 0.046, 0.058 - 0.012 * Math.sin(b), turn, 0, 7));
  shape("#c98240", () => ctx.ellipse(q[0] + 0.044, q[1] - 0.012 * up1, 0.016, 0.03, turn - 0.5 * up1, 0, 7));
}
