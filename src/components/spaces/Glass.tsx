"use client";
import { useEffect, useRef } from "react";
import type { SpaceProps } from "./types";
import { Water } from "./glass/drops";
import { FlatGlass } from "./glass/flat";
import { Her } from "./glass/her";
import { Memory } from "./glass/memory";
import { GlassRenderer } from "./glass/renderer";
import { GlassSound } from "./glass/sound";
import { pictures } from "./glass/standins";
import { approach, arrange, type Look, type Surface } from "./glass/surface";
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

/** A breath: how long there is air, and how long before it is heard. */
const BREATH_S = 2.5;
const HEARD_S = 0.13;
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
  id: number; since: number; slop: number;
  /** Where it began, and where it is, on the glass. */
  x0: number; y0: number; x: number; y: number; at: number;
  writes: boolean; heard: boolean; speed: number;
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
    const memory = new Memory();
    const across = (x: number) => clamp((x / layout.pane.w) * 1.4 - 0.7, -0.7, 0.7);
    const water = new Water(reduced, (x) => sound.drop(across(x)));
    let her: Her | null = null;

    // ---------- STATE ----------
    let phase: "load" | "near" | "here" | "back" = "load";
    let since = performance.now();
    /** 0 at the picture, 1 against the glass. */
    let far = 0;
    let farFrom = 1;
    let press: Press | null = null;
    /** What is left of a breath after the finger went, or of arriving. */
    let puff: null | { x: number; y: number; r: number; until: number; rate: number } = null;
    let arrived = false;
    let warm = 0;
    let onLeather = false;
    const mouse = { x: 0, y: 0, seen: false, over: false };
    const mine = { x: 0, y: 0, on: 0 };
    const eye = { x: 0, y: 0 };
    const lean = { x: 0, y: 0, tx: 0, ty: 0 };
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
      const move = known && (old.w !== w || old.h !== h) ? memory.carry(old, layout.pane) : undefined;
      surface?.resize(layout, Math.min(window.devicePixelRatio || 1, q.dpr), q.texels, move);
      if (move || !known) water.resize(w, h, move ?? { x: 0, y: 0, s: 1 });
      if (move) {
        if (press) { press.x = press.x * move.s + move.x; press.y = press.y * move.s + move.y; }
        her?.startOver(clock);
      }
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
      const hub = await picture(hubSrc);
      const art = await pictures(hub);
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
      her?.hush(clock);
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
    const wipe = (p: Press, x: number, y: number, now: number) => {
      const d = Math.hypot(x - p.x, y - p.y);
      if (d < 0.5) return;
      const dt = Math.max(0.004, now - p.at);
      p.speed += (d / dt - p.speed) * 0.35;
      const r = layout.finger * clamp(1.08 - p.speed / 9000, 0.86, 1.08);
      surface!.mark("mine", p.x, p.y, r, x, y, r);
      water.wipe(p.x, p.y, x, y, r);
      memory.move(x, y, now);
      p.x = x;
      p.y = y;
      p.at = now;
    };

    const onDown = (e: PointerEvent) => {
      if (phase !== "here" || press || e.button > 0) return;
      const now = time();
      const x = e.clientX - layout.pane.x;
      const y = e.clientY - layout.pane.y;
      press = {
        id: e.pointerId, since: now, slop: e.pointerType === "mouse" ? SLOP.mouse : SLOP.touch,
        x0: x, y0: y, x, y, at: now, writes: false, heard: false, speed: 0,
      };
      puff = null;
      her?.hush(now);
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
      for (const s of steps.length ? steps : [e]) {
        // The leather stops a finger, it does not swallow the line.
        const x = clamp(s.clientX - layout.pane.x, 2, w - 2);
        const y = clamp(s.clientY - layout.pane.y, 2, h - 2);
        if (!p.writes) {
          if (Math.hypot(x - p.x0, y - p.y0) < p.slop) continue;
          p.writes = true;
          p.at = now - 0.016;
          sound.hush();
          memory.begin(p.x0, p.y0, now);
        }
        wipe(p, x, y, now);
      }
    };

    /** The finger leaves. `real`: it was the visitor who lifted it. */
    const lift = (real: boolean) => {
      const p = press;
      if (!p) return;
      press = null;
      const now = time();
      sound.finger("mine", 0);
      if (p.writes) {
        memory.end();
        water.lift(p.x, p.y, layout.finger);
        if (real) sound.lift(across(p.x));
      } else if (real) {
        // What a finger leaves when it only rested there.
        const r = layout.finger * 1.15;
        surface!.mark("mine", p.x, p.y, r, p.x, p.y, r);
        const held = now - p.since;
        if (held < TAP_S) {
          if (!p.heard) sound.breathe();
          puff = { x: p.x, y: p.y, r: 90, until: now + 0.6, rate: 1 };
          memory.dot(p.x, p.y, now);
        }
        if (held < BREATH_S * 0.6) setTimeout(() => { if (!press) sound.hush(); }, held < TAP_S ? 420 : 0);
      } else sound.hush();
      her?.listen(now);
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

    // ---------- THE BREATH OF THE VISITOR ----------
    const reach = () => clamp(Math.min(layout.pane.w, layout.pane.h) * 0.47, 112, 290);
    const breathe = (now: number, dt: number) => {
      const p = press;
      const give = (x: number, y: number, r: number, rate: number, gentle: boolean) => {
        const b = { x, y, rx: r, ry: r * 0.86, rate };
        surface!.blow({ side: "mine", gentle, ...b });
        water.blow(b, dt);
      };
      if (p && !p.writes) {
        const t = now - p.since;
        if (t > HEARD_S && !p.heard) { p.heard = true; sound.breathe(); }
        if (t < BREATH_S) {
          // It grows out from the finger. At first it spares what is written.
          const grow = 1 - Math.exp(-t * 1.5);
          give(p.x, p.y, 52 + (reach() - 52) * grow, 1.25 * (1 - smooth(BREATH_S * 0.7, BREATH_S, t)), t < TAP_S);
        }
      } else if (p) {
        // Writing on clear glass would not show: the breath comes along.
        const thin = 1 - smooth(0.25, 0.6, water.fogAt(p.x, p.y));
        if (thin > 0) give(p.x, p.y, 118, 1.7 * thin, true);
      } else if (puff) {
        if (now > puff.until) puff = null;
        else give(puff.x, puff.y, puff.r, puff.rate, true);
      }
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
      const { w, h } = layout.pane;

      if (phase === "near") {
        if (!direct && !reduced) far = ease(clamp((t - TAKEOVER_MS) / NEAR_MS, 0, 1));
        // Nobody comes this close to a window without breathing on it.
        if (!arrived && far > 0.93) {
          arrived = true;
          puff = { x: w * 0.5, y: h * 0.7, r: reach() * 1.1, until: now + 1.1, rate: 0.4 };
          sound.breathe();
        }
        if (t > (direct || reduced ? 700 : NEAR_MS * 0.86 + TAKEOVER_MS)) {
          her = new Her(memory, surface!, water, sound, now);
          phase = "here";
        }
      } else if (phase === "here" && far < 1) far = ease(clamp((t - TAKEOVER_MS) / NEAR_MS, 0, 1));
      else if (phase === "back") {
        const k = clamp(t / (reduced ? FADE_MS : BACK_MS), 0, 1);
        if (!reduced) far = farFrom * (1 - ease(k));
        if (k === 1) { finish(); return; }
      }

      breathe(now, dt);
      her?.step(now, dt, layout);
      water.step(dt, surface!, now);
      if (press) {
        // A finger that waits makes no sound.
        if (now - press.at > 0.05) press.speed *= Math.exp(-dt * 16);
        sound.finger("mine", press.writes ? press.speed : 0);
      }
      surface!.step(dt);
      if (phase === "here") pace(passed);

      // ---------- WHERE THE EYES ARE ----------
      const k = 1 - Math.exp(-dt * 2.4);
      if (!reduced) {
        const mx = mouse.seen ? (mouse.x / layout.w) * 2 - 1 : 0.5 * Math.sin(now * 0.23);
        const my = mouse.seen ? (mouse.y / layout.h) * 2 - 1 : 0.5 * Math.sin(now * 0.17 + 1);
        eye.x += (-mx * 5 - eye.x) * k;
        eye.y += (-my * 4 - eye.y) * k;
        // She comes a little towards whoever is touching the glass.
        lean.tx = press ? (press.x / w - 0.5) * 20 : her?.writing ? (her.tip.x / w - 0.5) * 12 : 0;
        lean.ty = press ? (press.y / h - 0.5) * 12 : 0;
        lean.x += (lean.tx + 2.6 * Math.sin(now * 0.31) - lean.x) * k * 0.45;
        lean.y += (lean.ty + 1.8 * Math.sin(now * 0.43 + 2) - lean.y) * k * 0.45;
      }
      const near = press ? 1 : mouse.over && phase === "here" ? 0.75 : 0;
      mine.on += (near - mine.on) * (1 - Math.exp(-dt * 10));
      if (press) { mine.x = press.x; mine.y = press.y; }
      else if (mouse.seen && mouse.over) { mine.x = mouse.x - layout.pane.x; mine.y = mouse.y - layout.pane.y; }
      warm += ((onLeather && phase === "here" ? 1 : 0) - warm) * (1 - Math.exp(-dt * 7));

      const look: Look = {
        ...approach(layout, pictureNow.current(), PICTURE_W, far),
        close: far >= 1 ? 1 : smooth(0.34, 0.9, far),
        shift: eye,
        lean,
        chest: reduced ? 0 : her?.chest ?? 0,
        lids: her?.lids ?? 0,
        tip: her?.tip ?? { x: 0, y: 0, on: 0 },
        mine,
        drops: water.drops,
        warm,
      };
      surface!.draw(look);
      if (first) { first = false; el.dataset.ready = "1"; }
    };

    const onVisible = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      if (document.hidden) {
        lift(false);
        sound.finger("hers", 0);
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
