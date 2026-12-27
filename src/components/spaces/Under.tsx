"use client";
import { useEffect, useRef, useState } from "react";
import type { SpaceProps } from "./types";
import { drawFlat } from "./under/flat";
import { Body, CROSS, clamp, mix, smooth } from "./under/motion";
import { UnderRenderer } from "./under/renderer";
import { SURFACE_LEAD_S, UnderSound, untilSurface } from "./under/sound";
import { look } from "./under/view";
import styles from "./under/under.module.css";

/** Asked to go by the browser: up from any depth in this long. */
const HURRY_MS = 1200;
/** Of which this much is for going through the surface. */
const HURRY_CROSS = 0.38;
const LOAD_LIMIT_MS = 15000;
/** Reduced motion: how long one still picture takes to become the next. */
const DISSOLVE_MS = 1150;
/** The depth that stands for "half way" there. */
const HALF = 0.4;

/** Lying in the black, a second finger too soon would send one down again. */
const DEAF_MS = 1600;
/** The far hole, seen once in a while by somebody who stays. */
const FIRST_GLINT_S = 62;
const NEXT_GLINT_S = [34, 58] as const;
const GLINT_S = 6;
/** Past this depth there is nothing left to see. */
const LAST_LIGHT = 0.86;

/** If the picture is slow, it gets coarser. Under water nobody minds. */
const DPR = [2, 1.4, 1];
const SLOW_MS = 23;

const picture = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });

export default function Under(props: SpaceProps) {
  const { audio, direct, reduced, held, leaving, onLeave } = props;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const flat = useRef<HTMLDivElement>(null);
  const black = useRef<HTMLDivElement>(null);
  const water = useRef<HTMLButtonElement>(null);
  /** Set once if there is no WebGL: the picture itself stands in. */
  const [plain, setPlain] = useState<string | null>(null);

  const leave = useRef(onLeave);
  const pictureNow = useRef(props.picture);
  const heldNow = useRef(held);
  /** Filled by the effect below, for `held` and `leaving`. */
  const go = useRef<{ release: () => void; hurry: () => void } | null>(null);
  useEffect(() => {
    leave.current = onLeave;
    pictureNow.current = props.picture;
    heldNow.current = held;
  });
  useEffect(() => {
    if (!held) go.current?.release();
  }, [held]);
  useEffect(() => {
    if (leaving) go.current?.hurry();
  }, [leaving]);

  useEffect(() => {
    const el = root.current!;
    const cv = canvas.current!;
    const waterEl = water.current!;
    const hubImage = document.querySelector<HTMLImageElement>("[data-picture] img");
    const hubSrc = hubImage?.currentSrc || "/next/image/carsnew.png";

    let gone = false;
    let raf = 0;
    let gl: UnderRenderer | null = null;
    const sound = new UnderSound(audio);
    const body = new Body();

    // ---------- STATE ----------
    let ready = false;
    let last = performance.now();
    let clock = 0;
    /** The pointer or key that is holding us down. */
    let hand: number | "key" | "hub" | null = null;
    let deafUntil = 0;
    let hurry: null | { at: number; from: number } = null;
    let stir = 0;
    let wet = 0;
    /** The light coming back as soon as somebody moves in the black. */
    let lift = 0;
    let arriving = direct ? 0 : 1;
    let settled = false;
    let surfaced = false;
    let plunged = direct;
    let rested = 0;
    let inBlack = 0;
    let nextGlint = FIRST_GLINT_S;
    let drawnBlack = false;
    let stage = -1;
    let stageAt = 0;
    const eye = { x: 0, y: 0, tx: 0, ty: 0 };
    let quality = 0;
    let slow = 0;

    const finish = () => {
      if (gone) return;
      gone = true;
      cancelAnimationFrame(raf);
      leave.current();
    };

    // ---------- THE HOLD ----------
    const press = (by: NonNullable<typeof hand>) => {
      if (hurry || hand !== null) return;
      const now = performance.now();
      if (body.mode === "rest") {
        body.up();
        sound.leave();
        deafUntil = now + DEAF_MS;
      } else if (now > deafUntil) {
        hand = by;
        body.press();
      }
    };
    const release = (by: typeof hand) => {
      if (hand === null || hand !== by) return;
      hand = null;
      body.release();
    };
    const rise = () => {
      if (body.mode === "rest") sound.leave();
      hand = null;
      body.up();
    };
    go.current = {
      release: () => release("hub"),
      hurry: () => {
        if (!ready) { finish(); return; }
        hand = null;
        body.up();
        hurry ??= { at: performance.now(), from: body.d };
      },
    };

    if (direct) body.float();
    else if (heldNow.current) { hand = "hub"; body.press(); }
    else body.dip();

    // ---------- THE PICTURE ----------
    const limit = setTimeout(() => { if (!ready) finish(); }, LOAD_LIMIT_MS);
    try {
      gl = new UnderRenderer(cv);
    } catch {
      setPlain(hubSrc);
    }
    picture(hubSrc).then((img) => {
      if (gone) return;
      gl?.put(img);
      ready = true;
      last = performance.now();
      el.dataset.ready = "1";
    }, finish);

    // ---------- EVERY FRAME ----------
    const step = (dt: number, now: number) => {
      const before = body.d;
      if (hurry) {
        const t = (now - hurry.at) / HURRY_MS;
        const c = Math.min(hurry.from, CROSS);
        const up = clamp(t / (1 - HURRY_CROSS));
        body.d = up < 1
          ? c + (hurry.from - c) * (1 - up) ** 1.5
          : c * (1 - smooth(0, 1, (t - 1 + HURRY_CROSS) / HURRY_CROSS));
        body.v = Math.min(-0.001, (body.d - before) / Math.max(dt, 0.001));
      } else {
        body.step(dt);
      }
      const { d, v, mode } = body;

      if (d > CROSS * 0.45 && v > 0 && !plunged) { plunged = true; sound.plunge(); }
      if (d < CROSS * 0.3 && v <= 0) plunged = false;
      if (v > 0) surfaced = false;
      else if (!surfaced && mode === "rise" && untilSurface(d, v) < SURFACE_LEAD_S) { surfaced = true; sound.surface(); }
      if (body.down && d > 0.985 && !settled) { settled = true; sound.settle(); }
      if (d < 0.9) settled = false;

      const follow = (from: number, to: number, tau: number) => from + (to - from) * (1 - Math.exp(-dt / tau));
      stir = follow(stir, smooth(0.01, 0.06, d) * (1 - 0.94 * smooth(0.1, 0.5, d)) * (mode === "float" ? 0.3 : 1), 0.45);
      wet = v < 0 ? smooth(0, 0.05, d) : follow(wet, 0, 0.1);
      lift = follow(lift, mode === "rise" ? 1 : 0, mode === "rise" ? 0.07 : 0.8);
      arriving = Math.min(1, arriving + dt / 1.6);
      rested = follow(rested, body.down && d > 0.985 ? 1 : 0, body.down ? 3 : 0.4);
      inBlack = body.down && d > 0.985 ? inBlack + dt : 0;
      if (inBlack === 0) nextGlint = FIRST_GLINT_S;
      else if (inBlack > nextGlint + GLINT_S) nextGlint = inBlack + mix(NEXT_GLINT_S[0], NEXT_GLINT_S[1], Math.random());
      eye.x = follow(eye.x, eye.tx, 1.4);
      eye.y = follow(eye.y, eye.ty, 1.4);
      sound.follow(d, body.breath, mode, rested, now);
    };

    const light = () => {
      const { d } = body;
      const glint = Math.sin(Math.PI * clamp((inBlack - nextGlint) / GLINT_S)) ** 2;
      const dark = Math.min(d, mix(d, LAST_LIGHT, glint > 0 ? 1 : lift));
      const open = (1 - smooth(0.92, 0.985, dark)) * (glint > 0 ? glint * 0.4 : 1) * smooth(0, 1, arriving);
      return { dark, open };
    };

    const paint = (d: number, time: number, dark: number, open: number) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const sway = reduced ? 0 : 1;
      const view = look(
        d, pictureNow.current(), vw, vh,
        sway * (eye.x + 14 * Math.sin(time * 0.43) + 6 * Math.sin(time * 1.02)),
        sway * (eye.y + 10 * Math.cos(time * 0.37) - 9 * body.breath),
      );
      if (gl) {
        gl.draw(view, { time, stir: reduced ? 0.15 : stir, dark, open, wet: reduced ? 0 : wet },
          vw, vh, Math.min(window.devicePixelRatio || 1, DPR[quality]));
      } else if (flat.current) {
        drawFlat(flat.current, view, dark, open, vh);
      }
    };

    /** Three still pictures: the room, half way, black. */
    const stills = (now: number) => {
      const { d, mode } = body;
      const up = mode === "rise";
      const to = d < (up ? 0.17 : 0.05) || hurry ? 0 : d < (up ? 0.93 : 0.7) ? 1 : 2;
      if (stage === -1 || to !== stage) { stage = to; stageAt = now; }
      const still = gl ? cv : flat.current;
      if (still) still.style.opacity = stage === 0 ? "0" : "1";
      black.current!.style.opacity = stage === 2 ? "1" : "0";
      paint(HALF, 40, HALF, 1);
      if (stage === 0 && up && now - stageAt > DISSOLVE_MS) finish();
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const ms = now - last;
      last = now;
      if (!ready) return;
      // A slow phone sinks as fast as a quick one, in fewer pictures.
      const dt = Math.min(ms / 1000, 0.3);
      clock += dt;
      const parts = Math.ceil(dt / 0.034);
      for (let i = 0; i < parts; i++) step(dt / parts, now);
      if (reduced) { stills(now); return; }

      const { dark, open } = light();
      // Black is black. It does not need to be painted sixty times a second.
      if (open > 0 || !drawnBlack) paint(body.d, clock, dark, open);
      drawnBlack = open === 0;

      slow = ms > SLOW_MS && ms < 200 ? slow + 1 : Math.max(0, slow - 0.5);
      if (slow > 24 && quality < DPR.length - 1) { quality++; slow = 0; }
      if (body.d === 0 && body.mode === "rise") finish();
    };
    raf = requestAnimationFrame(frame);

    // ---------- HANDS ----------
    let touch = false;
    const onDown = (e: PointerEvent) => {
      touch = e.pointerType === "touch";
      if (e.button > 0) return;
      press(e.pointerId);
    };
    const onUp = (e: PointerEvent) => {
      release(e.pointerId);
      sound.nudge();
    };
    const onMove = (e: PointerEvent) => {
      const k = e.pointerType === "mouse" ? 1 : 0.6;
      eye.tx = k * (e.clientX / window.innerWidth - 0.5) * 70;
      eye.ty = k * (e.clientY / window.innerHeight - 0.5) * 46;
    };
    // From a screen reader: nothing is held, so it is one touch down, one up.
    const onClick = (e: MouseEvent) => {
      if (e.detail !== 0 || hurry) return;
      if (body.mode === "rest" || body.mode === "sink") rise();
      else body.press();
    };
    const onMenu = (e: Event) => { if (touch) e.preventDefault(); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") rise();
      else if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        if (!e.repeat) press("key");
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== " " && e.key !== "Enter") return;
      e.preventDefault();
      release("key");
      sound.nudge();
    };
    // The end of a hold is never told to a window that is not looked at.
    const letGo = () => { if (hand !== null) release(hand); };

    waterEl.addEventListener("pointerdown", onDown);
    waterEl.addEventListener("click", onClick);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("contextmenu", onMenu);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", letGo);

    // ---------- THE WINDOW ----------
    /** A phone that falls asleep in the black would cut the music. */
    let awake: WakeLockSentinel | null = null;
    const stayAwake = () => {
      navigator.wakeLock?.request("screen").then((lock) => {
        if (gone) lock.release().catch(() => {});
        else awake = lock;
      }, () => {});
    };
    stayAwake();
    const onVisible = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      if (document.hidden) { letGo(); return; }
      if (gone) return;
      drawnBlack = false;
      stayAwake();
      raf = requestAnimationFrame(frame);
    };
    const onResize = () => { drawnBlack = false; };
    const onLost = (e: Event) => { e.preventDefault(); finish(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("resize", onResize);
    cv.addEventListener("webglcontextlost", onLost);

    return () => {
      gone = true;
      go.current = null;
      clearTimeout(limit);
      cancelAnimationFrame(raf);
      sound.stop();
      gl?.dispose();
      awake?.release().catch(() => {});
      delete el.dataset.ready;
      waterEl.removeEventListener("pointerdown", onDown);
      waterEl.removeEventListener("click", onClick);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("contextmenu", onMenu);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", letGo);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("resize", onResize);
      cv.removeEventListener("webglcontextlost", onLost);
    };
    // One visit, one run. `audio`, `direct` and `reduced` do not change in it.
  }, [audio, direct, reduced]);

  const still = reduced ? styles.still : "";
  return (
    <div ref={root} className={styles.under} data-direct={direct ? "1" : undefined}>
      <canvas
        ref={canvas}
        aria-hidden
        className={`${styles.canvas} ${still}`}
        style={{ display: plain ? "none" : undefined, opacity: reduced ? 0 : undefined }}
      />
      {plain && (
        <div ref={flat} aria-hidden className={`${styles.flat} ${still}`} style={{ opacity: reduced ? 0 : undefined }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={plain} alt="" />
          <div data-below className={styles.below}>
            <div data-hole className={styles.hole}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={plain} alt="" />
            </div>
          </div>
        </div>
      )}
      {reduced && <div ref={black} aria-hidden className={styles.black} />}
      <button ref={water} type="button" tabIndex={-1} aria-label="Water" className={styles.water} />
    </div>
  );
}
