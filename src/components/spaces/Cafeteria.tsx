"use client";
import { useEffect, useRef } from "react";
import type { SpaceProps } from "./types";
import { FlatRenderer } from "./cafeteria/flat";
import { approach, frameOutline, paperPath, TEAR } from "./cafeteria/hole";
import { focal, frameFor, type Frame } from "./cafeteria/plan";
import { CafeteriaRenderer, type Look } from "./cafeteria/renderer";
import { Sensor, Stillness } from "./cafeteria/sensor";
import { CafeteriaSound } from "./cafeteria/sound";
import { canvas as sheet, loadImages } from "./cafeteria/standins";
import { POSES } from "./cafeteria/standins-outside";
import { PICTURE_H, PICTURE_W } from "@/components/hub/geometry";
import styles from "./cafeteria/cafeteria.module.css";

/** Through the hole, and back out of it. */
const IN_MS = 2700;
const OUT_MS = 1900;
const FADE_MS = 500;
/** The way in stops here, in front of the light, until the pictures are there. */
const HOLD_AT = 0.4;
/** The pictures may be this late before the visitor starts without them. */
const PATIENCE_MS = 600;
const LOAD_LIMIT_MS = 15000;
/** Frames in which to catch the strip as the hub has painted it. */
const TRIES = 14;

/** The eye arrives a little before the body, and the last tube strikes. */
const ARRIVE_AT = 0.74;
const STRIKE_MS = 650;

/** In the dark, the window is the only thing left to look at. */
const LEAN = 1.3;
const LEAN_AFTER_MS = 1200;

/** Somebody has been looked at for this long. They wave, once. */
const WAVE_AFTER_MS = 12000;

/** The paper follows the pointer this far, in CSS pixels. The room hardly. */
const SHIFT = { mouse: 9, touch: 5 };
const TURN = 0.011;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const towards = (from: number, to: number, dt: number, tau: number) => to + (from - to) * Math.exp(-dt / tau);

/** How far the pupil opens for this much light, 1 with all the tubes on. */
const pupil = (light: number) => 1 / (0.11 + 0.89 * light ** 0.6);

/**
 * The hand goes up halfway, thinks about it, goes up, waves, and is put away.
 * Returns two drawings and how much of the second.
 */
function waving(t: number, still: boolean): [number, number, number] {
  const { up, count } = POSES;
  const between = (v: number): [number, number, number] => [Math.floor(v), Math.ceil(v), v - Math.floor(v)];
  if (t < 0) return [0, 0, 0];
  if (t < 1.9) return between(4 * smooth(0, 0.8, t) + (up - 4) * smooth(1.2, 1.9, t));
  const turns = still ? 0 : 3;
  const waves = turns * 0.66;
  const pause = still ? 2.4 : 0.3;
  if (t < 1.9 + waves) {
    const i = ((t - 1.9) / 0.66) * (count - up);
    const n = count - up;
    const pose = (k: number) => (k % n === 0 ? up : up + (k % n));
    return [pose(Math.floor(i)), pose(Math.floor(i) + 1), i - Math.floor(i)];
  }
  return between(up * (1 - smooth(0, 1.1, t - 1.9 - waves - pause)));
}

export default function Cafeteria(props: SpaceProps) {
  const { audio, direct, reduced, leaving, onLeave } = props;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const paper = useRef<HTMLButtonElement>(null);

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
    const edge = paper.current!;
    const hubImage = document.querySelector<HTMLImageElement>("[data-picture] img");
    const openings = document.querySelector<HTMLCanvasElement>("canvas[data-openings]");

    let gone = false;
    let raf = 0;
    /** Nothing after this. The hub is under us. */
    const done = () => {
      if (gone) return;
      gone = true;
      cancelAnimationFrame(raf);
      leave.current();
    };

    let gl: CafeteriaRenderer | FlatRenderer;
    try {
      gl = new CafeteriaRenderer(cv);
    } catch {
      gl = new FlatRenderer(cv);
    }
    const sound = new CafeteriaSound(audio);
    const sensor = new Sensor(reduced);
    const still = new Stillness();

    // ---------- STATE ----------
    let phase: "load" | "in" | "here" | "out" = "load";
    const born = performance.now();
    let since = born;
    /** 0 on the wall of the hub, 1 in the hole. */
    let p = direct || reduced ? 1 : 0;
    let pictures = false;
    let arrived = false;
    let tries = 0;
    /** The hub's strip is rolled open in what we show. Else we open it. */
    let caught = false;
    let exposure = 1;
    let lids = direct ? 0 : 1;
    let lean = 1;
    let leaning = 1;
    let waveAt = 0;
    let vw = 0;
    let vh = 0;
    let frame: Frame = frameFor(window.innerWidth, window.innerHeight);
    /** Where the pointer has taken the eye, -1 to 1 each way. */
    const eye = { x: 0, y: 0, tx: 0, ty: 0, reach: SHIFT.mouse };
    const press = { x: 0, y: 0, amount: 0, to: 0 };
    let finger: null | { id: number; x: number; y: number; tx: number; ty: number } = null;

    // ---------- PICTURES ----------
    let asked = 0;
    const fetchFrame = (f: Frame) => {
      const mine = ++asked;
      return loadImages(f, () => gone || mine !== asked).then((images) => {
        if (!images || gone) return;
        gl.put(images);
        frame = f;
        pictures = true;
      });
    };
    const fail = () => {
      if (phase === "load") done();
      else back();
    };
    fetchFrame(frame).catch(() => { if (!gone) fail(); });
    const limit = setTimeout(() => { if (!pictures && !gone) fail(); }, LOAD_LIMIT_MS);

    const wall = () => { if (hubImage?.naturalWidth && !gone) gl.hub(hubImage, null); };
    if (hubImage?.complete) wall();
    else hubImage?.addEventListener("load", wall, { once: true });

    /**
     * The rolled strip lives on the hub's own canvas, which can only be read in
     * the very frame that painted it. Ours runs after it, so a few frames do.
     */
    const catchStrip = () => {
      if (!openings?.width || !hubImage?.naturalWidth) return false;
      const copy = sheet(openings.width, openings.height);
      const ctx = copy.getContext("2d", { willReadFrequently: true });
      if (!ctx) return false;
      ctx.drawImage(openings, 0, 0);
      const x = Math.round((TEAR.x / PICTURE_W) * copy.width);
      const y = Math.round((TEAR.y / PICTURE_H) * copy.height);
      if (ctx.getImageData(x, y, 1, 1).data[3] < 200) return false;
      gl.hub(hubImage, copy);
      return true;
    };

    // ---------- SIZE ----------
    const layout = () => {
      if (vw === window.innerWidth && vh === window.innerHeight) return;
      vw = window.innerWidth;
      vh = window.innerHeight;
      const outline = frameOutline(vw, vh);
      gl.outline(outline, vw, vh);
      edge.style.clipPath = paperPath(outline, vw, vh);
      const f = frameFor(vw, vh);
      // A phone was turned. The old pictures stay until the new ones are there.
      if (f !== frame && pictures) fetchFrame(f).catch(() => {});
    };

    // ---------- COMING AND GOING ----------
    const begin = (now: number) => {
      phase = p === 1 ? "here" : "in";
      since = now;
      el.dataset.ready = "1";
      sound.enter(p === 1 ? 1 : IN_MS / 1000, p === 1);
    };
    const arrive = (now: number) => {
      arrived = true;
      el.dataset.here = "1";
      sensor.arrive(now, STRIKE_MS);
      if (!reduced) sound.strike(STRIKE_MS / 1000);
      sound.steps();
    };
    function back() {
      if (gone || phase === "out") return;
      if (phase === "load") { done(); return; }
      phase = "out";
      since = performance.now();
      delete el.dataset.here;
      // Somebody who leaves is somebody who moves.
      if (arrived) sensor.move(since);
      sound.leave(reduced ? FADE_MS / 1000 : (p * OUT_MS) / 1000, reduced);
      if (reduced) {
        el.style.background = "none";
        el.style.opacity = "0";
      }
    }
    go.current = { back };

    // ---------- MOVING ----------
    const onMove = (e: PointerEvent) => {
      const now = performance.now();
      const touch = e.pointerType !== "mouse";
      if (touch && (!finger || e.pointerId !== finger.id)) return;
      if (still.moved(e.clientX, e.clientY, now, touch)) sensor.move(now);
      if (!touch) {
        eye.reach = SHIFT.mouse;
        eye.tx = clamp((e.clientX / vw) * 2 - 1, -1, 1);
        eye.ty = clamp((e.clientY / vh) * 2 - 1, -1, 1);
      } else if (finger) {
        eye.reach = SHIFT.touch;
        eye.tx = clamp(finger.tx - ((e.clientX - finger.x) / vw) * 2.4, -1, 1);
        eye.ty = clamp(finger.ty - ((e.clientY - finger.y) / vh) * 2.4, -1, 1);
      }
      press.x = e.clientX;
      press.y = e.clientY;
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || finger) return;
      finger = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: eye.tx, ty: eye.ty };
      // It has arrived, it has not moved. A finger that rests is still.
      still.rest(e.clientX, e.clientY, performance.now());
    };
    const onUp = (e: PointerEvent) => {
      if (finger?.id === e.pointerId) finger = null;
      press.to = 0;
    };
    const onWheel = () => sensor.move(performance.now());
    const onMenu = (e: Event) => {
      // A finger that stays is the whole idea, not a request for a menu.
      if (finger) e.preventDefault();
    };

    // ---------- THE PAPER ----------
    let pressedAt = 0;
    let going: ReturnType<typeof setTimeout> | undefined;
    const onEdgeEnter = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      press.x = e.clientX;
      press.y = e.clientY;
      press.to = 0.45;
    };
    const onEdgeLeave = () => { press.to = 0; };
    const onEdgeDown = (e: PointerEvent) => {
      press.x = e.clientX;
      press.y = e.clientY;
      press.to = 1;
      pressedAt = performance.now();
      sound.touch();
    };
    const onEdgeClick = () => {
      // The paper gives first, then one goes.
      clearTimeout(going);
      going = setTimeout(back, Math.max(0, 170 - (performance.now() - pressedAt)));
    };

    window.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("wheel", onWheel, { passive: true });
    el.addEventListener("contextmenu", onMenu);
    edge.addEventListener("pointerenter", onEdgeEnter);
    edge.addEventListener("pointerleave", onEdgeLeave);
    edge.addEventListener("pointerdown", onEdgeDown);
    edge.addEventListener("click", onEdgeClick);

    // ---------- EVERY FRAME ----------
    let last = born;
    let skipped = false;
    let calm = false;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      // Lit and still, nothing moves but the snow, and one hardly sees it.
      if (calm && !skipped) { skipped = true; return; }
      skipped = false;
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      layout();

      if (phase === "load") {
        if (p === 1) {
          if (!pictures) return;
          begin(now);
        } else {
          if (!caught) caught = tries++ < TRIES && catchStrip();
          if (!caught && tries < TRIES) return;
          if (!pictures && now - born < PATIENCE_MS) return;
          begin(now);
        }
      }

      if (phase === "in") {
        const pace = pictures ? 1 : clamp((HOLD_AT - p) / 0.12, 0, 1);
        p = Math.min(1, p + (dt * 1000 * pace) / IN_MS);
        if (p === 1) phase = "here";
      } else if (phase === "out") {
        if (!reduced) p = Math.max(0, p - (dt * 1000) / OUT_MS);
        if (reduced ? now - since > FADE_MS : p === 0) { done(); return; }
      }
      if (!arrived && phase !== "out" && p >= ARRIVE_AT) arrive(now);

      const event = sensor.update(now);
      if (event?.type === "off") sound.off(event.row);
      else if (event) sound.on(event.rows, reduced);

      // Until one is there, the last tube has not made up its mind.
      const rows = [0, 1, 2, 3].map((i) => (arrived || reduced ? sensor.level(i, now) : i === 3 ? 0.03 : 1));
      const light = (rows[0] + rows[1] + rows[2] + rows[3]) / 4;
      const dark = sensor.darkSince ? now - sensor.darkSince : -1;

      // The eye: slow to open, quick to close, and never burnt for long.
      const want = pupil(light);
      exposure = Math.min(towards(exposure, want, dt, want > exposure ? 2.4 : 0.14), 1.5 * want);
      if (phase !== "out") lids = Math.min(1, lids + dt / 0.8);

      const close = dark > LEAN_AFTER_MS && !reduced && phase === "here" ? LEAN : 1;
      const tau = close > 1 ? 1.4 : 0.42;
      leaning = towards(leaning, close, dt, tau);
      lean = towards(lean, leaning, dt, tau);

      if (!waveAt && dark > WAVE_AFTER_MS && phase === "here") waveAt = now;

      const follow = reduced ? 0.05 : 0.38;
      eye.x = towards(eye.x, eye.tx, dt, follow);
      eye.y = towards(eye.y, eye.ty, dt, follow);
      press.amount = towards(press.amount, press.to, dt, press.to > press.amount ? 0.06 : 0.2);

      const way = approach(p, pictureNow.current(), vw, vh, caught);
      const px = focal(frame, vw, vh);
      const look: Look = {
        way,
        frame,
        focal: px,
        lean,
        look: {
          x: eye.x * Math.min(TURN, frame.hx - vw / 2 / px),
          y: -eye.y * Math.min(TURN, frame.hy - vh / 2 / px),
        },
        shift: { x: eye.x * eye.reach, y: eye.y * eye.reach * 0.6 },
        rows,
        exposure,
        lids,
        press,
        pose: waving(waveAt ? (now - waveAt) / 1000 : -1, reduced),
        time: reduced ? -1 : ((now - born) / 1000) % 3600,
      };
      gl.draw(look, vw, vh, Math.min(window.devicePixelRatio || 1, 2));

      sound.follow(rows, phase === "out" ? (reduced ? 0 : smooth(0.1, 0.8, p)) : smooth(0.1, 0.9, p), dark / 1000, now);
      calm = phase === "here" && dark < 0 && !press.to && press.amount < 0.01 && lids === 1 && lean < 1.0005 &&
        now - since > IN_MS + 2000 && rows.every((v) => v === 0 || v === 1 || v < 0.01) &&
        Math.abs(exposure - want) < 0.01 && Math.hypot(eye.x - eye.tx, eye.y - eye.ty) < 0.003;
    };
    raf = requestAnimationFrame(tick);

    const onVisible = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      if (document.hidden || gone) return;
      // Somebody who comes back has moved.
      sensor.move(last);
      raf = requestAnimationFrame(tick);
    };
    document.addEventListener("visibilitychange", onVisible);
    const onLost = (e: Event) => { e.preventDefault(); done(); };
    cv.addEventListener("webglcontextlost", onLost);

    return () => {
      gone = true;
      go.current = null;
      clearTimeout(limit);
      clearTimeout(going);
      cancelAnimationFrame(raf);
      sound.stop();
      gl.dispose();
      hubImage?.removeEventListener("load", wall);
      document.removeEventListener("visibilitychange", onVisible);
      cv.removeEventListener("webglcontextlost", onLost);
      window.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("wheel", onWheel);
      el.removeEventListener("contextmenu", onMenu);
      edge.removeEventListener("pointerenter", onEdgeEnter);
      edge.removeEventListener("pointerleave", onEdgeLeave);
      edge.removeEventListener("pointerdown", onEdgeDown);
      edge.removeEventListener("click", onEdgeClick);
    };
    // One visit, one run. `audio`, `direct` and `reduced` do not change in it.
  }, [audio, direct, reduced]);

  return (
    <div ref={root} className={styles.space} data-direct={direct ? "1" : undefined}>
      <canvas ref={canvas} aria-hidden className={styles.canvas} />
      <button ref={paper} type="button" tabIndex={-1} aria-label="Back into the room" className={styles.paper} />
    </div>
  );
}
