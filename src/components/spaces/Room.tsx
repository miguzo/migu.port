"use client";
import { useEffect, useRef } from "react";
import type { SpaceProps } from "./types";
import { HUB_RATIO, KNEEL, RoomRenderer, WINDOW, type Look, type Slot, type View } from "./room/renderer";
import { depth } from "@/components/hub/version";
import { leftOnWall } from "@/components/hub/traces";
import { LOST, type Spot } from "./room/pages";
import { RoomSound } from "./room/sound";
import { pageAt } from "./pages/deck";
import { LostPages } from "./pages/lost-page";
import { Closer, Ears, nearPage } from "./closer";
import { atBottom, Guide, sideOf, type Sign, type Way } from "./guide";
import styles from "./room/room.module.css";

/**
 * The room the hub stands in: a miniature on the floor of a house in the snow.
 * One kneels in front of it, stands at the window, or goes out by the door:
 * the field, the house seen from it, and the room again through the glass.
 * From one to the other, a cut, and always one place back.
 */
const ART = "/next/image/spaces/room/";

const OUT_MS = 2900;
const IN_MS = 1700;
/** The canvas takes over from the page's own picture, which looks the same. */
const TAKEOVER_MS = 180;
const LOAD_LIMIT_MS = 20000;
/** Black between two places: closing, held, opening. */
const CUT_MS = [70, 330, 90] as const;

type Goal = View | Spot | "hub" | "back" | "cafeteria";
/** What else than the way on a hand finds in each picture, 0 to 1 of the frame. */
const WAYS: Record<View, { to: Goal; x0: number; x1: number; y0: number; y1: number }[]> = {
  kneel: [{ to: "field", x0: 0.115, x1: 0.3, y0: 0, y1: 0.53 }],
  window: [],
  field: [],
  yard: [{ to: "pane", x0: 0.23, x1: 0.47, y0: 0.58, y1: 0.75 }],
  pane: [],
};
/** One place back, for somebody who came by the address. */
const BEFORE: Record<View, View> = { kneel: "kneel", window: "kneel", field: "kneel", yard: "field", pane: "yard" };
/** Where the middle goes. Always on, it is the whole way to the building. */
const AHEAD: Record<View, Goal | null> = { kneel: "window", window: "field", field: "cafeteria", yard: "kneel", pane: null };
/** Turned round, one has the other in front of one. */
const ROUND_TO: Partial<Record<View, View>> = { field: "yard", yard: "field" };
/** The pictures of each place, and the places one can go to from it. */
const SLOTS: Record<View, Slot[]> = {
  kneel: ["night", "lamp", "body", "mask"],
  window: ["night", "lamp", "body", "mask"],
  field: ["night", "lamp", "mask"],
  yard: ["night", "lamp", "mask"],
  pane: ["night", "lamp", "body"],
};
const NEXT: Record<View, View[]> = {
  kneel: ["window", "field"], window: ["kneel", "field"], field: ["kneel", "yard"], yard: ["kneel", "pane", "field"], pane: ["yard"],
};
/** A lost page under the hand. */
const lies = (view: View, u: number, v: number, more: number) =>
  (Object.keys(LOST) as Spot[]).find((spot) => {
    const { view: of, at } = LOST[spot];
    if (of !== view) return false;
    const xs = at.map(([x]) => x);
    const ys = at.map(([, y]) => y);
    const pad = 0.008 + more;
    return u > Math.min(...xs) - pad && u < Math.max(...xs) + pad && v > Math.min(...ys) - pad && v < Math.max(...ys) + pad;
  }) ?? null;
const isSpot = (goal: Goal): goal is Spot => goal in LOST;
const VIEWS = Object.keys(WAYS) as View[];
/** The part of a wide frame a narrow window begins with: its middle, 0 to 1. */
const FIRST: Record<Exclude<View, "kneel">, number> = { window: 0.47, field: 0.38, yard: 0.5, pane: 0.52 };
/** Where she is in the frame of the window. */
const HER_X = 0.77;

/** Somebody in the field: when she comes, how long, how long she stays, how long she takes to go. Seconds at the window. */
const SHE = { after: 5, comes: 9, stays: 40, goes: 8 };

/** On a phone: when one looks round at the door, for how long, and how far. Seconds. */
const ROUND = { after: 4.5, stays: 5, to: 0.85 };

/** How fast the visitor can lean, whole sway per second. */
const LEAN_SPEED = 1.5;
/** Fourteen breaths a minute. */
const BREATH = (2 * Math.PI * 14) / 60;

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

/** Where the miniature sits in the window, and how large. */
function seat(vw: number, vh: number) {
  const tall = vw < vh * 0.85;
  const hub = tall ? Math.max(vw * 0.66, vh / 2.36) : Math.max(vh * 0.5, vw / (KNEEL.w - 0.12));
  // From the miniature up to the top of the panes, all of it on screen.
  const y = tall ? vh * 0.6 : Math.max(vh * 0.62, vh - (KNEEL.h - KNEEL.up - 0.02) * hub);
  return { x: tall ? vw * 0.44 : vw / 2, y, hub };
}

/** Standing: the frame covers the window, and a little more, to look around. */
function stand(vw: number, vh: number) {
  const ratio = WINDOW.w / WINDOW.h;
  const w = Math.max(vw * 1.03, vh * 1.03 * ratio);
  return { w, h: w / ratio };
}

/** How far the head is turned when this part of the frame, 0 to 1, is in the middle. */
function facing(at: number, vw: number, vh: number) {
  const { w } = stand(vw, vh);
  return clamp(((0.5 - at) * w * 2) / (w - vw), -1, 1);
}

const viewNow = (): View => {
  const at = new URLSearchParams(window.location.search).get("at");
  return VIEWS.find((v) => v === at) ?? "kneel";
};
const addressOf = (view: View) => {
  const query = new URLSearchParams(window.location.search);
  if (view !== "kneel") query.set("at", view);
  else query.delete("at");
  return `${window.location.pathname}?${query}`;
};

export default function Room(props: SpaceProps) {
  const { audio, direct, reduced, leaving, onLeave, onPass, far: from } = props;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  const leave = useRef(onLeave);
  const pictureNow = useRef(props.picture);
  const pass = useRef(onPass);
  useEffect(() => { leave.current = onLeave; pass.current = onPass; pictureNow.current = props.picture; });

  const go = useRef<{ home: () => void; to: (v: Goal) => void; back: () => void } | null>(null);
  useEffect(() => {
    if (leaving) go.current?.home();
  }, [leaving]);

  useEffect(() => {
    const el = root.current!;
    const cv = canvas.current!;
    const small = Math.min(window.innerWidth, window.innerHeight) < 700 ? "-small" : "";
    const hubImage = document.querySelector<HTMLImageElement>("[data-picture] img");
    const hubSrc = hubImage?.currentSrc || "/next/image/carsnew.png";

    let gone = false;
    let raf = 0;
    const fail = () => { if (!gone) { gone = true; leave.current(); } };
    let gl: RoomRenderer;
    try {
      gl = new RoomRenderer(cv);
    } catch {
      // Without WebGL there is no light to add. The hub is still there.
      fail();
      return;
    }
    const ears = new Ears(audio);
    const sound = new RoomSound(ears.audio);

    // ---------- STATE ----------
    let phase: "load" | "out" | "here" | "in" = "load";
    let since = performance.now();
    // Out of the building across the field, the house is before one.
    let view: View = from === 1 ? "yard" : viewNow();
    const dark = leftOnWall().dark;
    /** On the way to the other place, since when, and whether the pictures have changed yet. */
    let cut: null | { to: View; at: number; done: boolean } = null;
    /** On the way to the building. It stays black until the other place is there. */
    let crossing = 0;
    /** The hand has turned the head here. Until then it may turn by itself. */
    let turned = false;
    let kneeling = 0;
    let far = 0;
    let farFrom = 0;
    let atWindow = 0;
    let lean = 0;
    let leanTo = 0;
    let warm = 0;
    let day = 0;
    let over: Goal | null = null;
    let warmFar = 0;
    const eye = { x: 0, y: 0, tx: 0, ty: 0 };
    let drag: null | { id: number; x: number; y: number; tx: number; ty: number; moved: number } = null;
    const ready = new Map<View, Promise<void> | true>();
    let look: Look | null = null;

    const lost = new LostPages(el, reduced);
    const closer = new Closer(el, cv, audio, ears, reduced);
    /** How far clicks on the sides have turned the head. A mouse only leans. 1 is all the way to the left. */
    let faced = 0;

    // ---------- PICTURES ----------
    const limit = setTimeout(() => { if (phase === "load") fail(); }, LOAD_LIMIT_MS);
    const load = (v: View): Promise<void> => {
      const known = ready.get(v);
      if (known) return known === true ? Promise.resolve() : known;
      const coming = Promise.all(SLOTS[v].map((slot) =>
        picture(`${ART}${v}-${slot}${small}.webp`).then((img) => { if (!gone) gl.put(`${v} ${slot}`, img); })
      )).then(() => { ready.set(v, true); }, (e) => { ready.delete(v); throw e; });
      ready.set(v, coming);
      return coming;
    };
    /** The places next to this one, one after the other. */
    const around = async (v: View) => {
      for (const next of NEXT[v]) {
        if (gone) return;
        await load(next).catch(() => {});
      }
    };
    const first = view;
    Promise.all([picture(hubSrc).then((img) => { if (!gone) gl.put("hub", img); }), load(first)]).then(() => {
      if (gone || phase !== "load") return;
      const still = reduced || first !== "kneel" || from !== undefined;
      phase = still ? "here" : "out";
      since = performance.now();
      if (still) far = 1;
      el.dataset.ready = "1";
      sound.back(still ? 0.6 : OUT_MS / 1000, still);
      if (first !== "kneel") sound.hear(first, 0.8);
      void around(first);
    }, fail);

    // ---------- FROM ONE PLACE TO THE OTHER ----------
    const show = (to: View) => {
      if (phase === "in" || phase === "load" || (cut ? cut.to : view) === to) return;
      cut = { to, at: performance.now(), done: false };
      drag = null;
      sound.walk(view, to);
      void load(to).then(() => around(to)).catch(() => {
        // The pictures of it do not come. One has not moved.
        if (cut && cut.to === to && !cut.done) cut = null;
      });
    };
    const to = (goal: Goal) => {
      if (goal === "hub") { home(); return; }
      if (goal === "back") { back(); return; }
      closer.drop();
      if (isSpot(goal)) {
        const it = LOST[goal];
        lost.open(it.near, pageAt(`house ${goal}`));
        return;
      }
      if (cut || crossing || view === goal || phase !== "here") return;
      if (goal === "cafeteria") {
        crossing = performance.now();
        sound.cross();
        setTimeout(() => { if (!gone) pass.current("cafeteria", 1); }, CUT_MS[0] + 700);
        return;
      }
      window.history.pushState({ steps: depth() + 1 }, "", addressOf(goal));
      show(goal);
    };
    /** One place back, whichever way it is asked. */
    const back = () => {
      if (cut || crossing) return;
      if (view === "kneel") { home(); return; }
      if (depth()) window.history.back();
      else {
        window.history.replaceState(null, "", addressOf(BEFORE[view]));
        show(BEFORE[view]);
      }
    };
    const home = () => {
      if (phase === "in" || gone) return;
      if (phase === "load") { fail(); return; }
      phase = "in";
      since = performance.now();
      farFrom = view === "kneel" ? far : 0;
      if (reduced || view !== "kneel") el.style.opacity = "0";
      sound.home(reduced ? 0.5 : IN_MS / 1000);
    };
    go.current = { home, to, back };
    const onPop = () => {
      // Another space, or the hub, is not ours to answer.
      if (new URLSearchParams(window.location.search).get("in") !== "floor") return;
      show(viewNow());
    };

    // ---------- THE HAND ----------
    const under = (x: number, y: number, touch = false): typeof over => {
      if (!look || cut || crossing || lost.isOpen || phase !== "here") return null;
      const more = touch ? 0.012 : 0;
      const find = (u: number, v: number) =>
        lies(view, u, v, more) ?? WAYS[view].find((w) => u > w.x0 - more && u < w.x1 + more && v > w.y0 - more && v < w.y1 + more)?.to ?? null;
      if (view !== "kneel") return find((x - look.x) / look.size, (y - look.y) / (look.size * (WINDOW.h / WINDOW.w)));
      const px = (x - look.x) / look.size;
      const py = (y - look.y) / look.size;
      if (Math.abs(px) < 0.6 && py > -0.5 && py < HUB_RATIO / 2 + 0.04) return "hub";
      return find(0.5 + px / KNEEL.w, (py + KNEEL.up) / KNEEL.h);
    };
    /** Pixels there are to turn to, on each side. */
    const spare = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (view !== "kneel") return (stand(vw, vh).w - vw) / 2;
      const s = seat(vw, vh);
      return Math.max(0, (KNEEL.w / 2) * s.hub - s.x) * (vw < vh * 0.85 ? 1 : 0.6);
    };
    const canTurn = (way: "left" | "right") =>
      spare() > window.innerWidth * 0.05 && (way === "left" ? eye.tx < 0.93 : eye.tx > -0.93);
    const guide = new Guide(el);
    const walk = (way: Way) => {
      if (way === "back") back();
      else if (way === "on") {
        const goal = AHEAD[view];
        if (goal) to(goal);
      } else if (canTurn(way)) {
        turned = true;
        faced = clamp(eye.tx + (way === "left" ? 0.7 : -0.7), -1, 1);
        eye.tx = faced;
      } else {
        const round = ROUND_TO[view];
        if (round) to(round);
      }
    };
    const busy = () => phase !== "here" || !!cut || !!crossing || lost.isOpen;
    /** What a click does here, and what the cursor says of it. */
    const aim = (x: number, y: number, touch = false): { sign: Sign; goal: Goal | null } => {
      const goal = under(x, y, touch);
      if (goal && isSpot(goal)) return { sign: "thing", goal };
      const side = sideOf(x, window.innerWidth);
      if (side && (ROUND_TO[view] || canTurn(side))) return { sign: side, goal: null };
      // The miniature is where one came from.
      if (goal === "hub") return { sign: "back", goal };
      if (atBottom(y, window.innerHeight)) return { sign: "back", goal: "back" };
      const next = goal ?? AHEAD[view] ?? "back";
      return { sign: next === "back" ? "back" : "on", goal: next };
    };
    let mouse: null | { x: number; y: number } = null;
    const onDown = (e: PointerEvent) => {
      if (e.button > 0 || drag) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, tx: eye.tx, ty: eye.ty, moved: 0 };
      if (e.pointerType !== "mouse") over = busy() ? null : aim(e.clientX, e.clientY, true).goal;
    };
    const onMove = (e: PointerEvent) => {
      const vw = window.innerWidth;
      if (e.pointerType === "mouse") {
        mouse = { x: e.clientX, y: e.clientY };
        over = busy() ? null : aim(e.clientX, e.clientY).goal;
        const spot = over && isSpot(over) ? over : null;
        closer.show(spot, () => nearPage(pageAt(`house ${spot}`)), { x: e.clientX, y: e.clientY });
        leanTo = clamp((e.clientX / vw) * 2 - 1, -1, 1);
        eye.tx = clamp(faced - leanTo * (faced ? 0.15 : 0.4), -1, 1);
        eye.ty = -((e.clientY / window.innerHeight) * 2 - 1) * 0.5;
      }
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
      if (e.pointerType === "mouse") return;
      // A finger turns the head, and the body goes with it.
      eye.tx = clamp(drag.tx + dx / (vw * 0.45), -1, 1);
      eye.ty = clamp(drag.ty + dy / (window.innerHeight * 0.5), -1, 1);
      leanTo = -eye.tx;
      if (drag.moved > 10) {
        over = null;
        turned = true;
      }
    };
    const onUp = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      const tap = drag.moved < 10 && e.type === "pointerup";
      drag = null;
      const touch = e.pointerType !== "mouse";
      if (touch) over = null;
      if (!tap || busy()) return;
      const { sign, goal } = aim(e.clientX, e.clientY, touch);
      if (sign === "left" || sign === "right") walk(sign);
      else if (goal) to(goal);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") { back(); return; }
      const way = ({ ArrowLeft: "left", ArrowRight: "right", ArrowUp: "on", ArrowDown: "back" } as Record<string, Way>)[e.key];
      if (!way || busy()) return;
      e.preventDefault();
      walk(way);
    };

    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    window.addEventListener("popstate", onPop);

    // ---------- EVERY FRAME ----------
    let last = performance.now();
    const ahead = (vw: number, vh: number) => (view === "kneel" || vw >= vh ? 0 : facing(FIRST[view], vw, vh));
    eye.x = eye.tx = ahead(window.innerWidth, window.innerHeight);
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (phase === "load") return;
      if (mouse && !busy()) guide.show(aim(mouse.x, mouse.y).sign);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const t = now - since;

      if (phase === "out") {
        far = ease(clamp((t - TAKEOVER_MS) / OUT_MS, 0, 1));
        if (t > OUT_MS + TAKEOVER_MS) phase = "here";
      } else if (phase === "in") {
        const flat = reduced || view !== "kneel";
        const k = clamp(t / (flat ? 500 : IN_MS), 0, 1);
        if (!flat) far = farFrom * (1 - ease(k));
        if (k === 1) { gone = true; cancelAnimationFrame(raf); leave.current(); return; }
      }

      let light = 1;
      if (cut) {
        const s = now - cut.at;
        const [close, hold, open] = CUT_MS;
        light = s < close ? 1 - s / close : clamp((s - hold) / open, 0, 1);
        // It stays black until the pictures of the place are there.
        if (!cut.done && s >= close && ready.get(cut.to) !== true) cut.at = now - close;
        else if (!cut.done && s >= close) {
          cut.done = true;
          view = cut.to;
          atWindow = 0;
          over = null;
          eye.y = eye.ty = 0;
          eye.x = eye.tx = ahead(vw, vh);
          turned = false;
          faced = 0;
        }
        if (cut.done && s > hold + open) cut = null;
      }

      if (crossing) light = clamp(1 - (now - crossing) / CUT_MS[0], 0, 1);
      // Out of another place, or by the address: out of the black.
      else if (phase === "here" && from !== undefined && t < 400) light = t / 400;

      // The body is heavier than the hand.
      const want = clamp((leanTo - lean) * 4.5, -LEAN_SPEED, LEAN_SPEED);
      lean += want * dt;
      const breath = Math.sin((now / 1000) * BREATH);
      const sway = 0.035 * Math.sin(now / 2300) + 0.02 * Math.sin(now / 890);
      const follow = 1 - Math.exp(-dt * (drag ? 14 : vw < vh && !turned ? 0.7 : 1.8));
      eye.x += (eye.tx - eye.x) * follow;
      eye.y += (eye.ty - eye.y) * follow;
      warm += ((over === "hub" ? 1 : 0) - warm) * (1 - Math.exp(-dt * 7));
      day += ((over === "window" ? 1 : 0) - day) * (1 - Math.exp(-dt * 7));
      warmFar += ((over === "cafeteria" || over === "pane" || (over === "field" && view === "kneel") ? 1 : 0) - warmFar) * (1 - Math.exp(-dt * 7));

      // Never before the shadow has been seen, and nothing one does changes it.
      if (view === "window" && !cut) atWindow += dt;
      const she =
        smooth(SHE.after, SHE.after + SHE.comes, atWindow) *
        (1 - smooth(SHE.after + SHE.comes + SHE.stays, SHE.after + SHE.comes + SHE.stays + SHE.goes, atWindow));

      // In a narrow window she would not be seen: the head goes to her by itself, unless a hand led it.
      if (view === "window" && !turned && !drag && vw < vh && atWindow > SHE.after) eye.tx = facing(HER_X, vw, vh);

      // The door is beside a narrow window: once, one looks round at it, and back.
      if (view === "kneel" && !turned && !drag && vw < vh * 0.85 && phase === "here" && !cut && !lost.isOpen) {
        kneeling += dt;
        eye.tx = kneeling > ROUND.after && kneeling < ROUND.after + ROUND.stays ? ROUND.to : 0;
      }

      const common = {
        lean: clamp(lean + (reduced ? 0 : sway), -1, 1), breath: reduced ? 0 : breath,
        warm, day, she, light, far: warmFar, out: view === "field" && dark, time: reduced ? 0 : (now / 1000) % 3600,
      };
      if (view !== "kneel") {
        const { w, h } = stand(vw, vh);
        look = {
          view, size: w, reveal: 1, ...common,
          x: (vw - w) / 2 + eye.x * ((w - vw) / 2) * (vw < vh ? 1 : 0.9),
          y: (vh - h) / 2 + eye.y * ((h - vh) / 2) * 0.9 + breath * 0.6,
        };
      } else {
        const s = seat(vw, vh);
        const minX = vw - (KNEEL.w / 2) * s.hub - s.x;
        const maxX = (KNEEL.w / 2) * s.hub - s.x;
        const minY = vh - (KNEEL.h - KNEEL.up) * s.hub - s.y;
        const maxY = KNEEL.up * s.hub - s.y;
        const reach = vw < vh * 0.85 ? 1 : 0.6;
        const ex = eye.x > 0 ? eye.x * Math.max(0, maxX) * reach : -eye.x * Math.min(0, minX) * reach;
        const ey = eye.y > 0 ? eye.y * Math.max(0, maxY) : -eye.y * Math.min(0, minY);
        const r = pictureNow.current();
        const w0 = r.width || s.hub;
        const hub = w0 * Math.pow(s.hub / w0, far);
        const k = Math.abs(s.hub - w0) < 1 ? far : (hub - w0) / (s.hub - w0);
        const x0 = r.left + r.width / 2;
        const y0 = r.top + r.height / 2;
        look = {
          view, size: hub, reveal: Math.pow(clamp(far * 1.3, 0, 1), 0.7), ...common,
          x: x0 + (s.x + ex - x0) * k,
          y: y0 + (s.y + ey - y0) * k,
        };
      }
      gl.draw(look, vw, vh, Math.min(window.devicePixelRatio || 1, 1.75));
      el.dataset.hand = over ? "go" : "";
      el.dataset.view = view;
    };
    raf = requestAnimationFrame(frame);

    const onVisible = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      if (!document.hidden && !gone) raf = requestAnimationFrame(frame);
    };
    document.addEventListener("visibilitychange", onVisible);
    const onLost = (e: Event) => { e.preventDefault(); fail(); };
    cv.addEventListener("webglcontextlost", onLost);

    return () => {
      gone = true;
      go.current = null;
      clearTimeout(limit);
      cancelAnimationFrame(raf);
      sound.stop();
      lost.dispose();
      closer.dispose();
      guide.dispose();
      gl.dispose();
      document.removeEventListener("visibilitychange", onVisible);
      cv.removeEventListener("webglcontextlost", onLost);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("popstate", onPop);
    };
    // One visit, one run. `audio`, `direct` and `reduced` do not change in it.
  }, [audio, direct, reduced, from]);

  return (
    <div ref={root} className={styles.room} style={from !== undefined ? { background: "#000", opacity: 1 } : undefined}>
      <canvas ref={canvas} aria-hidden className={styles.canvas} />
      <button type="button" className={styles.way} aria-label="To the window" onClick={() => go.current?.to("window")} />
      <button type="button" className={styles.way} aria-label="To the field" onClick={() => go.current?.to("field")} />
      <button type="button" className={styles.way} aria-label="Back" onClick={() => go.current?.back()} />
    </div>
  );
}
