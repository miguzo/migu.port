"use client";
import { useEffect, useRef, useState } from "react";
import type { SpaceProps } from "./types";
import { FloorRenderer, FRAME, HUB_RATIO, LAMP_REACH, type Look } from "./floor/renderer";
import { FloorSound } from "./floor/sound";
import styles from "./floor/floor.module.css";

const ART = "/next/image/spaces/floor/";

/** Moving back from the picture, and going back into it. */
const OUT_MS = 2900;
const IN_MS = 1900;
/** The canvas takes over from the page's own picture, which looks the same. */
const TAKEOVER_MS = 180;
/** Without its pictures there is no floor. Give the visitor the hub back. */
const LOAD_LIMIT_MS = 15000;

/** Where the wooden pull hangs, in hub widths from the centre of the picture. */
const PULL = { x: -0.022, y: -0.4 };
/** How far it travels sideways when the lamp is at the end of its swing. */
const PULL_TRAVEL = 0.42;
/** A pull shorter than this, in CSS pixels, is not a pull. */
const CLICK_AT = 16;
const STRETCH = 30;

/** The lamp as a pendulum: about two and a half seconds a swing. */
const OMEGA2 = 6.4;
const DAMPING = 0.3;

/** Untouched for this long, the cord moves by itself, as in a draught. */
const NUDGE_MS = 6500;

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

/** Where the picture ends up once the visitor sits on the floor. */
function seat(vw: number, vh: number) {
  const tall = vw < vh * 0.85;
  const hub = tall ? Math.max(vw * 0.8, vh / 2.62) : Math.max(vh * 0.56, vw / 2.94);
  return { x: vw / 2, y: vh * 0.42, hub };
}

export default function Floor(props: SpaceProps) {
  const { audio, direct, reduced, leaving, onLeave } = props;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const flat = useRef<HTMLDivElement>(null);
  const pull = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLButtonElement>(null);
  /** Set once if there is no WebGL: plain images stand in for the canvas. */
  const [plain, setPlain] = useState<{ hub: string; size: string } | null>(null);

  const leave = useRef(onLeave);
  const pictureNow = useRef(props.picture);
  useEffect(() => { leave.current = onLeave; pictureNow.current = props.picture; });

  /** Filled by the effect below, for the handlers and for `leaving`. */
  const go = useRef<{ back: () => void } | null>(null);
  useEffect(() => {
    if (leaving) go.current?.back();
  }, [leaving]);

  useEffect(() => {
    const el = root.current!;
    const cv = canvas.current!;
    const pullEl = pull.current!;
    const boxEl = box.current!;
    const small = Math.min(window.innerWidth, window.innerHeight) < 700;
    const size = small ? "-small" : "";
    const hubImage = document.querySelector<HTMLImageElement>("[data-picture] img");
    const hubSrc = hubImage?.currentSrc || "/next/image/carsnew.png";

    let gone = false;
    let raf = 0;
    let gl: FloorRenderer | null = null;
    const sound = new FloorSound(audio);

    // ---------- STATE ----------
    let phase: "load" | "out" | "here" | "in" = "load";
    let since = performance.now();
    /** 0 at the picture, 1 on the floor. */
    let far = 0;
    let farFrom = 0;
    let on = false;
    let lamp = 0;
    let angle = 0;
    let speed = 0;
    let stretch = 0;
    let warm = 0;
    let hoverBox = false;
    let lastTouch = performance.now();
    let sign = 0;
    /** Looking around: where the eye is, and where it is going. */
    const eye = { x: 0, y: 0, tx: 0, ty: 0 };
    const mouse = { x: 0, y: 0, seen: false };
    let grab: null | { id: number; x: number; y: number; moved: number; clicked: boolean; from: number } = null;
    let drag: null | { id: number; x: number; y: number; tx: number; ty: number; moved: number } = null;

    const fail = () => { if (!gone) leave.current(); };

    // ---------- PICTURES ----------
    const limit = setTimeout(() => { if (phase === "load") fail(); }, LOAD_LIMIT_MS);
    let lampReady = false;
    try {
      gl = new FloorRenderer(cv);
    } catch {
      setPlain({ hub: hubSrc, size });
    }
    const put = (slot: "hub" | "night" | "door" | "lamp" | "swing", src: string) =>
      picture(src).then((img) => { if (!gone) gl?.put(slot, img); });

    Promise.all([
      put("hub", hubSrc),
      put("night", `${ART}night${size}.webp`),
      put("door", `${ART}door${size}.webp`),
    ]).then(() => {
      if (gone || phase !== "load") return;
      phase = "out";
      since = performance.now();
      if (reduced) far = 1;
      el.dataset.ready = "1";
      sound.back(reduced ? 0.6 : OUT_MS / 1000, reduced);
    }, fail);
    Promise.all([put("lamp", `${ART}lamp${size}.webp`), put("swing", `${ART}swing${size}.webp`)])
      .then(() => { lampReady = true; }, () => { /* the floor stays dark, which is still a floor */ });

    // ---------- GOING BACK IN ----------
    const back = () => {
      if (phase === "in") return;
      if (phase === "load") { fail(); return; }
      phase = "in";
      since = performance.now();
      farFrom = far;
      on = false;
      grab = null;
      sound.home(reduced ? 0.5 : IN_MS / 1000);
      if (reduced) el.style.opacity = "0";
    };
    go.current = { back };

    // ---------- THE CORD ----------
    const toggle = () => {
      if (!lampReady) return;
      on = !on;
      sound.click(on);
    };
    const onPullDown = (e: PointerEvent) => {
      if (phase === "in" || grab || e.button > 0) return;
      grab = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0, clicked: false, from: angle };
      lastTouch = performance.now();
      try { pullEl.setPointerCapture(e.pointerId); } catch { /* already up */ }
    };
    const onPullMove = (e: PointerEvent) => {
      if (!grab || e.pointerId !== grab.id) return;
      const dx = e.clientX - grab.x;
      const dy = e.clientY - grab.y;
      grab.moved = Math.max(grab.moved, Math.hypot(dx, dy));
      lastTouch = performance.now();
      const { hub } = seat(window.innerWidth, window.innerHeight);
      const reach = Math.sin((LAMP_REACH * Math.PI) / 180);
      const s = Math.sin((grab.from * Math.PI) / 180) + (dx / (PULL_TRAVEL * hub)) * reach;
      const want = (Math.asin(clamp(s, -reach, reach)) * 180) / Math.PI;
      speed = clamp((want - angle) * 9, -90, 90);
      // It gives a little, then holds.
      stretch = STRETCH * (1 - Math.exp(-Math.max(0, dy) / STRETCH));
      if (!grab.clicked && dy > CLICK_AT) {
        grab.clicked = true;
        toggle();
      }
    };
    const onPullUp = (e: PointerEvent) => {
      if (!grab || e.pointerId !== grab.id) return;
      // A tap is a short pull.
      if (e.type === "pointerup" && !grab.clicked && grab.moved < 8) {
        stretch = STRETCH * 0.8;
        toggle();
        speed += (Math.random() < 0.5 ? -1 : 1) * 7;
      }
      grab = null;
      lastTouch = performance.now();
    };

    // ---------- LOOKING AROUND ----------
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" || phase === "in" || drag) return;
      if (pullEl.contains(e.target as Node)) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: eye.tx, ty: eye.ty, moved: 0 };
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "mouse") {
        mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
        mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
        mouse.seen = true;
        return;
      }
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
      eye.tx = drag.tx + dx;
      eye.ty = drag.ty + dy;
      lastTouch = performance.now();
    };
    /** A finger that looked around did not touch the box. */
    let looked = false;
    const onUp = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      looked = drag.moved > 10;
      drag = null;
      setTimeout(() => { looked = false; }, 60);
    };
    const onBox = () => { if (!looked && phase !== "load") back(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") back(); };
    const onBoxEnter = (e: PointerEvent) => { if (e.pointerType === "mouse") hoverBox = true; };
    const onBoxLeave = () => { hoverBox = false; };

    pullEl.addEventListener("pointerdown", onPullDown);
    pullEl.addEventListener("pointermove", onPullMove);
    pullEl.addEventListener("pointerup", onPullUp);
    pullEl.addEventListener("pointercancel", onPullUp);
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    boxEl.addEventListener("click", onBox);
    boxEl.addEventListener("pointerenter", onBoxEnter);
    boxEl.addEventListener("pointerleave", onBoxLeave);

    // ---------- EVERY FRAME ----------
    let last = performance.now();
    let skipped = false;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const still = phase === "here" && !grab && !drag && Math.abs(angle) + Math.abs(speed) < 0.6 && lamp === (on ? 1 : 0);
      // Steam and a hanging cord do not need sixty pictures a second.
      if (still && !skipped) { skipped = true; return; }
      skipped = false;
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (phase === "load") return;

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const t = now - since;
      if (phase === "out") {
        far = reduced ? 1 : ease(clamp((t - TAKEOVER_MS) / OUT_MS, 0, 1));
        if (t > (reduced ? 600 : OUT_MS + TAKEOVER_MS)) { phase = "here"; lastTouch = now; }
      } else if (phase === "in") {
        const k = clamp(t / (reduced ? 500 : IN_MS), 0, 1);
        if (!reduced) far = farFrom * (1 - ease(k));
        if (k === 1) { gone = true; cancelAnimationFrame(raf); leave.current(); return; }
      }

      // The pendulum, in steps small enough to stay honest.
      for (let i = 0; i < 4; i++) {
        const h = dt / 4;
        if (!grab) speed += (-OMEGA2 * angle - (reduced ? 6 : DAMPING) * speed) * h;
        else speed *= Math.exp(-12 * h);
        angle += speed * h;
        if (Math.abs(angle) > LAMP_REACH) { angle = Math.sign(angle) * LAMP_REACH; speed *= -0.3; }
      }
      const side = Math.sign(speed);
      if (!grab && side !== sign && Math.abs(angle) > 5) sound.creak(angle / LAMP_REACH);
      sign = side;
      if (!grab) stretch *= Math.exp(-11 * dt);
      if (phase === "here" && !grab && !reduced && now - lastTouch > NUDGE_MS && Math.abs(angle) < 1) {
        speed += 9;
        lastTouch = now;
      }

      const lampTo = on ? 1 : 0;
      lamp += (lampTo - lamp) * (1 - Math.exp(-dt * (on ? 26 : phase === "in" ? 5 : 14)));
      if (Math.abs(lampTo - lamp) < 0.004) lamp = lampTo;
      warm += ((hoverBox && phase === "here" ? 1 : 0) - warm) * (1 - Math.exp(-dt * 7));

      // The eye, never past the edge of what was rendered.
      const s = seat(vw, vh);
      const minX = vw - (FRAME.w / 2) * s.hub - s.x;
      const maxX = (FRAME.w / 2) * s.hub - s.x;
      const minY = vh - (FRAME.h - FRAME.up) * s.hub - s.y;
      const maxY = FRAME.up * s.hub - s.y;
      if (mouse.seen && !drag && !grab) {
        eye.tx = mouse.x > 0 ? mouse.x * minX : -mouse.x * maxX;
        // Only the outer part of the window looks away, the middle stays put.
        const my = Math.sign(mouse.y) * smooth(0.25, 1, Math.abs(mouse.y));
        eye.ty = my > 0 ? my * minY : -my * Math.min(maxY, s.hub * 0.25);
      }
      eye.tx = clamp(eye.tx, Math.min(minX, 0), Math.max(maxX, 0));
      eye.ty = clamp(eye.ty, Math.min(minY, 0), Math.max(maxY, 0));
      const follow = 1 - Math.exp(-dt * (drag ? 22 : reduced ? 30 : 2.6));
      eye.x += (eye.tx - eye.x) * follow;
      eye.y += (eye.ty - eye.y) * follow;

      const r = pictureNow.current();
      const w0 = r.width || s.hub;
      const hub = w0 * Math.pow(s.hub / w0, far);
      const k = Math.abs(s.hub - w0) < 1 ? far : (hub - w0) / (s.hub - w0);
      const x0 = r.left + r.width / 2;
      const y0 = r.top + r.height / 2;
      const look: Look = {
        x: x0 + (s.x + eye.x - x0) * k,
        y: y0 + (s.y + eye.y - y0) * k,
        hub,
        reveal: Math.pow(clamp(far * 1.4, 0, 1), 0.6),
        lamp,
        angle,
        door: sound.doorLight(),
        warm,
        time: reduced ? -1 : now / 1000,
      };

      if (gl) gl.draw(look, vw, vh, Math.min(window.devicePixelRatio || 1, 2));
      else drawPlain(flat.current, look);

      // ---------- THE THINGS TO TOUCH ----------
      const unit = Math.max(0.125 * look.hub, 54);
      const tilt = angle * 0.45;
      const px = look.x + eye.x * 0.12 * k + (PULL.x + PULL_TRAVEL * (Math.sin((angle * Math.PI) / 180) / 0.5)) * look.hub;
      const py = look.y + eye.y * 0.12 * k + PULL.y * look.hub + stretch;
      const drop = (1 - smooth(0.55, 1, far)) * -(py + unit * 2);
      pullEl.style.setProperty("--u", `${unit.toFixed(2)}px`);
      pullEl.style.setProperty("--lit", lamp.toFixed(3));
      pullEl.style.transform = `translate(${px.toFixed(2)}px, ${(py + drop).toFixed(2)}px) rotate(${(-tilt).toFixed(3)}deg)`;
      boxEl.style.transform = `translate(${(look.x - 0.6 * look.hub).toFixed(1)}px, ${(look.y - 0.34 * look.hub).toFixed(1)}px)`;
      boxEl.style.width = `${(1.2 * look.hub).toFixed(1)}px`;
      boxEl.style.height = `${(HUB_RATIO * look.hub).toFixed(1)}px`;
    };
    raf = requestAnimationFrame(frame);

    const onVisible = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      if (!document.hidden && !gone) raf = requestAnimationFrame(frame);
    };
    document.addEventListener("visibilitychange", onVisible);
    const onLost = (e: Event) => { e.preventDefault(); if (!gone) { gone = true; leave.current(); } };
    cv.addEventListener("webglcontextlost", onLost);

    return () => {
      gone = true;
      go.current = null;
      clearTimeout(limit);
      cancelAnimationFrame(raf);
      sound.stop();
      gl?.dispose();
      document.removeEventListener("visibilitychange", onVisible);
      cv.removeEventListener("webglcontextlost", onLost);
      pullEl.removeEventListener("pointerdown", onPullDown);
      pullEl.removeEventListener("pointermove", onPullMove);
      pullEl.removeEventListener("pointerup", onPullUp);
      pullEl.removeEventListener("pointercancel", onPullUp);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey);
      boxEl.removeEventListener("click", onBox);
      boxEl.removeEventListener("pointerenter", onBoxEnter);
      boxEl.removeEventListener("pointerleave", onBoxLeave);
    };
    // One visit, one run. `audio`, `direct` and `reduced` do not change in it.
  }, [audio, direct, reduced]);

  return (
    <div ref={root} className={styles.floor} data-direct={direct ? "1" : undefined}>
      <canvas ref={canvas} aria-hidden className={styles.canvas} style={plain ? { display: "none" } : undefined} />
      {plain && (
        <div ref={flat} aria-hidden className={styles.flat}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img data-l="night" src={`${ART}night${plain.size}.webp`} alt="" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img data-l="hub" src={plain.hub} alt="" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img data-l="door" src={`${ART}door${plain.size}.webp`} alt="" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img data-l="lamp" src={`${ART}lamp${plain.size}.webp`} alt="" />
        </div>
      )}
      <button ref={box} type="button" tabIndex={-1} aria-label="Back into the room" className={styles.box} />
      <div ref={pull} role="button" aria-label="Light" data-pull className={styles.pull}>
        <i className={styles.cord} />
        <i className={styles.cordLit} />
        <i className={styles.knob} />
        <i className={styles.knobLit} />
      </div>
    </div>
  );
}

/** The same picture out of stacked images, for a browser without WebGL. */
function drawPlain(el: HTMLDivElement | null, look: Look) {
  if (!el) return;
  const w = FRAME.w * look.hub;
  el.style.width = `${w}px`;
  el.style.height = `${FRAME.h * look.hub}px`;
  el.style.transform = `translate(${look.x - w / 2}px, ${look.y - FRAME.up * look.hub}px)`;
  el.style.setProperty("--reveal", String(look.reveal));
  el.style.setProperty("--lamp", String(look.lamp));
}
