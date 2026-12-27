"use client";
import { useEffect, useRef } from "react";
import type { SpaceProps } from "./types";
import { Water } from "./glass/drops";
import { FlatGlass } from "./glass/flat";
import { breathing } from "./glass/her";
import { GlassRenderer } from "./glass/renderer";
import { GlassSound } from "./glass/sound";
import { FACE_SRC, pictures } from "./glass/standins";
import { approach, arrange, type Look, type Move, type Stroke, type Surface } from "./glass/surface";
import { shape } from "./glass/trace";
import { leaveOnGlass } from "@/components/hub/traces";
import styles from "./glass/glass.module.css";

/** carsnew.png, whatever size the browser was given. */
const PICTURE_W = 2127;

/** Coming close, and going back. */
const NEAR_MS = 2700;
const BACK_MS = 1900;
const FADE_MS = 500;
/** The canvas takes over from the page's own picture, which looks the same. */
const TAKEOVER_MS = 180;
const LOAD_LIMIT_MS = 15000;

/** A breath: how long there is air. */
const BREATH_S = 2.5;
/** She is seen first. Then the visitor's own breath takes the whole glass. */
const SEEN_MS = 350;
const ARRIVE_S = 2.5;
/** Hers dries by itself. */
const STAYS_S = 5;
const DRIES_S = 11;
/** How much of her mouth must be free before her breath can reach the glass. */
const FREE = 0.6;
/** A slow finger is thin, a fast one is a flat hand: pixels a second, and how wide. */
const FAST = { mouse: [520, 1300], touch: [360, 950] };
const PALM = 3.8;
/** Shorter than this and without moving, a press is a tap. */
const TAP_S = 0.35;
/** A finger that has gone this far is writing. */
const SLOP = { mouse: 5, touch: 9 };

/** If the picture is slow: first the fog gets coarser, then everything. */
const QUALITY = [
  { dpr: 2, texels: 720000 },
  { dpr: 2, texels: 330000 },
  { dpr: 1.4, texels: 330000 },
  { dpr: 1, texels: 240000 },
];
const SLOW_MS = 21;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Slow to leave, slower to arrive: a face against a window. */
const ease = (t: number) => t * t * t * (t * (6 * t - 15) + 10);

const picture = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });

type Press = {
  id: number; since: number; slop: number; fast: number[];
  /** Where it began, and where it is, on the glass. */
  x0: number; y0: number; x: number; y: number; at: number;
  writes: boolean; heard: boolean; speed: number;
  /** Half its width on the glass. */
  r: number;
  stroke: Stroke;
};

export default function Glass(props: SpaceProps) {
  const { audio, direct, reduced, leaving, onLeave } = props;
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const leather = useRef<HTMLButtonElement>(null);
  const pane = useRef<HTMLDivElement>(null);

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
    const leatherEl = leather.current!;
    const paneEl = pane.current!;
    const hubImage = document.querySelector<HTMLImageElement>("[data-picture] img");
    const hubSrc = hubImage?.currentSrc || "/next/image/carsnew.png";

    let gone = false;
    let raf = 0;
    let surface: Surface | null = null;
    let fitted = false;
    let layout = arrange(window.innerWidth, window.innerHeight);
    const sound = new GlassSound(audio);
    const across = (x: number) => clamp((x / layout.pane.w) * 1.4 - 0.7, -0.7, 0.7);
    const water = new Water(reduced, (x) => sound.drop(across(x)));
    /** Her last breath that was heard. */
    let heardHer = 0;

    // ---------- STATE ----------
    let phase: "load" | "near" | "here" | "back" = "load";
    let since = performance.now();
    /** 0 at the picture, 1 against the glass. */
    let far = 0;
    let farFrom = 1;
    let press: Press | null = null;
    /** When the visitor's first breath began, and when hers did, on this clock. */
    let arrived = -1;
    let hers = { state: "waits" as "waits" | "free" | "there", since: 0, length: 1 };
    let warm = 0;
    let onLeather = false;
    const mouse = { x: 0, y: 0, seen: false, over: false };
    const mine = { x: 0, y: 0, on: 0 };
    const eye = { x: 0, y: 0 };
    let quality = 0;
    /** Time on this side of the glass, in seconds. It stops while nobody looks. */
    let clock = 0;
    let last = performance.now();
    const time = () => clock + Math.min(0.05, (performance.now() - last) / 1000);

    const finish = () => {
      if (gone) return;
      gone = true;
      cancelAnimationFrame(raf);
      leave.current();
    };

    // ---------- PICTURES ----------
    const limit = setTimeout(() => { if (phase === "load") finish(); }, LOAD_LIMIT_MS);

    const fit = () => {
      const old = layout.pane;
      const known = !!surface && fitted;
      layout = arrange(window.innerWidth, window.innerHeight);
      const { x, y, w, h } = layout.pane;
      const q = QUALITY[quality];
      // The window changed, or the phone was turned. What is on the glass keeps
      // its place around the middle and is never stretched.
      let move: Move | undefined;
      if (known && (old.w !== w || old.h !== h)) {
        const s = clamp(Math.min(w / old.w, h / old.h), 0.5, 2);
        move = { x: (w - old.w * s) / 2, y: (h - old.h * s) / 2, s, fog: arrived < 0 ? 0 : 0.95 };
      }
      surface?.resize(layout, Math.min(window.devicePixelRatio || 1, q.dpr), q.texels, move);
      if (move || !known) water.resize(w, h, move ?? { x: 0, y: 0, s: 1, fog: 0 }, layout.worn);
      if (move && press) { press.x = press.x * move.s + move.x; press.y = press.y * move.s + move.y; }
      fitted = !!surface;
      paneEl.style.transform = `translate(${x}px, ${y}px)`;
      paneEl.style.width = `${w}px`;
      paneEl.style.height = `${h}px`;
      paneEl.style.borderRadius = `${layout.radius}px`;
    };

    const onLost = (e: Event) => { e.preventDefault(); finish(); };
    const sheet = () => {
      const canvas = document.createElement("canvas");
      canvas.addEventListener("webglcontextlost", onLost);
      stage.current!.replaceChildren(canvas);
      return canvas;
    };

    const open = async () => {
      const [hub, face] = await Promise.all([picture(hubSrc), picture(FACE_SRC)]);
      const art = await pictures(face);
      if (gone || phase !== "load") return;
      try {
        const gl = new GlassRenderer(sheet());
        surface = gl;
        gl.put(art, hub);
        fit();
      } catch {
        // No WebGL 2, or not enough of it: the same glass, drawn more simply.
        surface?.dispose();
        fitted = false;
        surface = new FlatGlass(sheet(), art, hub);
        fit();
      }
      far = direct || reduced ? 1 : 0;
      phase = "near";
      since = performance.now();
      sound.arrive(reduced || direct ? 0.8 : NEAR_MS / 1000);
      raf = requestAnimationFrame(frame);
    };

    // ---------- GOING BACK ----------
    const back = () => {
      if (phase === "back" || gone) return;
      if (phase === "load") { finish(); return; }
      lift(false);
      // Who only looked in leaves what an earlier visit has wiped.
      const left = shape(water, layout.pane);
      if (left) leaveOnGlass(left);
      phase = "back";
      since = performance.now();
      farFrom = far;
      onLeather = false;
      sound.home(reduced ? FADE_MS / 1000 : BACK_MS / 1000);
      if (reduced) {
        el.style.transitionDuration = `${FADE_MS}ms`;
        el.style.opacity = "0";
      }
    };
    go.current = { back };

    // ---------- A FINGER ON THE GLASS ----------
    const wipe = (p: Press, x: number, y: number) => {
      const d = Math.hypot(x - p.x, y - p.y);
      if (d < 0.5) return;
      // The hand opens and closes over some way, or the line would have steps.
      const want = layout.finger * (1 + (PALM - 1) * smooth(p.fast[0], p.fast[1], p.speed));
      const r = p.r + (want - p.r) * (1 - Math.exp(-d / 34));
      surface!.wipe(p.x, p.y, p.r, x, y, r, p.stroke);
      p.stroke.ran += d;
      p.r = r;
      water.wipe(p.x, p.y, x, y, r);
      p.x = x;
      p.y = y;
    };

    const onDown = (e: PointerEvent) => {
      if (phase !== "here" || press || e.button > 0) return;
      const now = time();
      const x = e.clientX - layout.pane.x;
      const y = e.clientY - layout.pane.y;
      press = {
        id: e.pointerId, since: now, slop: e.pointerType === "mouse" ? SLOP.mouse : SLOP.touch,
        fast: e.pointerType === "mouse" ? FAST.mouse : FAST.touch,
        x0: x, y0: y, x, y, at: now, writes: false, heard: false, speed: 0, r: layout.finger,
        stroke: { seed: Math.random(), ran: 0 },
      };
      try { paneEl.setPointerCapture(e.pointerId); } catch { /* already up */ }
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "mouse") {
        mouse.x = e.clientX;
        mouse.y = e.clientY;
        mouse.seen = true;
      }
      const p = press;
      if (!p || e.pointerId !== p.id) return;
      const now = time();
      const { w, h } = layout.pane;
      const steps = e.getCoalescedEvents?.() ?? [];
      if (p.writes || Math.hypot(e.clientX - layout.pane.x - p.x0, e.clientY - layout.pane.y - p.y0) >= p.slop) {
        // Measured once for all the steps that arrive together, from where it last was.
        const dt = Math.max(0.004, now - p.at);
        const v = Math.hypot(e.clientX - layout.pane.x - p.x, e.clientY - layout.pane.y - p.y) / dt;
        p.speed += (v - p.speed) * (1 - Math.exp(-dt / 0.06));
      }
      for (const s of steps.length ? steps : [e]) {
        // The leather stops a finger, it does not swallow the line.
        const x = clamp(s.clientX - layout.pane.x, 2, w - 2);
        const y = clamp(s.clientY - layout.pane.y, 2, h - 2);
        if (!p.writes) {
          if (Math.hypot(x - p.x0, y - p.y0) < p.slop) continue;
          p.writes = true;
          sound.hush();
          water.begin();
        }
        wipe(p, x, y);
      }
      if (p.writes) p.at = now;
    };

    /** The finger leaves. `real`: it was the visitor who lifted it. */
    const lift = (real: boolean) => {
      const p = press;
      if (!p) return;
      press = null;
      const now = time();
      sound.finger(0);
      if (p.writes) {
        water.lift(p.x, p.y, layout.finger);
        if (real) sound.lift(across(p.x));
      } else if (real) {
        // What a finger leaves when it only rested there.
        const r = layout.finger * 1.15;
        surface!.wipe(p.x, p.y, r, p.x, p.y, r, p.stroke);
        water.tap(p.x, p.y, r);
        if (p.heard && now - p.since < BREATH_S * 0.6) sound.hush();
      } else sound.hush();
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") onLeather = false;
      if (press && e.pointerId === press.id) lift(e.type === "pointerup");
    };

    /** A finger does not hover, and what it touched does not stay lit. */
    const onOver = (e: PointerEvent) => { mouse.over = e.pointerType === "mouse"; };
    const onOut = () => { mouse.over = false; };
    const onLeatherIn = (e: PointerEvent) => { onLeather = e.type === "pointerdown" || e.pointerType === "mouse"; };
    const onLeatherOut = () => { onLeather = false; };
    const onLeatherClick = () => { if (!press && phase !== "load") back(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") back(); };
    /** No menu under a finger that rests, no selection. */
    const onMenu = (e: Event) => e.preventDefault();

    paneEl.addEventListener("pointerdown", onDown);
    paneEl.addEventListener("pointerenter", onOver);
    paneEl.addEventListener("pointerleave", onOut);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    leatherEl.addEventListener("click", onLeatherClick);
    leatherEl.addEventListener("pointerenter", onLeatherIn);
    leatherEl.addEventListener("pointerdown", onLeatherIn);
    leatherEl.addEventListener("pointerleave", onLeatherOut);
    leatherEl.addEventListener("pointercancel", onLeatherOut);
    el.addEventListener("contextmenu", onMenu);
    window.addEventListener("keydown", onKey);

    // ---------- THE BREATH OF THE VISITOR ----------
    const reach = () => clamp(Math.min(layout.pane.w, layout.pane.h) * 0.47, 112, 290);
    const breathe = (now: number, dt: number) => {
      const p = press;
      const give = (x: number, y: number, r: number, rate: number, gentle: boolean) => {
        const b = { x, y, rx: r, ry: r * 0.86, rate };
        surface!.blow({ gentle, ...b });
        water.blow(b, dt);
      };
      if (p && !p.writes) {
        // It grows out from the finger, and closes what was open there.
        const t = now - p.since - TAP_S;
        if (t > 0 && !p.heard) { p.heard = true; sound.breathe(); }
        if (t > 0 && t < BREATH_S) {
          const grow = 1 - Math.exp(-t * 1.5);
          give(p.x, p.y, 52 + (reach() - 52) * grow, 1.25 * (1 - smooth(BREATH_S * 0.7, BREATH_S, t)), false);
        }
      } else if (arrived >= 0 && now - arrived < ARRIVE_S) {
        const { w, h } = layout.pane;
        const k = (now - arrived) / ARRIVE_S;
        give(w * 0.5, h * 0.56, Math.hypot(w, h) * (0.26 + 1.6 * k * k), 0.3 + 0.9 * k, true);
      }
    };

    /** Once, after her mouth is free, a breath of hers reaches the glass. She does not know. */
    const settle = (now: number): Look["settled"] => {
      const { mouth, face, pane: { w, h } } = layout;
      if (hers.state === "waits" && arrived >= 0 && now - arrived > ARRIVE_S
        && water.wiped(mouth.x, mouth.y, 36 * face.scale, 20 * face.scale) > FREE) hers = { ...hers, state: "free" };
      if (hers.state !== "there") return null;
      const t = now - hers.since;
      if (t > hers.length + STAYS_S + DRIES_S) return null;
      return {
        x: clamp(mouth.x, 0, w), y: clamp(mouth.y, 0, h) + 6 * face.scale, r: 118 * face.scale,
        wide: 1 - (1 - clamp(t / (hers.length * 1.3), 0, 1)) ** 2,
        on: 1 - clamp((t - hers.length - STAYS_S) / DRIES_S, 0, 1),
      };
    };

    // ---------- A PICTURE THAT IS TOO SLOW ----------
    const watch = { sum: 0, n: 0, before: 0, settled: false };
    const pace = (ms: number) => {
      if (watch.settled || ms > 200) return;
      watch.sum += ms;
      if (++watch.n < 50) return;
      const mean = watch.sum / watch.n;
      watch.sum = watch.n = 0;
      if (watch.before && mean > watch.before * 0.92) {
        // Something else is slow. Then at least let it be sharp.
        quality = Math.max(0, quality - 1);
        watch.settled = true;
        fit();
      } else if (mean > SLOW_MS && quality < QUALITY.length - 1) {
        quality++;
        watch.before = mean;
        fit();
      } else watch.before = 0;
    };

    // ---------- EVERY FRAME ----------
    let first = true;
    const frame = (stamp: number) => {
      raf = requestAnimationFrame(frame);
      const passed = stamp - last;
      const dt = clamp(passed / 1000, 0, 0.05);
      last = stamp;
      clock += dt;
      const now = clock;
      const t = performance.now() - since;

      if (phase === "near") {
        if (!direct && !reduced) far = ease(clamp((t - TAKEOVER_MS) / NEAR_MS, 0, 1));
        if (t > (direct || reduced ? 700 : NEAR_MS * 0.86 + TAKEOVER_MS)) phase = "here";
      } else if (phase === "here" && far < 1) far = ease(clamp((t - TAKEOVER_MS) / NEAR_MS, 0, 1));
      else if (phase === "back") {
        const k = clamp(t / (reduced ? FADE_MS : BACK_MS), 0, 1);
        if (!reduced) far = farFrom * (1 - ease(k));
        if (k === 1) { finish(); return; }
      }

      if (arrived < 0 && phase !== "back" && t > (direct || reduced ? 900 : TAKEOVER_MS + NEAR_MS * 0.8) + SEEN_MS) {
        arrived = now;
        sound.breathe();
      }
      breathe(now, dt);
      water.step(dt, surface!, now);
      if (press) {
        // A finger that waits makes no sound.
        if (now - press.at > 0.05) press.speed *= Math.exp(-dt * 16);
        sound.finger(press.writes ? press.speed : 0);
      }
      surface!.step(dt);
      if (phase === "here") pace(passed);

      // ---------- SHE BREATHES ----------
      const puffs = breathing(Date.now() / 1000);
      const newest = puffs[puffs.length - 1];
      if (newest && newest.n !== heardHer && phase !== "back") {
        heardHer = newest.n;
        if (newest.age < 0.25) sound.exhale(newest);
        if (hers.state === "free" && newest.age < 0.25) hers = { state: "there", since: now, length: newest.length };
      }

      // ---------- WHERE THE EYES ARE ----------
      const k = 1 - Math.exp(-dt * 2.4);
      if (!reduced) {
        const mx = mouse.seen ? (mouse.x / layout.w) * 2 - 1 : 0.5 * Math.sin(now * 0.23);
        const my = mouse.seen ? (mouse.y / layout.h) * 2 - 1 : 0.5 * Math.sin(now * 0.17 + 1);
        eye.x += (-mx * 5 - eye.x) * k;
        eye.y += (-my * 4 - eye.y) * k;
      }
      const near = press ? 1 : mouse.over && phase === "here" ? 0.75 : 0;
      mine.on += (near - mine.on) * (1 - Math.exp(-dt * 10));
      if (press) { mine.x = press.x; mine.y = press.y; }
      else if (mouse.seen && mouse.over) { mine.x = mouse.x - layout.pane.x; mine.y = mouse.y - layout.pane.y; }
      warm += ((onLeather && phase === "here" ? 1 : 0) - warm) * (1 - Math.exp(-dt * 7));

      const seen = approach(layout, pictureNow.current(), PICTURE_W, far);
      seen.face.x += eye.x * far;
      seen.face.y += eye.y * far;
      const look: Look = { ...seen, far, puffs, settled: settle(now), mine, drops: water.drops, warm };
      surface!.draw(look);
      if (first) { first = false; el.dataset.ready = "1"; }
    };

    const onVisible = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      if (document.hidden) {
        lift(false);
      } else if (!gone && phase !== "load") raf = requestAnimationFrame(frame);
    };
    const onSize = () => { if (surface) fit(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("resize", onSize);

    open().catch(finish);

    return () => {
      gone = true;
      go.current = null;
      clearTimeout(limit);
      cancelAnimationFrame(raf);
      sound.stop();
      surface?.dispose();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("resize", onSize);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      paneEl.removeEventListener("pointerdown", onDown);
      paneEl.removeEventListener("pointerenter", onOver);
      paneEl.removeEventListener("pointerleave", onOut);
      leatherEl.removeEventListener("click", onLeatherClick);
      leatherEl.removeEventListener("pointerenter", onLeatherIn);
      leatherEl.removeEventListener("pointerdown", onLeatherIn);
      leatherEl.removeEventListener("pointerleave", onLeatherOut);
      leatherEl.removeEventListener("pointercancel", onLeatherOut);
      el.removeEventListener("contextmenu", onMenu);
    };
    // One visit, one run. `audio`, `direct` and `reduced` do not change in it.
  }, [audio, direct, reduced]);

  return (
    <div ref={root} className={styles.glass} data-direct={direct ? "1" : undefined}>
      <div ref={stage} aria-hidden className={styles.stage} />
      <button ref={leather} type="button" tabIndex={-1} aria-label="Back into the room" className={styles.leather} />
      <div ref={pane} aria-hidden data-pane className={styles.pane} />
    </div>
  );
}
