"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { PICTURE_H, PICTURE_W } from "@/components/hub/geometry";
import type { SpaceProps } from "./types";
import { ART, EMPTY, HUB_RATIO, loadFrame, seat, type Box, type Frame } from "./floor-snow/frame";
import { SnowRenderer, type Look, type Slot } from "./floor-snow/renderer";
import { SnowSound } from "./floor-snow/sound";
import { loadWalk, Stills, type Rect, type View } from "./stills";
import styles from "./floor-snow/snow.module.css";

/** Moving back from the picture, and going back into it. */
const OUT_MS = 2900;
const IN_MS = 1900;
const FADE_MS = 500;
/** From far out in the field one is home a little later. */
const FAR_MS = 90;
/** The canvas takes over from the page's own picture, which looks the same. */
const TAKEOVER_MS = 180;
/** Without its pictures there is no outside. Give the visitor the hub back. */
const LOAD_LIMIT_MS = 15000;
/** She leaves the television, and is there again, while everything moves. */
const EMPTY_FROM = 0.3;
const EMPTY_AT = 0.8;

/** Moved less than this, a press was a touch. */
const TAP_PX = 10;
/** Each still stands this much further from the house than the one before. */
const APART = Math.log(1.27);
/** One pull is one step, and one step is so many stills. */
const STEP = 3;
const PULL_PX = 150;
const WHEEL_PX = 140;
const WHEEL_REST_MS = 170;
/** This much of a step is meant. Less falls back. */
const MEANT = 0.2;
/** The first still gives way to the page's own picture over this much. */
const JOIN = 0.1;
/** Seen from further away the lit window is small. A finger is not. */
const REACH = { mouse: 6, touch: 24 };
/** Under this part of the window there is only snow. */
const GROUND = 0.82;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Slow to leave, slow to arrive. */
const ease = (t: number) => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2);

const picture = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });

export default function FloorSnow(props: SpaceProps) {
  const { audio, direct, reduced, leaving, onLeave, far = 0 } = props;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<HTMLCanvasElement>(null);
  const flat = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLButtonElement>(null);
  /** Set once if there is no WebGL: plain images stand in for the canvas. */
  const [plain, setPlain] = useState<{ hub: string; size: string; frame: Frame } | null>(null);

  const leave = useRef(onLeave);
  const pictureNow = useRef(props.picture);
  useEffect(() => { leave.current = onLeave; pictureNow.current = props.picture; });

  /** Filled by the effect below, for `leaving`. */
  const go = useRef<{ back: () => void } | null>(null);
  useEffect(() => {
    if (leaving) go.current?.back();
  }, [leaving]);

  useEffect(() => {
    const el = root.current!;
    const cv = canvas.current!;
    const fieldCv = field.current!;
    const boxEl = box.current!;
    const size = Math.min(window.innerWidth, window.innerHeight) < 700 ? "-small" : "";
    const hubImage = document.querySelector<HTMLImageElement>("[data-picture] img");
    const hubSrc = hubImage?.currentSrc || "/next/image/carsnew.png";

    let gone = false;
    let raf = 0;
    let gl: SnowRenderer | null = null;
    let stills: Stills | null = null;
    const sound = new SnowSound(audio);
    const done = () => {
      if (gone) return;
      gone = true;
      cancelAnimationFrame(raf);
      leave.current();
    };

    // ---------- STATE ----------
    /** `here` is outside, wherever that is. `far` waits for the pictures there. */
    let phase: "load" | "far" | "out" | "here" | "in" = "load";
    let since = performance.now();
    let lasts = OUT_MS;
    /** The whole page fades, and what is under it is the hub. */
    let fading = 0;
    let frame: Frame | null = null;
    /**
     * Where one stands, counted in stills. 0 is the first of them, at the
     * window. Below 0 one is on the way out of the hub picture, `hubAt` is
     * that picture itself.
     */
    let q = 0;
    let from = 0;
    let hubAt = -5;
    /** Where the hand wants to be, and the stop it started from. */
    let aim = 0;
    let stop = 0;
    let settled = false;
    /** Looking around: where the eye is, and where it is going. */
    const eye = { x: 0, y: 0, tx: 0, ty: 0 };
    const mouse = { x: 0, y: 0, seen: false };
    let press: null | {
      id: number; x: number; y: number; mouse: boolean; pane: boolean;
      way: null | "walk" | "look"; tx: number;
    } = null;
    let wheelAt = 0;
    const fingers = new Map<number, readonly [number, number]>();
    let pinch: null | { apart: number; from: number } = null;
    let look: Look | null = null;
    let view: View | null = null;
    let drawn = "";
    let drawnFar = "";

    // ---------- PICTURES ----------
    const abort = new AbortController();
    const limit = setTimeout(() => { if (phase === "load" || phase === "far") done(); }, LOAD_LIMIT_MS);
    try {
      gl = new SnowRenderer(cv);
    } catch { /* plain images, once the frame is known */ }
    const put = (slot: Slot, src: string) =>
      picture(src).then((img) => {
        if (gone) return;
        gl?.put(slot, img);
        drawn = "";
      });

    Promise.all([
      loadFrame(abort.signal),
      put("hub", hubSrc),
      put("snow", `${ART}snow${size}.webp`),
    ]).then(([it]) => {
      if (gone || phase !== "load") return;
      frame = it;
      if (!gl) setPlain({ hub: hubSrc, size, frame });
      if (it.glass) put("glass", `${ART}glass${size}.webp`).catch(() => { /* clean panes, then */ });
      const folder = `${ART}walk/`;
      const walk = it.walk && gl
        ? loadWalk(folder, abort.signal).then((walked) => { if (!gone) stills = new Stills(fieldCv, walked, folder); })
        : Promise.reject(new Error("No walk"));
      // Without it the window is as far as one goes.
      walk.then(() => { if (far) phase = "far"; }, () => { if (far) begin(it); });
      if (!far) begin(it);
    }).catch(done);
    put("empty", `${ART}empty.webp`).catch(() => { /* she stays */ });

    const begin = (it: Frame) => {
      if (gone) return;
      phase = "out";
      since = performance.now() + TAKEOVER_MS;
      hubAt = q = from = reduced ? 0 : hubNow(it);
      el.dataset.ready = "1";
      sound.out(reduced ? 0.6 : OUT_MS / 1000, 0, reduced);
    };

    // ---------- FROM ONE PLACE TO ANOTHER ----------
    /** How far away the hub picture is from the window, in stills. */
    const hubNow = (f: Frame) => {
      const vw = window.innerWidth;
      const w0 = pictureNow.current().width || vw;
      return -Math.max(1, Math.log(w0 / seat(f, vw, window.innerHeight).hub) / APART);
    };
    const letGo = () => {
      press = pinch = null;
      delete el.dataset.hand;
    };
    /** Home, from anywhere: the lit window always leads there. */
    const back = () => {
      if (phase === "load" || phase === "far") { done(); return; }
      if (phase === "in") return;
      phase = "in";
      since = performance.now();
      from = q;
      letGo();
      lasts = IN_MS + Math.max(0, q) * FAR_MS;
      // All the way in one go, if every picture of it is there.
      if (reduced || (q > JOIN && !stills?.whole(q))) lasts = fading = FADE_MS;
      sound.home(lasts / 1000, !!fading);
      if (fading) {
        el.style.transitionDuration = `${fading}ms`;
        el.style.opacity = "0";
      }
    };
    go.current = { back };

    const first = () => stills?.way.home ?? 0;
    const last = () => (stills ? stills.way.stills.length - 1 : 0);
    const near = (at: number) => clamp(at, first(), last());
    /** To a stop. Every new one is a step in the snow. */
    const walkTo = (at: number) => {
      const next = near(at);
      aim = next;
      if (next !== stop) sound.walk(next / last());
      stop = next;
    };
    /** The hand let go: on to the next stop, or back to the last one. */
    const settle = () => {
      const by = (aim - stop) / STEP;
      walkTo(stop + STEP * Math.sign(by) * Math.ceil(Math.abs(by) - MEANT));
    };

    // ---------- THE HAND ----------
    /** The lit pane, in CSS pixels, all the way round. */
    const pane = () => {
      if (!look || !frame) return null;
      const { x, y, hub } = look;
      if (q <= JOIN || !view || !stills) return frame.pane.map((p) => [x + p[0] * hub, y + p[1] * hub] as const);
      return stills.pane(view)?.map((p) => [p[0] * window.innerWidth, p[1] * window.innerHeight] as const) ?? null;
    };
    const paneBox = () => {
      const at = pane();
      if (!at) return null;
      const xs = at.map((p) => p[0]);
      const ys = at.map((p) => p[1]);
      return { l: Math.min(...xs), t: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) };
    };
    const onPane = (e: PointerEvent) => {
      const b = (phase === "here" || phase === "out") && paneBox();
      if (!b) return false;
      const m = e.pointerType === "mouse" ? REACH.mouse : REACH.touch;
      return e.clientX > b.l - m && e.clientX < b.r + m && e.clientY > b.t - m && e.clientY < b.b + m;
    };
    const point = (e: PointerEvent) => {
      if (onPane(e)) el.dataset.hand = "go";
      else if (stills && phase === "here") el.dataset.hand = "look";
      else delete el.dataset.hand;
    };
    const apart = () => {
      const [a, b] = [...fingers.values()];
      return Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]));
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        fingers.set(e.pointerId, [e.clientX, e.clientY]);
        if (fingers.size === 2) {
          press = null;
          pinch = { apart: apart(), from: aim };
          return;
        }
      }
      if (e.button !== 0 || press || (phase !== "here" && phase !== "out")) return;
      press = {
        id: e.pointerId, x: e.clientX, y: e.clientY, mouse: e.pointerType === "mouse", pane: onPane(e), way: null, tx: eye.tx,
      };
    };
    const onMove = (e: PointerEvent) => {
      if (fingers.has(e.pointerId)) {
        fingers.set(e.pointerId, [e.clientX, e.clientY]);
        if (pinch && fingers.size === 2) {
          aim = near(clamp(pinch.from + Math.log(pinch.apart / apart()) / APART, stop - STEP, stop + STEP));
          return;
        }
      }
      if (!press) {
        if (e.pointerType === "mouse") {
          mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
          mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
          mouse.seen = true;
          point(e);
        }
        return;
      }
      if (e.pointerId !== press.id) return;
      const dx = e.clientX - press.x;
      const dy = e.clientY - press.y;
      if (!press.way) {
        if (Math.hypot(dx, dy) <= TAP_PX) return;
        // Up and down is the way, to the side is a look around.
        press.way = Math.abs(dy) > Math.abs(dx) && stills && phase === "here" ? "walk" : "look";
        press.x = e.clientX;
        press.y = e.clientY;
        if (press.mouse) el.dataset.hand = "held";
        return;
      }
      if (press.way === "walk") aim = near(stop + clamp(dy / PULL_PX, -1, 1) * STEP);
      else eye.tx = press.tx + dx;
    };
    const onUp = (e: PointerEvent) => {
      fingers.delete(e.pointerId);
      if (pinch) {
        pinch = null;
        settle();
      }
      if (press?.id !== e.pointerId) return;
      const { way, pane: onIt, y } = press;
      press = null;
      if (way === "walk") settle();
      else if (!way && e.type === "pointerup") {
        // One touch, and one is home. On the snow, one step further from it.
        if (onIt) { back(); return; }
        if (stills && phase === "here" && y > window.innerHeight * GROUND) walkTo(stop + STEP);
      }
      if (e.pointerType === "mouse") point(e);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") back();
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!step || !stills || phase !== "here") return;
      e.preventDefault();
      walkTo(stop + step * STEP);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!stills || phase !== "here" || press) return;
      const px = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1) * (e.ctrlKey ? 6 : 1);
      aim = near(clamp(aim + (px / WHEEL_PX) * STEP, stop - STEP, stop + STEP));
      wheelAt = performance.now();
    };
    // A finger that rests is not a request for a menu.
    const onMenu = (e: Event) => { if (press && !press.mouse) e.preventDefault(); };

    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    el.addEventListener("contextmenu", onMenu);
    el.addEventListener("wheel", onWheel, { passive: false });
    boxEl.addEventListener("click", back);

    // ---------- EVERY FRAME ----------
    let boxed = "";
    let previous = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      if (phase === "load" || !frame) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      // ---------- THE STILLS ----------
      let inside: Box | undefined;
      let perHub = 1;
      if (stills) {
        const wide = stills.first("wide");
        perHub = (wide[1] - wide[0]) / frame.w;
        const tall = stills.first("tall").map((v) => v / perHub);
        const { hub } = seat(frame, vw, vh);
        const shape = vw < vh * 0.85 && vw <= (tall[1] - tall[0]) * hub ? "tall" : "wide";
        if (stills.shape !== shape) {
          const turned = !!stills.shape;
          stills.use(shape);
          drawnFar = "";
          // The phone was turned. The other pictures begin somewhere else.
          if (turned) aim = stop = first() + STEP * Math.round((stop - first()) / STEP);
        }
        if (phase === "far") {
          hubAt = hubNow(frame);
          q = aim = stop = first() + STEP * Math.round(((last() - first()) * far) / STEP);
        }
        if (stills.prepare(Math.max(0, q))) drawnFar = "";
        if (shape === "tall") inside = [tall[0], -tall[3], tall[1], -tall[2]];
      }

      // ---------- WHERE ONE STANDS ----------
      if (phase === "out" || phase === "in") {
        const k = clamp((now - since) / (reduced ? FADE_MS : phase === "in" ? lasts : OUT_MS), 0, 1);
        if (fading) {
          if (k === 1) { done(); return; }
        } else {
          const to = phase === "in" ? hubAt : 0;
          if (!reduced) q = from + (to - from) * ease(k);
          // The last picture is the hub's own, and has been drawn.
          if (k === 1 && phase === "in") { if (settled) { done(); return; } settled = true; }
          if (k === 1 && phase === "out") {
            phase = "here";
            aim = stop = first();
          }
        }
      } else {
        if (stills && !stop && first()) aim = stop = first();
        if (wheelAt && now - wheelAt > WHEEL_REST_MS) {
          wheelAt = 0;
          settle();
        }
        // Never into a picture that is still on its way.
        const [lo, hi] = stills?.open(q) ?? [0, 0];
        const at = clamp(aim, Math.min(lo, q), Math.max(hi, q));
        q += (at - q) * (reduced ? 1 : 1 - Math.exp(-dt * (press || pinch || wheelAt ? 12 : 3.4)));
        if (Math.abs(at - q) < 1e-3) q = at;
      }

      // ---------- WHERE THE EYE LOOKS ----------
      if (phase === "far" && drawnFar) {
        phase = "here";
        el.dataset.ready = "1";
        sound.out(1.5, q / last(), true);
      }
      const s = seat(frame, vw, vh, q > 0 ? inside : undefined);
      if (mouse.seen && !press) {
        eye.tx = mouse.x > 0 ? mouse.x * s.minX : -mouse.x * s.maxX;
        // Only the outer part of the window looks away, the middle stays put.
        const my = Math.sign(mouse.y) * smooth(0.25, 1, Math.abs(mouse.y));
        eye.ty = my > 0 ? my * s.minY : -my * s.maxY;
      }
      eye.tx = clamp(eye.tx, s.minX, s.maxX);
      eye.ty = clamp(eye.ty, s.minY, s.maxY);
      const follow = 1 - Math.exp(-dt * (press?.way === "look" ? 22 : reduced ? 30 : 2.6));
      eye.x += (eye.tx - eye.x) * follow;
      eye.y += (eye.ty - eye.y) * follow;

      // ---------- THE FIRST PICTURE, WITH THE HUB IN IT ----------
      const outside = clamp(1 - q / hubAt, 0, 1);
      const r = pictureNow.current();
      const w0 = r.width || s.hub;
      const hub = w0 * Math.pow(s.hub / w0, outside);
      const k = Math.abs(s.hub - w0) < 1 ? outside : (hub - w0) / (s.hub - w0);
      const x0 = r.left + r.width / 2;
      const y0 = r.top + r.height / 2;
      const on = q > 0 && !!stills;
      const less = on ? Math.exp(-Math.min(q, JOIN) * APART) : 1;
      look = {
        x: (x0 + (s.x + eye.x - x0) * k - vw / 2) * less + vw / 2,
        y: (y0 + (s.y + eye.y - y0) * k - vh / 2) * less + vh / 2,
        hub: hub * less,
        reveal: Math.pow(clamp(outside * 1.4, 0, 1), 0.6),
        empty: smooth(EMPTY_FROM, EMPTY_AT, outside),
      };
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      // ---------- AND THE ONES FURTHER BACK ----------
      if (on && stills) {
        // The same part of every still as the window shows of the first one.
        const [l, rr, b, t] = stills.first();
        const part = [
          ((-(s.x + eye.x) / s.hub) * perHub - l) / (rr - l),
          (((vw - s.x - eye.x) / s.hub) * perHub - l) / (rr - l),
          ((-(vh - s.y - eye.y) / s.hub) * perHub - b) / (t - b),
          (((s.y + eye.y) / s.hub) * perHub - b) / (t - b),
        ];
        const v = stills.view(q);
        const [wl, wr, wb, wt] = v.win;
        const win: Rect = [
          wl + part[0] * (wr - wl), wl + part[1] * (wr - wl), wb + part[2] * (wt - wb), wb + part[3] * (wt - wb),
        ];
        view = { ...v, win };
        const key = [q, ...win, vw, vh, dpr].map((n) => n.toFixed(5)).join();
        if (key !== drawnFar && stills.draw(q, view, vw, vh, dpr)) drawnFar = key;
        fieldCv.style.opacity = drawnFar ? clamp(q / JOIN, 0, 1).toFixed(3) : "0";
      } else if (fieldCv.style.opacity !== "0") fieldCv.style.opacity = "0";

      // Nothing moves out there, so most of the time there is nothing to do.
      const covered = on && q >= JOIN && !!drawnFar;
      const key = [look.x, look.y, look.hub, look.reveal, look.empty, vw, vh, dpr].map((v) => v.toFixed(3)).join();
      if (key !== drawn && !covered) {
        if (gl) gl.draw(look, frame, vw, vh, dpr);
        if (gl || drawPlain(flat.current, look, frame)) drawn = key;
      }
      const b = paneBox();
      const where = (b ? [b.l, b.t, b.r - b.l, b.b - b.t] : [0, 0, 0, 0]).map((v) => `${v.toFixed(1)}px`);
      if (where.join() !== boxed) {
        boxed = where.join();
        boxEl.style.transform = `translate(${where[0]}, ${where[1]})`;
        boxEl.style.width = where[2];
        boxEl.style.height = where[3];
      }
    };
    raf = requestAnimationFrame(tick);

    const onVisible = () => {
      cancelAnimationFrame(raf);
      previous = performance.now();
      if (!document.hidden && !gone) raf = requestAnimationFrame(tick);
    };
    document.addEventListener("visibilitychange", onVisible);
    const onLost = (e: Event) => { e.preventDefault(); done(); };
    cv.addEventListener("webglcontextlost", onLost);
    fieldCv.addEventListener("webglcontextlost", onLost);

    return () => {
      gone = true;
      go.current = null;
      clearTimeout(limit);
      cancelAnimationFrame(raf);
      abort.abort();
      sound.stop();
      gl?.dispose();
      stills?.dispose();
      document.removeEventListener("visibilitychange", onVisible);
      cv.removeEventListener("webglcontextlost", onLost);
      fieldCv.removeEventListener("webglcontextlost", onLost);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey);
      el.removeEventListener("contextmenu", onMenu);
      el.removeEventListener("wheel", onWheel);
      boxEl.removeEventListener("click", back);
    };
    // One visit, one run. `audio`, `direct` and `reduced` do not change in it.
  }, [audio, direct, reduced, far]);

  return (
    <div ref={root} className={styles.snow}>
      <canvas ref={canvas} aria-hidden className={styles.canvas} style={plain ? { display: "none" } : undefined} />
      <canvas ref={field} aria-hidden className={styles.canvas} style={{ opacity: 0 }} />
      {plain && (
        <div ref={flat} aria-hidden className={styles.flat}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img data-l="snow" src={`${ART}snow${plain.size}.webp`} alt="" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={plain.hub} alt="" style={place(plain.frame, [0, 0, PICTURE_W, PICTURE_H])} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img data-l="empty" src={`${ART}empty.webp`} alt="" style={place(plain.frame, EMPTY)} />
          {plain.frame.glass && (
            // eslint-disable-next-line @next/next/no-img-element
            <img data-l="glass" src={`${ART}glass${plain.size}.webp`} alt="" />
          )}
        </div>
      )}
      <button ref={box} type="button" tabIndex={-1} aria-label="Back into the room" className={styles.box} />
    </div>
  );
}

/** A box of the hub picture, as percentages of the wide one. */
function place(f: Frame, [l, t, r, b]: Box): CSSProperties {
  const pct = (n: number) => `${(n * 100).toFixed(4)}%`;
  return {
    left: pct((f.left - 0.5 + l / PICTURE_W) / f.w),
    top: pct((f.up - HUB_RATIO / 2 + t / PICTURE_W) / f.h),
    width: pct((r - l) / PICTURE_W / f.w),
    height: pct((b - t) / PICTURE_W / f.h),
  };
}

/** The same picture out of stacked images, for a browser without WebGL. */
function drawPlain(el: HTMLDivElement | null, look: Look, f: Frame) {
  if (!el) return false;
  el.style.width = `${f.w * look.hub}px`;
  el.style.height = `${f.h * look.hub}px`;
  el.style.transform = `translate(${look.x - f.left * look.hub}px, ${look.y - f.up * look.hub}px)`;
  el.style.setProperty("--reveal", String(look.reveal));
  el.style.setProperty("--empty", String(look.empty));
  return true;
}
