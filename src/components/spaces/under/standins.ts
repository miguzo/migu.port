/**
 * STAND-INS. Every picture of this space comes out of `picture()`. When the
 * rendered ones exist, load them there from /next/image/spaces/under/ and
 * delete everything else in this file.
 *
 *   letter-1 to letter-5: a wet sheet seen flat, alpha outside the paper, the
 *     same width over height as in letters.ts
 *   figure: somebody's outline, white on black, 256 x 512
 */
import { SHEETS, type Hand, type Sheet } from "./letters";

export type PictureName = `letter-${number}` | "figure";

export async function picture(name: PictureName): Promise<HTMLCanvasElement> {
  return name === "figure" ? figure() : letter(Number(name.slice(7)) - 1);
}

const W = 768;

/** The same numbers every time: a letter must not change between two visits. */
function dice(seed: number) {
  let s = seed * 7919 + 17;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

function sheet2d(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext("2d")! };
}

let grain: HTMLCanvasElement | null = null;
/** Grey noise, blown up at several sizes to make fibres and stains. */
function noise() {
  if (grain) return grain;
  const { canvas, ctx } = sheet2d(128, 128);
  const image = ctx.createImageData(128, 128);
  const roll = dice(3);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = 150 + roll() * 105;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = v;
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return (grain = canvas);
}

/** Two people. Real handwriting replaces both. */
const HANDS: Record<Hand, { font: string; ink: string; slant: number; size: number; loose: number }> = {
  top: {
    font: '"Bradley Hand", "Segoe Print", "Noteworthy", "Comic Neue", cursive',
    ink: "22, 27, 48", slant: 0.02, size: 1, loose: 1,
  },
  low: {
    font: '"Ink Free", "Segoe Script", "Snell Roundhand", "Dancing Script", cursive',
    ink: "58, 30, 18", slant: -0.2, size: 1.12, loose: 1.7,
  },
};

function outline(roll: () => number, w: number, h: number, sheet: Sheet) {
  const m = 14;
  const points: [number, number][] = [];
  const edge = (x0: number, y0: number, x1: number, y1: number, burnt: boolean) => {
    const n = burnt ? 46 : 12;
    let bite = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const nx = (y1 - y0) / Math.hypot(x1 - x0, y1 - y0);
      const ny = -(x1 - x0) / Math.hypot(x1 - x0, y1 - y0);
      bite = burnt ? bite * 0.72 + (roll() - 0.32) * 26 : (roll() - 0.5) * 5;
      const deep = burnt ? -(10 + 34 * Math.sin(Math.PI * t) ** 0.7 * (0.55 + 0.45 * Math.sin(t * 9 + 1)) + bite) : bite;
      points.push([x0 + (x1 - x0) * t + nx * deep, y0 + (y1 - y0) * t + ny * deep]);
    }
  };
  edge(m, m, w - m, m, false);
  edge(w - m, m, w - m, h - m, sheet.burnt === "right");
  edge(w - m, h - m, m, h - m, sheet.burnt === "bottom");
  edge(m, h - m, m, m, false);
  return points;
}

function letter(index: number) {
  const sheet = SHEETS[index];
  const w = W;
  const h = Math.round(W / sheet.ratio);
  const roll = dice(index + 11);
  const { canvas, ctx } = sheet2d(w, h);
  const points = outline(roll, w, h, sheet);
  const trace = () => {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  };

  // ---------- PAPER ----------
  ctx.fillStyle = sheet.hand === "top" ? "#ddd6c4" : "#d2cdb8";
  trace();
  ctx.fill();
  ctx.globalCompositeOperation = "source-atop";
  ctx.imageSmoothingQuality = "high";
  const layer = (scale: number, alpha: number, stretch = 1) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = "multiply";
    ctx.translate(-roll() * 200, -roll() * 200);
    for (let x = 0; x < w + 200; x += 128 * scale * stretch)
      for (let y = 0; y < h + 200; y += 128 * scale) ctx.drawImage(noise(), x, y, 128 * scale * stretch, 128 * scale);
    ctx.restore();
  };
  layer(1.4, 0.35, 2.6);
  layer(9, 0.5);
  layer(34, 0.55);

  // Tide marks: where the water stopped for a while.
  for (let i = 0; i < 5; i++) {
    const x = roll() * w;
    const y = roll() * h;
    const r = 70 + roll() * 190;
    const g = ctx.createRadialGradient(x, y, r * 0.7, x, y, r);
    g.addColorStop(0, "rgba(120, 100, 66, 0)");
    g.addColorStop(0.86, `rgba(120, 100, 66, ${0.05 + roll() * 0.07})`);
    g.addColorStop(0.95, "rgba(96, 76, 46, 0.2)");
    g.addColorStop(1, "rgba(120, 100, 66, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // Folded once each way, to fit in a pocket.
  const fold = (x0: number, y0: number, x1: number, y1: number) => {
    ctx.lineWidth = 7;
    ctx.strokeStyle = "rgba(70, 58, 38, 0.13)";
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(255, 250, 236, 0.5)";
    ctx.beginPath(); ctx.moveTo(x0 + 2, y0 + 2); ctx.lineTo(x1 + 2, y1 + 2); ctx.stroke();
  };
  fold(0, h * 0.5 + 6, w, h * 0.5 - 5);
  fold(w * 0.5 - 4, 0, w * 0.5 + 6, h);

  // ---------- WRITING ----------
  const hand = HANDS[sheet.hand];
  const room = sheet.burnt === "right" ? 0.76 : 0.83;
  let size = 130 * hand.size;
  ctx.font = `${size}px ${hand.font}`;
  const widest = Math.max(...sheet.text.map((l) => ctx.measureText(l).width));
  size = Math.min(size, (size * room * w) / widest, (h * 0.74) / (sheet.text.length * 1.12));
  const gap = size * 1.24;
  const top = h * (sheet.burnt === "bottom" ? 0.44 : 0.51) - ((sheet.text.length - 1) * gap) / 2 + size * 0.3;
  ctx.textBaseline = "alphabetic";
  const write = (blurred: boolean) => {
    const again = dice(index + 101);
    ctx.font = `${size}px ${hand.font}`;
    sheet.text.forEach((line, n) => {
      let x = w * 0.09 + again() * 16 * hand.loose;
      const y0 = top + n * gap;
      const climb = (again() - 0.6) * 0.035 * hand.loose;
      for (const c of line) {
        ctx.save();
        ctx.translate(x, y0 + (x - w * 0.1) * climb + (again() - 0.5) * 3.4 * hand.loose);
        ctx.transform(1, 0, hand.slant, 1, 0, 0);
        ctx.rotate((again() - 0.5) * 0.05 * hand.loose);
        const press = 0.8 + again() * 0.2;
        if (blurred) {
          // The canvas filter is missing in Safari. A shadow is a blur too.
          ctx.shadowColor = `rgba(${hand.ink}, ${sheet.hand === "low" ? 0.5 : 0.34})`;
          ctx.shadowBlur = 15;
          ctx.shadowOffsetX = 4000;
          ctx.shadowOffsetY = 9;
          ctx.fillText(c, -4000, 0);
        } else {
          ctx.fillStyle = `rgba(${hand.ink}, ${press})`;
          ctx.fillText(c, 0, 0);
          ctx.lineWidth = size * 0.012;
          ctx.strokeStyle = `rgba(${hand.ink}, ${press * 0.8})`;
          ctx.strokeText(c, 0, 0);
        }
        ctx.restore();
        x += ctx.measureText(c).width * (0.97 + again() * 0.05);
      }
    });
  };
  write(true);
  write(false);
  // Ink that ran before it dried.
  for (let i = 0; i < 4; i++) {
    const x = w * (0.15 + roll() * 0.65);
    const y = top + Math.floor(roll() * sheet.text.length) * gap;
    const g = ctx.createLinearGradient(0, y, 0, y + 90 + roll() * 90);
    g.addColorStop(0, `rgba(${hand.ink}, 0.2)`);
    g.addColorStop(1, `rgba(${hand.ink}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 5 + roll() * 7, 190);
  }

  // ---------- EDGES ----------
  ctx.lineJoin = "round";
  if (sheet.burnt) {
    const right = sheet.burnt === "right";
    const near = points.filter(([x, y]) => (right ? x > w * 0.72 : y > h * 0.7));
    const char = (width: number, style: string) => {
      ctx.lineWidth = width;
      ctx.strokeStyle = style;
      ctx.beginPath();
      near.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    };
    for (let i = 0; i < 9; i++) char(130 - i * 12, "rgba(92, 52, 20, 0.055)");
    for (let i = 0; i < 6; i++) char(52 - i * 6, "rgba(38, 20, 10, 0.2)");
    char(15, "rgba(8, 6, 5, 0.95)");
  }
  trace();
  ctx.lineWidth = 5;
  ctx.strokeStyle = sheet.burnt ? "rgba(60, 44, 26, 0.3)" : "rgba(250, 244, 228, 0.45)";
  ctx.stroke();
  return canvas;
}

/** Standing, arms down, a sheet of paper in one hand, the face lifted. */
function figure() {
  const { canvas, ctx } = sheet2d(256, 512);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 256, 512);
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#fff";
  ctx.lineCap = ctx.lineJoin = "round";
  // Head, tipped back a little, and hair to the neck.
  ctx.save();
  ctx.translate(127, 74);
  ctx.rotate(-0.13);
  ctx.beginPath();
  ctx.ellipse(0, 0, 24, 31, 0, 0, 7);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-25, -10);
  ctx.bezierCurveTo(-30, 18, -31, 36, -25, 48);
  ctx.bezierCurveTo(-12, 54, 12, 54, 27, 45);
  ctx.bezierCurveTo(31, 30, 29, 8, 24, -12);
  ctx.fill();
  ctx.restore();
  // Neck, coat, legs.
  ctx.beginPath();
  ctx.moveTo(117, 96);
  ctx.bezierCurveTo(116, 118, 106, 122, 84, 130);
  ctx.bezierCurveTo(70, 136, 67, 150, 66, 176);
  ctx.bezierCurveTo(64, 226, 74, 262, 72, 330);
  ctx.bezierCurveTo(96, 340, 160, 342, 184, 328);
  ctx.bezierCurveTo(180, 262, 192, 226, 190, 178);
  ctx.bezierCurveTo(189, 150, 186, 136, 172, 130);
  ctx.bezierCurveTo(150, 122, 142, 116, 141, 96);
  ctx.fill();
  ctx.lineWidth = 21;
  ctx.beginPath();
  ctx.moveTo(77, 152);
  ctx.bezierCurveTo(62, 196, 56, 232, 60, 280);
  ctx.moveTo(179, 152);
  ctx.bezierCurveTo(194, 196, 199, 232, 194, 276);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(92, 326); ctx.lineTo(97, 474); ctx.lineTo(84, 490); ctx.lineTo(118, 490);
  ctx.lineTo(126, 338); ctx.lineTo(137, 490); ctx.lineTo(171, 490); ctx.lineTo(157, 474);
  ctx.lineTo(166, 326);
  ctx.fill();
  // The paper is thin: some of the light comes through it.
  ctx.save();
  ctx.translate(199, 306);
  ctx.rotate(0.16);
  ctx.fillStyle = "#8a8a8a";
  ctx.fillRect(-17, -14, 36, 46);
  ctx.restore();
  return canvas;
}
