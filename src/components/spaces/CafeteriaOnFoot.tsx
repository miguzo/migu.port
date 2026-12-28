"use client";
import { useEffect, useRef } from "react";
import type { SpaceProps } from "./types";
import { EYES, ONWARDS, PLACES, REST, THINGS, type Goal, type Place } from "./cafeteria/places";
import { findRoom, loadPane, type Room } from "./cafeteria/pictures";
import { focal, frameFor, onWindow, TALL, type Frame, type V3 } from "./cafeteria/plan";
import { RoomSound } from "./cafeteria/room";
import { CafeteriaSound } from "./cafeteria/sound";
import { around as limitsAt, eyesAt, LEVELS, towards as farPoint } from "./cafeteria/stop";
import { Tired, TIRED } from "./cafeteria/tired";
import { Walker } from "./cafeteria/walker";
import { leaveOnWall, leftOnWall } from "@/components/hub/traces";
import { depth } from "@/components/hub/version";
import { Carnet } from "./pages/carnet";
import { LostPages } from "./pages/lost-page";
import { pageAt } from "./pages/deck";
import { SURFACES } from "./pages/surfaces";
import { Closer, Ears, NEAR, nearPage } from "./closer";
import { reach, atBottom, Guide, looking, type Sign } from "./guide";
import { Subtitles } from "./subtitles";
import styles from "./cafeteria/cafeteria.module.css";

/**
 * The cafeteria, entered by its door. One stands. A touch on something goes to
 * it, by a cut: the painting, the sheet on the table, the last window and the
 * plate beside it. Nothing is further than three touches.
 */
const ART = "/next/image/spaces/cafeteria/foot/";
/** Black between two places: closing, held, opening. As in the house. */
const CUT_MS = [70, 330, 90] as const;
const ADAPT_MS = 1400;
const LOAD_LIMIT_MS = 20000;
const FADE_MS = 500;
/** Turning the head: how far for the hand, how late, and how long it glides. */
const TURN = 1.15;
const HEAVY = 0.26;
const GLIDE_S = 0.3;
const TAP_PX = 9;
/** How far the hand turns the head to each side, and up and down, in radians. */
const ACROSS = 0.62;
const UP = 0.14;
/** The head has gone somewhere by itself: so far the hand moves before it leads again. */
const AGAIN_PX = 70;
/** At the window the head turns by itself, slowly, to what matters there. */
const LOOK_S = 0.9;
/** The eyes, used to the dark, when the light is back. */
const DAZZLE = 0.3;
/** What is taken in the hand, or touched by it, where it is. */
const THING: Goal[] = ["note", "carnet", "aisle", "wall", "light"];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const towards = (from: number, to: number, dt: number, tau: number) => to + (from - to) * Math.exp(-dt / tau);

const placeNow = (): Place => {
  const at = new URLSearchParams(window.location.search).get("at");
  return PLACES.find((v) => v === at) ?? "hall";
};
const addressOf = (place: Place) => {
  const query = new URLSearchParams(window.location.search);
  if (place === "hall") query.delete("at");
  else query.set("at", place);
  return `${window.location.pathname}?${query}`;
};

export default function CafeteriaOnFoot(props: SpaceProps) {
  const { audio, reduced, leaving, onLeave, onPass } = props;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const leave = useRef(onLeave);
  const pass = useRef(onPass);
  useEffect(() => { leave.current = onLeave; pass.current = onPass; });

  const go = useRef<{ home: () => void; to: (goal: Goal) => void } | null>(null);
  useEffect(() => {
    if (leaving) go.current?.home();
  }, [leaving]);

  useEffect(() => {
    const el = root.current!;
    const cv = canvas.current!;
    let gone = false;
    let raf = 0;
    const fail = () => { if (!gone) { gone = true; leave.current(); } };
    let gl: Walker;
    try {
      gl = new Walker(cv);
    } catch {
      // Without WebGL there is no room. The hub is still there.
      fail();
      return;
    }
    const lost = new LostPages(el, reduced);
    const carnet = new Carnet(el);
    const ears = new Ears(audio);
    const sound = new CafeteriaSound(ears.audio);
    const closer = new Closer(el, cv, audio, ears, reduced);
    const subtitles = new Subtitles(el, "/sounds/spaces/cafeteria/track.json");
    const noises = new RoomSound(ears.audio, () => sound.level());

    const tired = new Tired(() => noises.flicker());

    // ---------- STATE ----------
    let phase: "load" | "here" | "out" = "load";
    let since = 0;
    let room: Room | null = null;
    /** The light. It was left out: then one is where one put it out. */
    let dark = leftOnWall().dark;
    let place: Place = dark ? "window" : placeNow();
    let cut: null | { to: Place; at: number; done: boolean } = null;
    let crossing = 0;
    let feet = 0;
    const timers = new Set<number>();
    const later = (ms: number, f: () => void) => {
      const t = window.setTimeout(() => { timers.delete(t); if (!gone) f(); }, ms);
      timers.add(t);
    };

    let touchedAt = 0;
    let clicks: number[] = [];
    let lamps = dark ? 0 : 1;
    let eyes = dark ? 1 : 0;
    let dazzle = 0;
    let lookTo: number | null = null;

    const head = { yaw: 0, pitch: 0, to: { yaw: 0, pitch: 0 } };
    const lean = { x: 0, y: 0, tx: 0, ty: 0 };
    let hand: null | {
      id: number; touch: boolean; x: number; y: number; far: boolean; trail: { x: number; y: number; t: number }[];
    } = null;

    // ---------- PICTURES ----------
    let vw = window.innerWidth;
    let vh = window.innerHeight;
    let frame: Frame = frameFor(vw, vh);
    let lens = focal(frame, vw, vh);
    const shape = () => (frame === TALL ? "tall" : "wide");
    /** Two steps back from the last window, in every shape: the glass and the switch are seen together. */
    const stop = () => room?.stops?.tall;
    const named = (it: Place, unlit = false) =>
      `${it}${unlit ? " dark" : ""}${it === "note" || it === "window" ? "" : frame.suffix}`;
    const picture = async (name: string) => {
      const img = new Image();
      img.decoding = "async";
      img.src = `${ART}${name}.webp`;
      await img.decode();
      return img;
    };
    const coming = new Map<string, Promise<void>>();
    const load = (it: Place, unlit = false): Promise<void> => {
      const name = named(it, unlit);
      const known = coming.get(name);
      if (known) return known;
      const p = (it === "window" ? loadPane(room!.variant, TALL, unlit) : picture(name))
        .then((img) => { if (!gone) gl.put(name, img); });
      coming.set(name, p);
      p.catch(() => coming.delete(name));
      return p;
    };
    const have = (it: Place) => gl.has(named(it)) && (it !== "window" || !dark || gl.has(named(it, true)));
    /** The other places, one after the other. */
    const others = async () => {
      for (const it of [...PLACES, "dark" as const]) {
        if (gone) return;
        await (it === "dark" ? load("window", true) : load(it)).catch(() => {});
      }
    };
    const ahead = () => {
      const s = stop();
      if (place === "window") return [(dark ? s?.field : null) ?? s?.rest ?? 0, 0];
      return place === "note" ? [0, 0] : REST[place][shape()];
    };
    /** Where the hand was when the head went by itself. Until it has moved on, it does not lead. */
    let led: null | { x: number; y: number } = null;
    const settle = () => {
      const [yaw, pitch] = ahead();
      head.yaw = head.to.yaw = yaw;
      head.pitch = head.to.pitch = pitch;
      lean.x = lean.y = lean.tx = lean.ty = 0;
      lookTo = null;
    };
    const limit = window.setTimeout(() => { if (phase === "load") fail(); }, LOAD_LIMIT_MS);
    findRoom()
      .then(async (it) => {
        room = it;
        await Promise.all([load(place), ...(dark ? [load("window", true)] : [])]);
        if (gone) return;
        settle();
        phase = "here";
        since = performance.now();
        el.dataset.ready = "1";
        if (dark) {
          noises.lights(false, true);
          sound.light(false);
        }
        sound.enter(0.8);
        noises.enter(1.5);
        sound.begin();
        void others();
      })
      .catch(fail);

    // ---------- FROM ONE PLACE TO THE OTHER ----------
    const show = (to: Place) => {
      if (phase !== "here" || (cut ? cut.to : place) === to) return;
      cut = { to, at: performance.now(), done: false };
      hand = null;
      const near = to === "window" ? 1 : to === "painting" ? 0.6 : 0;
      const steps = to === "note" || place === "note" ? 1 : 2;
      for (let i = 0; i < steps; i++) later(30 + i * 390, () => noises.step(++feet, near));
      // One does not leave the window in the dark: the hand is on the plate.
      if (dark) switchTo(true);
      load(to).catch(() => { if (cut?.to === to && !cut.done) cut = null; });
    };
    const switchTo = (on: boolean) => {
      dark = !on;
      touchedAt = performance.now();
      clicks = noises.lights(on);
      sound.light(on);
      leaveOnWall({ dark });
      if (!on) lamps = eyes = dazzle = 0;
    };
    const outside = () => {
      if (crossing || phase !== "here") return;
      crossing = performance.now();
      noises.outside(0.6);
      later(CUT_MS[0] + 60, () => pass.current("floor", 1));
    };
    /** One place back, whichever way it is asked. */
    const back = () => {
      if (cut || crossing || phase !== "here") return;
      if (depth()) window.history.back();
      else if (place === "hall") outside();
      else {
        window.history.replaceState(null, "", addressOf("hall"));
        show("hall");
      }
    };
    const to = (goal: Goal) => {
      if (cut || crossing || phase !== "here") return;
      closer.drop();
      if (goal === "back") back();
      else if (goal === "out") outside();
      else if (goal === "house") { if (dark && eyes > 0.3) outside(); }
      else if (goal === "aisle" || goal === "wall") lost.open(SURFACES[goal], pageAt(`cafeteria ${goal}`));
      else if (goal === "carnet") carnet.open();
      else if (goal === "light") {
        if (place !== "window" || !gl.has(named("window", true))) return;
        switchTo(dark);
        lookTo = (dark ? stop()?.field : null) ?? null;
        led = mouse;
      } else if (goal !== place) {
        window.history.pushState({ steps: depth() + 1 }, "", addressOf(goal));
        show(goal);
      }
    };
    /** The browser's back: the hub is under us. */
    const home = () => {
      if (phase === "out" || gone) return;
      if (phase === "load") { fail(); return; }
      phase = "out";
      since = performance.now();
      noises.leave(FADE_MS / 1000);
      sound.leave(FADE_MS / 1000, true);
      el.style.background = "none";
      el.style.opacity = "0";
    };
    go.current = { home, to };
    const onPop = () => {
      // Another space, or the hub, is not ours to answer.
      if (new URLSearchParams(window.location.search).get("in") === "cafeteria") show(placeNow());
    };

    // ---------- WHAT IS UNDER THE HAND ----------
    const point = (p: V3) => {
      const eye = place === "window" ? stop()?.eye : place === "note" ? null : EYES[place];
      const it = eye && onWindow(p, eye, head.yaw, head.pitch, lens);
      return it ? { x: vw / 2 + it.x, y: vh / 2 + it.y } : null;
    };
    const inside = (x: number, y: number, a: V3, b: V3, more: number) => {
      // All four corners: what lies on a table is seen from the side.
      const at = [a, [b[0], a[1], a[2]] as V3, b, [a[0], b[1], b[2]] as V3].map(point);
      if (at.some((it) => !it)) return false;
      const xs = at.map((it) => it!.x);
      const ys = at.map((it) => it!.y);
      return x > Math.min(...xs) - more && x < Math.max(...xs) + more && y > Math.min(...ys) - more && y < Math.max(...ys) + more;
    };
    const under = (x: number, y: number, touch: boolean): Goal | null => {
      if (phase !== "here" || cut || crossing || lost.isOpen || carnet.isOpen) return null;
      const more = touch ? 22 : 8;
      if (place === "note") return "back";
      if (place === "window") {
        const s = stop();
        if (!s) return null;
        const [px, py, pz] = s.plate.at;
        const [hw, hh] = s.plate.half;
        if (inside(x, y, [px - hw, py + hh, pz], [px + hw, py - hh, pz], more)) return "light";
        const [l, r, b, t] = s.house;
        if (dark && eyes > 0.3 && inside(x, y, farPoint(s.eye, l, t), farPoint(s.eye, r, b), more)) return "house";
      } else {
        const it = THINGS[place].find(({ a, b }) => inside(x, y, a, b, more));
        if (it) return it.to;
      }
      return null;
    };

    // ---------- THE HAND ----------
    const ends = () => limitsAt(lens, vw, vh);
    const turn = (dx: number, dy: number) => {
      const k = TURN / lens;
      const end = ends();
      lookTo = null;
      head.to.yaw = clamp(head.to.yaw - dx * k, -end.yaw, end.yaw);
      head.to.pitch = clamp(head.to.pitch + dy * k, -end.pitch, end.pitch);
    };
    /** The head goes where the hand is. */
    const face = (x: number, y: number) => {
      if (place === "note" || cut || (led && Math.hypot(x - led.x, y - led.y) < AGAIN_PX)) return;
      led = null;
      lookTo = null;
      const end = ends();
      const [yaw, pitch] = ahead();
      head.to.yaw = clamp(yaw + looking(x, vw) * ACROSS, -end.yaw, end.yaw);
      head.to.pitch = clamp(pitch - looking(y, vh) * UP, -end.pitch, end.pitch);
    };
    const mark = (x: number, y: number) => {
      const on = under(x, y, false);
      el.dataset.hand = on ? "go" : "look";
      if (on === "aisle" || on === "wall") closer.show(on, () => nearPage(pageAt(`cafeteria ${on}`)), { x, y });
      else if (on === "note" || on === "carnet") closer.show(on, () => NEAR[on], { x, y });
      else closer.show(null);
    };
    const guide = new Guide(el);
    /** What a click does here, and what the cursor says of it. */
    const aim = (x: number, y: number, touch: boolean): { sign: Sign | null; goal: Goal | null } => {
      const goal = atBottom(y, vh) ? under(x, y, touch) : reach<Goal>(x, y, (u, v) => under(u, v, touch), (it) => THING.includes(it));
      if (goal && THING.includes(goal)) return { sign: "thing", goal };
      if (atBottom(y, vh)) return { sign: "back", goal: "back" };
      // At the last window what comes next is the switch, and then the house, once it is seen.
      if (place === "window" && !goal) {
        if (!dark) return { sign: "thing", goal: "light" };
        return eyes > 0.3 ? { sign: "on", goal: "house" } : { sign: null, goal: null };
      }
      const next = goal ?? ONWARDS[place] ?? "back";
      return { sign: next === "back" || next === "out" ? "back" : "on", goal: next };
    };
    const busy = () => phase !== "here" || !!cut || !!crossing || lost.isOpen || carnet.isOpen;
    let mouse: null | { x: number; y: number } = null;
    const onDown = (e: PointerEvent) => {
      if (hand || e.button > 0) return;
      const at = { x: e.clientX, y: e.clientY };
      hand = { id: e.pointerId, touch: e.pointerType !== "mouse", ...at, far: false, trail: [{ ...at, t: e.timeStamp }] };
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "mouse") {
        lean.tx = (e.clientX / vw) * 2 - 1;
        lean.ty = (e.clientY / vh) * 2 - 1;
        mouse = { x: e.clientX, y: e.clientY };
        if (phase === "here" && !lost.isOpen && !carnet.isOpen) face(e.clientX, e.clientY);
        if (!hand) mark(e.clientX, e.clientY);
        return;
      }
      if (!hand) return;
      if (e.pointerId !== hand.id) return;
      const last = hand.trail[hand.trail.length - 1];
      if (!hand.far && Math.hypot(e.clientX - hand.x, e.clientY - hand.y) > TAP_PX) {
        hand.far = true;
        closer.show(null);
      }
      if (hand.far) turn(e.clientX - last.x, e.clientY - last.y);
      hand.trail.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
      while (hand.trail.length > 2 && e.timeStamp - hand.trail[0].t > 100) hand.trail.shift();
    };
    const onUp = (e: PointerEvent) => {
      if (!hand || e.pointerId !== hand.id) return;
      const { far, touch, trail } = hand;
      hand = null;
      if (e.type === "pointercancel") return;
      if (!far) {
        if (busy()) return;
        const { goal } = aim(e.clientX, e.clientY, touch);
        if (goal) to(goal);
        return;
      }
      const a = trail[0];
      const b = trail[trail.length - 1];
      if (e.timeStamp - b.t > 80 || b.t - a.t < 8) return;
      const k = (GLIDE_S * 1000) / (b.t - a.t);
      turn(clamp((b.x - a.x) * k, -vw * 0.4, vw * 0.4), clamp((b.y - a.y) * k, -vh * 0.2, vh * 0.2));
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") { back(); return; }
      if (e.key === "Enter" || e.key === " ") {
        if (e.target instanceof HTMLButtonElement) return;
        const goal = place === "window" ? (dark && eyes > 0.3 ? "house" : "light") : ONWARDS[place];
        if (goal) to(goal);
        return;
      }
      const by = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (!by) return;
      e.preventDefault();
      turn(by[0] * lens * 0.16, by[1] * lens * 0.1);
    };
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    window.addEventListener("popstate", onPop);

    // ---------- THE LIGHT ----------
    const stepLight = (now: number, dt: number) => {
      if (!touchedAt) return;
      const t = (now - touchedAt) / 1000;
      if (dark) { eyes = eyesAt(t); return; }
      const goal = LEVELS[Math.min(clicks.filter((c) => t >= c).length, LEVELS.length - 1)];
      if (goal === 1 && lamps < 0.9 && !dazzle) dazzle = DAZZLE * eyes;
      lamps = towards(lamps, goal, dt, 0.03);
      if (lamps > 0.998) lamps = 1;
      if (lamps < 1) return;
      dazzle = towards(dazzle, 0, dt, 0.7);
      if (dazzle < 0.002) eyes = dazzle = touchedAt = 0;
    };

    // ---------- EVERY FRAME ----------
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      if (phase === "load") return;
      if (phase === "out") {
        if (now - since > FADE_MS) { gone = true; cancelAnimationFrame(raf); leave.current(); }
        return;
      }
      subtitles.update(sound.time());
      // The room moves under a hand that does not.
      if (mouse && !busy()) guide.show(aim(mouse.x, mouse.y, false).sign);
      vw = window.innerWidth;
      vh = window.innerHeight;
      const f = frameFor(vw, vh);
      if (f !== frame) {
        // A phone was turned. The old picture stays until the new one is there.
        const was = frame;
        frame = f;
        if (!have(place)) {
          void load(place).then(settle, () => {});
          if (dark) void load("window", true).catch(() => {});
          frame = was;
          if (gl.has(`${place}${place === "note" || place === "window" ? "" : f.suffix}`)) frame = f;
        }
      }
      lens = focal(frame, vw, vh);

      let light = Math.min(1, (now - since) / 400);
      if (cut) {
        const s = now - cut.at;
        const [close, hold, open] = CUT_MS;
        light = s < close ? 1 - s / close : clamp((s - hold) / open, 0, 1);
        if (!cut.done && s >= close) {
          if (!have(cut.to)) cut.at = now - close;
          else {
            cut.done = true;
            place = cut.to;
            settle();
          }
        }
        if (cut.done && s > hold + open) cut = null;
      }
      if (crossing) light = clamp(1 - (now - crossing) / CUT_MS[0], 0, 1);

      stepLight(now, dt);
      tired.update(dt, !reduced && lamps === 1 && !lost.isOpen && !carnet.isOpen);
      const end = ends();
      if (lookTo !== null) {
        head.to.yaw = towards(head.to.yaw, lookTo, dt, LOOK_S);
        if (Math.abs(head.to.yaw - lookTo) < 0.002) lookTo = null;
      }
      head.yaw = towards(head.yaw, clamp(head.to.yaw, -end.yaw, end.yaw), dt, HEAVY);
      head.pitch = towards(head.pitch, clamp(head.to.pitch, -end.pitch, end.pitch), dt, HEAVY);
      lean.x = towards(lean.x, lean.tx, dt, 0.5);
      lean.y = towards(lean.y, lean.ty, dt, 0.5);

      // One breathes, and does not stand quite still.
      const alive = reduced ? 0 : 1;
      const sway = alive * (0.0016 * Math.sin(now / 2300) + 0.0009 * Math.sin(now / 890));
      const breath = alive * 0.0011 * Math.sin((now / 1000) * ((2 * Math.PI * 14) / 60));
      const flat = place === "note";
      const adapt = 1 - clamp((now - since) / ADAPT_MS, 0, 1);
      gl.draw({
        lit: named(place), dark: place === "window" ? named(place, true) : undefined, flat,
        focal: flat ? Math.max(vw, vh) * 1.06 : lens, yaw: head.yaw + sway, pitch: head.pitch + breath,
        shift: [lean.x * 0.018 + sway, lean.y * 0.018 + breath],
        eye: place === "note" ? undefined : place === "window" ? stop()?.eye : EYES[place], tired: TIRED[tired.which], gone: tired.gone,
        lamps, eyes, glare: dazzle + (dark ? 0 : adapt * adapt),
      }, vw, vh, {
        amount: 0.9, light, time: reduced ? 0 : (now / 1000) % 3600, dpr: Math.min(window.devicePixelRatio || 1, 1.75),
        halo: [0.5, 0.32],
      });
      el.dataset.place = place;
    };
    raf = requestAnimationFrame(tick);

    const onVisible = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      if (!document.hidden && !gone) raf = requestAnimationFrame(tick);
    };
    document.addEventListener("visibilitychange", onVisible);
    const onLost = (e: Event) => { e.preventDefault(); fail(); };
    cv.addEventListener("webglcontextlost", onLost);

    return () => {
      gone = true;
      go.current = null;
      clearTimeout(limit);
      timers.forEach((t) => clearTimeout(t));
      cancelAnimationFrame(raf);
      sound.stop();
      noises.stop();
      gl.dispose();
      lost.dispose();
      subtitles.dispose();
      closer.dispose();
      guide.dispose();
      carnet.dispose();
      document.removeEventListener("visibilitychange", onVisible);
      cv.removeEventListener("webglcontextlost", onLost);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("popstate", onPop);
    };
    // One visit, one run. `audio` and `reduced` do not change in it.
  }, [audio, reduced]);

  const to = (goal: Goal) => () => go.current?.to(goal);
  return (
    <div ref={root} className={styles.space} data-direct="1">
      <canvas ref={canvas} aria-hidden className={styles.canvas} />
      <button type="button" tabIndex={-1} aria-label="To the painting" className={styles.way} onClick={to("painting")} />
      <button type="button" tabIndex={-1} aria-label="The sheet on the table" className={styles.way} onClick={to("note")} />
      <button type="button" tabIndex={-1} aria-label="The open book" className={styles.way} onClick={to("carnet")} />
      <button type="button" tabIndex={-1} aria-label="To the window" className={styles.way} onClick={to("window")} />
      <button type="button" tabIndex={-1} aria-label="Light" className={styles.way} onClick={to("light")} />
      <button type="button" tabIndex={-1} aria-label="Back" className={styles.way} onClick={to("back")} />
    </div>
  );
}
