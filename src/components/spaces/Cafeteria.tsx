"use client";
import { useEffect, useRef } from "react";
import type { SpaceProps } from "./types";
import { FlatRenderer } from "./cafeteria/flat";
import { approach, frameOutline, TEAR, type Point } from "./cafeteria/hole";
import {
  findRoom, loadFilm, loadPane, loadRound, loadSlit, loadView, sheet, UNSEEN, WALK, type Film, type Room,
} from "./cafeteria/pictures";
import {
  around, DOORWAY, EDGE, eyeAt, focal, frameFor, limits, onWindow, SLIT, smooth, spare, TALL, type Frame, type V3,
} from "./cafeteria/plan";
import { CafeteriaRenderer, type Look } from "./cafeteria/renderer";
import { RoomSound } from "./cafeteria/room";
import { CafeteriaSound } from "./cafeteria/sound";
import { around as paneLimits, eyesAt, LEVELS, towards as farPoint } from "./cafeteria/stop";
import { loadWalk, Stills } from "./stills";
import { PICTURE_H, PICTURE_W } from "@/components/hub/geometry";
import { leaveOnWall, leftOnWall } from "@/components/hub/traces";
import styles from "./cafeteria/cafeteria.module.css";

/** Through the hole, and back out of it. */
const IN_MS = 2700;
const OUT_MS = 1900;
const FADE_MS = 500;
/** The way in stops here, in front of the light, until the room is there. */
const HOLD_AT = 0.4;
/** The room may be this late before the visitor starts without it. */
const PATIENCE_MS = 600;
const LOAD_LIMIT_MS = 15000;
/** Frames in which to catch the strip as the hub has painted it. */
const TRIES = 14;

/** One is in the hole: the piece begins, and the eyes start to adapt. */
const ARRIVE_AT = 0.72;
const DAZED_MS = 350;
const ADAPT_MS = 1400;
/** Large pictures reach the GPU while nothing moves. */
const SETTLED_MS = 2200;

/** Sitting down without the film. */
const MELT_MS = 1200;
/** The film may be this late before one sits down without it. */
const FILM_PATIENCE_MS = 1500;
/** When a foot comes down in the film, in seconds. */
const FILM_STEPS = [0.35, 0.93, 1.5, 2.08];
/** So long for one still to become the next one of the same view. */
const JOIN_MS = 220;
/** The frame, once the eye has gone through it. */
const PAST = 1.9;

/** Once seated, the head turns to where it rests, unless a hand is there. */
const REST_MS = 2200;

/** Turning the head: how far for the hand, and how late. */
const TURN = { mouse: 0.8, touch: 1.15 };
const HEAVY = 0.3;
const GLIDE_S = 0.32;
const GIVE = 0.07;
/** The same from the hole, where the picture has less to give. */
const PEEK_GIVE = 0.03;
/** Sitting down, the head comes back to the middle. */
const PEEK_BACK = 0.4;
const TAP_PX = 9;

/** A hand that rests this long walks. It stops when the hand lets go. */
const HOLD_MS = 320;
/** One step: metres, and how long it takes. */
const STRIDE = 0.68;
const PACE = STRIDE / 0.6;
/** How late the body follows, starting and stopping. */
const BODY = 0.24;
/** The hand pulled down this far while it rests: one goes backwards. */
const PULL_PX = 56;
const WHEEL_PX = 120;
/** From the round picture to the stills, and back. Both show the same. */
const HANDOVER_S = 0.25;
/** To the window without the stills. */
const CROSS_MS = 1500;
const CROSS_STEPS = [0.08, 0.36, 0.64, 0.92];
/** At the window the head turns by itself, slowly, to what matters there. */
const LOOK_S = 0.9;
/** The body goes up and down a little: metres. */
const SWAY = 0.009;
/** The eyes, used to the dark, when the light is back. */
const DAZZLE = 0.3;
/** Where the lit window is in the field, from the middle, as parts of the window. */
const FIELD_LIT = { x: -0.1, y: 0.05 };
/** Out to the house: as large as it is in the field, then the field itself. */
const PASS_MS = 2400;
const PASS_ZOOM = 1.28;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const towards = (from: number, to: number, dt: number, tau: number) => to + (from - to) * Math.exp(-dt / tau);
/** Past the end it still gives a little, less and less. */
const soft = (v: number, end: number, give = GIVE) => {
  const over = Math.abs(v) - end;
  return over <= 0 ? v : Math.sign(v) * (end + give * (1 - Math.exp(-over / give)));
};

type Way = "paper" | "exit" | "plate" | "house" | null;

export default function Cafeteria(props: SpaceProps) {
  const { audio, direct, reduced, leaving, onLeave, onPass } = props;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const walking = useRef<HTMLCanvasElement>(null);
  const sign = useRef<HTMLButtonElement>(null);

  const leave = useRef(onLeave);
  const pass = useRef(onPass);
  const pictureNow = useRef(props.picture);
  useEffect(() => { leave.current = onLeave; pass.current = onPass; pictureNow.current = props.picture; });

  /** Filled by the effect below, for `leaving` and the two buttons. */
  const go = useRef<{ back: () => void; light: () => void; house: () => void } | null>(null);
  useEffect(() => {
    if (leaving) go.current?.back();
  }, [leaving]);

  useEffect(() => {
    const el = root.current!;
    const cv = canvas.current!;
    const walkCv = walking.current!;
    const exit = sign.current!;
    const hubImage = document.querySelector<HTMLImageElement>("[data-picture] img");
    const openings = document.querySelector<HTMLCanvasElement>("canvas[data-openings]");

    let gone = false;
    let raf = 0;
    /** Nothing after this. The hub is under us. */
    const done = () => {
      if (gone) return;
      gone = true;
      cancelAnimationFrame(raf);
      if (arrivedAt) leaveOnWall({ torn: true, dark });
      leave.current();
    };

    let gl: CafeteriaRenderer | FlatRenderer;
    try {
      gl = new CafeteriaRenderer(cv);
    } catch {
      gl = new FlatRenderer(cv);
    }
    const sound = new CafeteriaSound(audio);
    const noises = new RoomSound(audio, () => sound.level());

    // ---------- STATE ----------
    let phase: "load" | "in" | "here" | "out" | "pass" = "load";
    const born = performance.now();
    let since = born;
    /** 0 on the wall of the hub, 1 in the hole. */
    let p = direct || reduced ? 1 : 0;
    let arrivedAt = 0;
    let tries = 0;
    /** The hub's strip is rolled open in what we show. Else we open it. */
    let caught = false;
    let lids = direct ? 0 : 1;
    let seen = 0;
    let glare = 1;
    let glareOut = 0;

    /**
     * Standing in the hole. Asked to sit, waiting for a way to do it. On the
     * way, by the film or without it. Sitting, for as long as one stays.
     */
    let seat: "standing" | "asked" | "film" | "melt" | "sitting" = "standing";
    let seatAt = 0;
    /** Since when the head turns by itself. 0: it does not. */
    let restAt = 0;
    let blend: [number, number, number] = [1, 0, 0];
    let from = blend;
    /** Where the eye is on its way to the table, 0 to 1. */
    let along = 0;
    let away = 1;
    let paper = 1;

    /**
     * At the table, on the way to the last window, there, or on the way
     * without the stills.
     */
    let stand: "table" | "walk" | "cross" | "pane" = "table";
    /** Counted in stills. They stand closer together where things are near. */
    let step = 0;
    /** Metres a second. */
    let pace = 0;
    /** Where one goes without a hand that holds, in metres from the seat. */
    let aim: number | null = null;
    /** Feet that have come down since the table. */
    let feet = 0;
    /** How much of the walk's own canvas one sees. */
    let walkSeen = 0;
    /** 1: at the window. */
    let at = 0;
    let crossing = { since: 0, to: 1, feet: 0 };
    /** Where one looked in the place one has left, while it is still seen. */
    let was = { yaw: 0, pitch: 0 };

    /** Where the head goes at the window, until a hand turns it. */
    let lookTo: number | null = null;

    /** The light. It was left out: then one is where one put it out. */
    let dark = leftOnWall().dark;
    const cameBack = dark;
    let touchedAt = 0;
    let clicks: number[] = [];
    let lamps = dark ? 0 : 1;
    let eyes = dark ? 1 : 0;
    let dazzle = 0;
    let passAt = 0;
    let passed = 0;
    let passFrom = { yaw: 0, pitch: 0 };

    let vw = 0;
    let vh = 0;
    let frame: Frame = frameFor(window.innerWidth, window.innerHeight);
    let outline: Point[] = [];
    let force = true;

    /** `to` is where the hand has turned the head, before any weight. */
    const head = { yaw: 0, pitch: 0, to: { yaw: 0, pitch: 0 } };
    /** From the hole: how far one looks to the side of it, in tangents. */
    const peek = { x: 0, y: 0, to: { x: 0, y: 0 } };
    const press = { x: 0, y: 0, amount: 0, to: 0 };
    let hand: null | {
      id: number; way: Way; touch: boolean; x: number; y: number; far: boolean; since: number;
      /** It rests, and so one walks: forwards, or backwards. */
      walk: 0 | 1 | -1;
      /** The last moves, for the glide. */
      trail: { x: number; y: number; t: number }[];
    } = null;

    // ---------- PICTURES ----------
    let room: Room = UNSEEN;
    let hasView = false;
    let hasRound = false;
    let round: HTMLImageElement | null = null;
    let film: Film | null = null;
    let noFilm = false;
    let noRound = false;
    let lit: HTMLImageElement | null = null;
    let unlit: HTMLImageElement | null = null;
    let hasLit = false;
    let hasDark = false;
    let paneAsked = false;
    let stills: Stills | null = null;
    let drawnWalk = "";
    let shown = -1;
    const abort = new AbortController();

    const fail = () => {
      if (gone) return;
      if (phase === "load") done();
      else back();
    };
    let asked = 0;
    const shape = () => (frame === TALL ? "tall" : "wide");
    const stop = () => room.stops?.[shape()];
    /** The window, and the way to it. Nobody needs them before one sits. */
    const fetchPane = (f: Frame) => {
      paneAsked = true;
      if (!room.stops) return;
      const mine = asked;
      const stale = () => gone || mine !== asked;
      loadPane(room.variant, f, false).then((it) => { if (!stale()) lit = it; }, () => {});
      loadPane(room.variant, f, true).then((it) => { if (!stale()) unlit = it; }, () => {});
      if (stills || reduced || !(gl instanceof CafeteriaRenderer)) return;
      loadWalk(WALK, abort.signal).then((walked) => {
        if (gone || stills) return;
        stills = new Stills(walkCv, walked, WALK);
        stills.use(shape());
      }).catch(() => { /* one gets there without them */ });
    };
    const fetchSet = async (f: Frame) => {
      const mine = ++asked;
      const stale = () => gone || mine !== asked;
      if (cameBack && !arrivedAt && room.stops) {
        const it = await loadPane(room.variant, f, true);
        if (stale()) return;
        frame = f;
        gl.picture("uDark", it);
        settleAtPane();
        hasView = hasDark = force = true;
      } else if (seat === "standing") {
        const view = await loadView(room.variant, f);
        if (stale()) return;
        // The film may have started meanwhile. It keeps the frame it has.
        if (seat === "standing") {
          gl.picture("uView", view);
          frame = f;
          hasView = force = true;
        }
      }
      if (paneAsked) {
        frame = f;
        stills?.use(shape());
        drawnWalk = "";
        fetchPane(f);
      }
      loadRound(room.variant, f).then((image) => {
        if (!stale()) round = image;
      }, () => { if (!stale()) noRound = true; });
      if (seat !== "standing" || reduced) return;
      loadFilm(room.variant, f, abort.signal).then((it) => {
        if (stale() || (seat !== "standing" && seat !== "asked")) return it.drop();
        film?.drop();
        film = it;
      }, () => { if (!stale()) noFilm = true; });
    };
    loadSlit().then((image) => {
      if (gone) return;
      gl.picture("uSlit", image);
      force = true;
    }, () => {});
    findRoom()
      .then((it) => {
        if (gone) return;
        room = it;
        return fetchSet(frame);
      })
      .catch(fail);
    const limit = setTimeout(() => { if (!hasView) fail(); }, LOAD_LIMIT_MS);

    const wall = () => {
      if (!hubImage?.naturalWidth || gone) return;
      gl.hub(hubImage, null);
      force = true;
    };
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
    let lens = 1;
    /** The middle of what one can see from here, and how far around it. */
    let mid = 0;
    let end = { yaw: 1, pitch: 0.3 };
    let reach = { x: 0, y: 0 };
    const layout = () => {
      if (vw === window.innerWidth && vh === window.innerHeight) return;
      const first = !vw;
      vw = window.innerWidth;
      vh = window.innerHeight;
      outline = frameOutline(vw, vh);
      gl.outline(outline, vw, vh);
      force = true;
      const f = frameFor(vw, vh);
      // A phone was turned. The old pictures stay until the new ones are there.
      if (!first && f !== frame && hasView) fetchSet(f).catch(() => {});
    };

    // ---------- THE WAYS OUT ----------
    /** A point of the room, in CSS pixels, or null when it is behind. */
    const place = (point: V3) => {
      const it = onWindow(point, eyeNow(), head.yaw, head.pitch, lens);
      return it && { x: vw / 2 + it.x - peek.x * lens, y: vh / 2 + it.y + peek.y * lens };
    };
    const eyeNow = (): V3 => {
      if (stand === "walk" && stills) {
        const [x, d, z] = stills.view(step).eye;
        return [x, z, d];
      }
      return (at > 0.5 && stop()?.eye) || eyeAt(room.eyes, along);
    };
    /** What answers a hand in front of the window. */
    const atPane = (x: number, y: number, touch: boolean): Way => {
      const it = stop();
      if (!it) return null;
      const more = touch ? 24 : 8;
      const p = place(it.plate.at);
      const [hw, hh] = it.plate.half;
      const [px, py, pz] = it.plate.at;
      const corner = place([px + hw, py + hh, pz]);
      if (p && corner) {
        const w = Math.abs(corner.x - p.x) + more;
        const h = Math.abs(corner.y - p.y) + more;
        if (Math.abs(x - p.x) < w && Math.abs(y - p.y) < h) return "plate";
      }
      if (!dark || eyes < 0.3) return null;
      const [l, r, b, t] = it.house;
      const a = place(farPoint(it.eye, l, b));
      const c = place(farPoint(it.eye, r, t));
      return a && c && x > a.x - more && x < c.x + more && y > c.y - more && y < a.y + more ? "house" : null;
    };
    const onDoor = (x: number, y: number, more: number) => {
      const a = place(DOORWAY[0]);
      const b = place(DOORWAY[1]);
      return !!a && !!b && x > a.x - more && x < b.x + more && y > a.y - more && y < b.y + more;
    };
    const inFrame = (x: number, y: number) => {
      const fx = vw / 2 + (x - vw / 2) / away;
      const fy = vh / 2 + (y - vh / 2) / away;
      let inside = false;
      for (let a = 0, b = outline.length - 1; a < outline.length; b = a++) {
        const [ax, ay] = outline[a];
        const [bx, by] = outline[b];
        if (ay > fy !== by > fy && fx < ((bx - ax) * (fy - ay)) / (by - ay) + ax) inside = !inside;
      }
      return inside;
    };
    const wayAt = (x: number, y: number, touch: boolean): Way => {
      if (!arrivedAt || phase === "out" || phase === "pass" || stand === "cross") return null;
      if (stand === "pane") {
        const it = atPane(x, y, touch);
        if (it) return it;
      } else if (stand === "table" && seat === "sitting") {
        if (Math.abs(around(x - vw / 2, y - vh / 2, head.yaw, head.pitch, lens)) > EDGE - 12 / lens) return "paper";
      } else if (stand === "table" && !inFrame(x, y)) return "paper";
      const red = place(room.exit);
      const near = touch ? 30 : 24;
      if (red && Math.abs(x - red.x) < near && Math.abs(y - red.y) < near) return "exit";
      return onDoor(x, y, touch ? 12 : 3) ? "exit" : null;
    };

    // ---------- COMING AND GOING ----------
    const begin = (now: number) => {
      phase = p === 1 ? "here" : "in";
      since = now;
      el.dataset.ready = "1";
      sound.enter(p === 1 ? 0.8 : ((IN_MS / 1000) * ARRIVE_AT * 0.85));
    };
    function back() {
      if (gone || phase === "out" || (phase === "pass" && !passAt)) return;
      if (phase === "load") { done(); return; }
      phase = "out";
      since = performance.now();
      glareOut = glare;
      hand = null;
      delete el.dataset.hand;
      if (stand === "walk") {
        // What is under the stills is the nearer of the two places.
        at = hasLit && step > last() / 2 ? 1 : 0;
        was = { yaw: head.yaw, pitch: head.pitch };
      }
      noises.leave(reduced ? FADE_MS / 1000 : (p * OUT_MS) / 1000);
      sound.leave(reduced ? FADE_MS / 1000 : (p * OUT_MS) / 1000, reduced);
      if (reduced) {
        el.style.background = "none";
        el.style.opacity = "0";
      }
    }

    // ---------- THE WAY TO THE WINDOW ----------
    const last = () => (stills ? stills.way.stills.length - 1 : 0);
    /** From the seat to a still, and to any place between two of them. */
    const metres = (s: number): number => {
      const i = Math.floor(s);
      const still = stills?.way.stills[i] as { m?: number } | undefined;
      const a = still?.m ?? i * STRIDE;
      return s === i ? a : a + (metres(i + 1) - a) * (s - i);
    };
    const stillAt = (m: number) => {
      let i = 0;
      while (i < last() - 1 && metres(i + 1) < m) i++;
      const a = metres(i);
      return i + clamp((m - a) / (metres(i + 1) - a), 0, 1);
    };
    /** The last foot comes down at the window. */
    const stride = () => metres(last()) / Math.max(1, Math.round(metres(last()) / STRIDE));
    function settleAtPane() {
      seat = "sitting";
      stand = "pane";
      at = along = 1;
      blend = [0, 0, 1];
      away = PAST;
      restAt = 0;
      head.yaw = head.to.yaw = (dark ? stop()?.field : null) ?? stop()?.rest ?? 0;
      head.pitch = head.to.pitch = 0;
    }
    /** Without the stills, or for somebody who wants nothing to move. */
    const cross = (to: 0 | 1) => {
      if (to ? !hasLit : !hasRound) return;
      crossing = { since: performance.now(), to, feet: 0 };
      was = { yaw: head.yaw, pitch: head.pitch };
      stand = "cross";
      restAt = 0;
      head.yaw = head.to.yaw = to ? (stop()?.rest ?? 0) : frame.rest;
      head.pitch = head.to.pitch = 0;
      if (to) feet = 0;
    };
    /** Can one go from here, in this direction? Then one does. */
    const setOff = (way: 1 | -1) => {
      if (phase !== "here" || seat !== "sitting" || dark || lamps < 1) return false;
      if (stand === "walk") return true;
      if (stand !== (way > 0 ? "table" : "pane")) return false;
      const from = way > 0 ? 0 : last();
      const [lo, hi] = stills?.open(from) ?? [0, 0];
      if (lo === hi) {
        cross(way > 0 ? 1 : 0);
        return false;
      }
      restAt = 0;
      stand = "walk";
      step = from;
      pace = 0;
      if (way > 0) feet = 0;
      return true;
    };
    /** One step, for a touch, a key or the wheel. */
    const stepOnce = (way: 1 | -1) => {
      if (!setOff(way)) return;
      aim = clamp((Math.round((aim ?? metres(step)) / stride()) + way) * stride(), 0, metres(last()));
    };
    const walkOn = (dt: number) => {
      if (!stills) return;
      const [lo, hi] = stills.open(step).map(metres);
      const before = metres(step);
      const hold = hand?.walk ?? 0;
      if (hold) aim = null;
      const left = hold > 0 ? hi - before : before - lo;
      const want = hold
        ? hold * Math.min(PACE, left * 4)
        : aim === null ? 0 : clamp((clamp(aim, lo, hi) - before) * 4, -PACE, PACE);
      // First the head turns to the way.
      pace = towards(pace, walkSeen > 0 ? want : 0, dt, BODY);
      if (Math.abs(pace) < 0.02 && !want) pace = 0;
      const now = clamp(before + pace * dt, lo, hi);
      step = stillAt(now);
      const end = Math.round(step);
      if (Math.abs(now - metres(end)) < 0.008 && Math.abs(want) < 0.07) step = end;
      const foot = (m: number) => (now > before ? Math.floor(m / stride() + 1e-6) : Math.ceil(m / stride() - 1e-6));
      if (now !== before && foot(now) !== foot(before)) noises.step(++feet, (now / metres(last())) * 2 - 1);
      // The head goes with the way, and comes back to it.
      const { yaw } = stills.view(step);
      const turned = yaw - mid;
      mid = yaw;
      if (walkSeen > 0) {
        head.yaw += turned;
        head.to.yaw += turned;
      }
      if (Math.abs(pace) > 0.2 || walkSeen === 0) {
        head.to.yaw = towards(head.to.yaw, yaw, dt, walkSeen ? 0.5 : 0.12);
        head.to.pitch = towards(head.to.pitch, 0, dt, walkSeen ? 0.5 : 0.12);
      }
      if (walkSeen < 1) return;
      if (step === last() && hasLit && !(hold < 0) && (aim ?? Infinity) >= metres(step)) {
        stand = "pane";
        at = 1;
        lookTo = stop()?.rest ?? null;
      } else if (step === 0 && !(hold > 0) && !aim && !pace) {
        stand = "table";
        at = 0;
      } else return;
      pace = 0;
      aim = null;
    };

    // ---------- THE LIGHT ----------
    const light = () => {
      if (phase !== "here" || stand !== "pane" || (dark ? !hasLit : !hasDark)) return;
      dark = !dark;
      touchedAt = performance.now();
      clicks = noises.lights(!dark);
      sound.light(!dark);
      hand = null;
      if (dark) lamps = eyes = dazzle = 0;
      lookTo = (dark ? stop()?.field : null) ?? null;
      force = true;
    };
    const stepLight = (now: number, dt: number) => {
      if (!touchedAt) return;
      const t = (now - touchedAt) / 1000;
      if (dark) {
        eyes = eyesAt(t);
        return;
      }
      const to = LEVELS[Math.min(clicks.filter((c) => t >= c).length, LEVELS.length - 1)];
      if (to === 1 && lamps < 0.9 && !dazzle) dazzle = DAZZLE * eyes;
      lamps = towards(lamps, to, dt, 0.03);
      if (lamps > 0.998) lamps = 1;
      if (lamps < 1) return;
      dazzle = towards(dazzle, 0, dt, 0.7);
      if (dazzle < 0.002) eyes = dazzle = touchedAt = 0;
    };

    // ---------- OUT TO THE HOUSE ----------
    const walkOut = () => {
      if (phase !== "here" || stand !== "pane" || !dark || eyes < 0.3) return;
      phase = "pass";
      passAt = performance.now();
      passFrom = { yaw: head.yaw, pitch: head.pitch };
      hand = null;
      delete el.dataset.hand;
      noises.outside(PASS_MS / 1000);
    };
    const stepOut = (now: number) => {
      const it = stop();
      if (!it || !passAt) return;
      passed = reduced ? 1 : smooth(0, PASS_MS, now - passAt);
      // Until the lit window is where the field has it.
      const f = focal(frame, vw, vh) * PASS_ZOOM;
      const yaw = it.lit[0] - Math.atan((FIELD_LIT.x * vw) / f);
      const pitch = it.lit[1] + Math.atan((FIELD_LIT.y * vh) / f);
      head.yaw = head.to.yaw = passFrom.yaw + (yaw - passFrom.yaw) * passed;
      head.pitch = head.to.pitch = passFrom.pitch + (pitch - passFrom.pitch) * passed;
      if (passed < 1) return;
      passAt = 0;
      leaveOnWall({ torn: true, dark });
      pass.current("floor", 1);
    };
    go.current = { back, light, house: walkOut };

    // ---------- SITTING DOWN ----------
    const sit = () => {
      if (seat !== "standing" || phase === "out" || !hasView) return;
      seat = "asked";
      seatAt = performance.now();
      peek.to = { x: 0, y: 0 };
    };
    const melt = (now: number) => {
      seat = "melt";
      seatAt = now;
      from = blend;
      // Not seen yet: it can be there at once.
      if (!blend[2]) head.yaw = head.to.yaw = frame.rest;
    };
    const roll = (it: Film, now: number) => {
      seat = "film";
      seatAt = now;
      shown = -1;
      it.video.play().catch(() => { if (!gone && !document.hidden) noFilm = true; });
    };
    /** A frame of the film that has not been shown yet. */
    const nextFrame = ({ video }: Film) => {
      if (video.readyState < 2 || video.currentTime === shown) return;
      shown = video.currentTime;
      gl.film(video);
      force = true;
    };
    let stuckAt = 0;
    const stepSeat = (now: number, dt: number) => {
      const large = seat !== "standing" || (arrivedAt && now - arrivedAt > SETTLED_MS);
      const busy = seat === "film" && !film?.video.ended;
      if (round && large && !busy) {
        gl.picture("uRound", round);
        round = null;
        hasRound = force = true;
      }
      if (seat === "asked") {
        if (film && !noFilm) roll(film, now);
        else if (hasRound && (reduced || noFilm || now - seatAt > FILM_PATIENCE_MS)) melt(now);
        // There is nothing to sit down with. One can ask again.
        else if (noRound && (noFilm || reduced)) seat = "standing";
      }
      if (seat === "film" && film) {
        const { video } = film;
        if (video.currentTime !== shown || video.ended) stuckAt = now;
        nextFrame(film);
        const over = video.ended || (video.duration > 0 && video.currentTime > video.duration - 0.02);
        // It was refused, or it hangs. Go on from wherever it is.
        if (!over && hasRound && (noFilm || now - stuckAt > FILM_PATIENCE_MS)) return melt(now);
        if (shown < 0) return;
        along = over ? 1 : clamp(video.currentTime / (video.duration || 3), along, 1);
        away = 1 + (PAST - 1) * smooth(0, 0.5, along);
        while (phase === "here" && feet < FILM_STEPS.length && video.currentTime >= FILM_STEPS[feet]) noises.step(++feet, 0);
        if (!over) {
          const b = Math.min(1, blend[1] + (dt * 1000) / JOIN_MS);
          blend = [1 - b, b, 0];
        } else if (hasRound) {
          const b = Math.min(1, blend[2] + (dt * 1000) / JOIN_MS);
          blend = [0, 1 - b, b];
          if (b === 1) {
            seat = "sitting";
            restAt = now;
          }
        }
      } else if (seat === "melt") {
        const t = smooth(0, MELT_MS, now - seatAt);
        blend = [from[0] * (1 - t), from[1] * (1 - t), from[2] * (1 - t) + t];
        along = Math.max(along, t);
        paper = 1 - t;
        if (t === 1) {
          seat = "sitting";
          paper = 1;
        }
      }
      if (seat === "sitting" && phase !== "out" && stand === "table") {
        away = PAST;
        along = 1;
        blend = [0, 0, 1];
        film?.drop();
        film = null;
        if (restAt) {
          const t = smooth(0, REST_MS, now - restAt);
          head.to.yaw = frame.rest * t;
          if (t === 1) restAt = 0;
        }
      }
      if (seat !== "sitting" || !arrivedAt) return;

      // ---------- AWAY FROM THE TABLE ----------
      if (!paneAsked && phase === "here") fetchPane(frame);
      if (!pace && !hand && !restAt && stand !== "cross" && !(touchedAt && !dark)) {
        // One large picture at a time, while nothing moves.
        if (lit) {
          gl.picture("uPane", lit);
          lit = null;
          hasLit = force = true;
        } else if (unlit && !(dark && touchedAt)) {
          gl.picture("uDark", unlit);
          unlit = null;
          hasDark = force = true;
        }
      }
      if (stills?.prepare(stand === "pane" ? last() : step)) drawnWalk = "";
      if (hand && !hand.far && !hand.way && !hand.walk && now - hand.since > HOLD_MS) {
        if (stand === "pane") hand.walk = 1;
        else if (setOff(1)) hand.walk = 1;
      }
      if (hand?.walk === -1 && stand === "pane") setOff(-1);
      if (stand === "walk") walkOn(dt);
      if (stand === "cross") {
        const t = clamp((now - crossing.since) / CROSS_MS, 0, 1);
        at = crossing.to ? smooth(0, 1, t) : 1 - smooth(0, 1, t);
        while (crossing.feet < CROSS_STEPS.length && t >= CROSS_STEPS[crossing.feet]) {
          noises.step(++feet, crossing.to ? crossing.feet / 3 : 1 - crossing.feet / 3);
          crossing.feet++;
        }
        if (t === 1) stand = crossing.to ? "pane" : "table";
      }
      stepLight(now, dt);
      if (stand !== "pane" || phase !== "here") lookTo = null;
      else if (lookTo !== null && !walkSeen) {
        head.to.yaw = towards(head.to.yaw, lookTo, dt, LOOK_S);
        if (Math.abs(head.to.yaw - lookTo) < 0.002) lookTo = null;
      }
      if (phase === "pass") stepOut(now);
    };

    // ---------- THE HAND ----------
    const turn = (dx: number, dy: number, touch: boolean) => {
      if (stand === "cross" || phase === "pass") return;
      const k = (touch ? TURN.touch : TURN.mouse) / lens;
      const room = GIVE * 3;
      restAt = 0;
      lookTo = null;
      if (seat === "standing") {
        peek.to.x = clamp(peek.to.x - dx * k, -reach.x - PEEK_GIVE * 3, reach.x + PEEK_GIVE * 3);
        peek.to.y = clamp(peek.to.y + dy * k, -reach.y - PEEK_GIVE * 3, reach.y + PEEK_GIVE * 3);
      }
      if (seat !== "sitting") return;
      head.to.yaw = clamp(head.to.yaw - dx * k, mid - end.yaw - room, mid + end.yaw + room);
      head.to.pitch = clamp(head.to.pitch + dy * k, -end.pitch - room, end.pitch + room);
    };
    const cursor = { x: 0, y: 0, seen: false };
    let pointedAs = "";
    /** A hand on what a click answers, an open one where one can look around. */
    const point = (x: number, y: number) => {
      const goes = arrivedAt && phase !== "out" && phase !== "pass" && (seat === "standing" || !!wayAt(x, y, false));
      if (goes) el.dataset.hand = "go";
      else if (seat === "sitting") el.dataset.hand = "look";
      else delete el.dataset.hand;
    };
    const onDown = (e: PointerEvent) => {
      if (hand || e.button !== 0 || !arrivedAt || phase === "out" || phase === "pass") return;
      restAt = 0;
      aim = lookTo = null;
      const touch = e.pointerType !== "mouse";
      const way = wayAt(e.clientX, e.clientY, touch);
      const at = { x: e.clientX, y: e.clientY };
      hand = {
        id: e.pointerId, way, touch, ...at, far: false, since: performance.now(), walk: 0, trail: [{ ...at, t: e.timeStamp }],
      };
      if (way === "paper") {
        Object.assign(press, at);
        press.to = 1;
      }
    };
    const onMove = (e: PointerEvent) => {
      if (!hand) {
        if (e.pointerType !== "mouse") return;
        Object.assign(cursor, { x: e.clientX, y: e.clientY, seen: true });
        point(e.clientX, e.clientY);
        return;
      }
      if (e.pointerId !== hand.id) return;
      const last = hand.trail[hand.trail.length - 1];
      if (hand.walk) {
        hand.walk = e.clientY - hand.y > PULL_PX ? -1 : 1;
        turn(e.clientX - last.x, 0, hand.touch);
        hand.trail = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
        return;
      }
      if (!hand.far && Math.hypot(e.clientX - hand.x, e.clientY - hand.y) > TAP_PX) {
        hand.far = true;
        press.to = 0;
        if (!hand.touch) el.dataset.hand = "held";
      }
      if (hand.far) turn(e.clientX - last.x, e.clientY - last.y, hand.touch);
      hand.trail.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
      while (hand.trail.length > 2 && e.timeStamp - hand.trail[0].t > 100) hand.trail.shift();
    };
    const onUp = (e: PointerEvent) => {
      if (!hand || e.pointerId !== hand.id) return;
      const { way, far, trail, touch, walk } = hand;
      hand = null;
      press.to = 0;
      if (e.type === "pointercancel") return;
      if (walk) {
        if (!touch) point(e.clientX, e.clientY);
        return;
      }
      // A tap goes. A hand that moved was looking around.
      if (!far) {
        if (way === "plate") light();
        else if (way === "house") walkOut();
        else if (way) back();
        else if (seat === "sitting") stepOnce(1);
        else sit();
      }
      if (!touch) point(e.clientX, e.clientY);
      const a = trail[0];
      const b = trail[trail.length - 1];
      if (!far || e.timeStamp - b.t > 80 || b.t - a.t < 8) return;
      const k = (GLIDE_S * 1000) / (b.t - a.t);
      turn(clamp((b.x - a.x) * k, -vw * 0.4, vw * 0.4), clamp((b.y - a.y) * k, -vh * 0.2, vh * 0.2), touch);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") { back(); return; }
      if (!arrivedAt || phase === "out") return;
      if (e.key === "Enter" || e.key === " ") {
        if (e.target instanceof HTMLButtonElement) return;
        if (stand === "pane") light();
        else if (seat === "sitting") stepOnce(1);
        else sit();
        return;
      }
      if (seat === "sitting" && !dark && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault();
        stepOnce(e.key === "ArrowUp" ? 1 : -1);
        return;
      }
      const step = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (!step) return;
      e.preventDefault();
      turn(step[0] * lens * 0.16, step[1] * lens * 0.1, false);
    };
    let wheel = 0;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (seat !== "sitting" || phase !== "here" || hand) return;
      wheel -= e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1);
      if (Math.abs(wheel) < WHEEL_PX) return;
      stepOnce(wheel > 0 ? 1 : -1);
      wheel = 0;
    };
    // A finger that rests is not a request for a menu.
    const onMenu = (e: Event) => { if (hand?.touch) e.preventDefault(); };

    window.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    el.addEventListener("contextmenu", onMenu);
    el.addEventListener("wheel", onWheel, { passive: false });

    // ---------- EVERY FRAME ----------
    let lastTick = born;
    let drawn = "";
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = clamp((now - lastTick) / 1000, 0, 0.05);
      lastTick = now;
      layout();

      if (phase === "load") {
        if (p === 1) {
          if (!hasView) return;
          begin(now);
        } else {
          if (!caught) caught = tries++ < TRIES && catchStrip();
          if (!caught && tries < TRIES) return;
          if (!hasView && now - born < PATIENCE_MS) return;
          begin(now);
        }
      }

      if (phase === "in") {
        const pace = hasView ? 1 : clamp((HOLD_AT - p) / 0.12, 0, 1);
        p = Math.min(1, p + (dt * 1000 * pace) / IN_MS);
        if (p === 1) phase = "here";
      } else if (phase === "out") {
        if (!reduced) p = Math.max(0, p - (dt * 1000) / OUT_MS);
        if (reduced ? now - since > FADE_MS : p === 0) { done(); return; }
      }
      if (!arrivedAt && phase !== "out" && p >= ARRIVE_AT) {
        arrivedAt = now;
        if (dark) {
          noises.lights(false, true);
          sound.light(false);
        }
        noises.enter(1.5);
        sound.begin();
      }

      if (phase === "out") {
        // Dark again: what is left is what the hub shows behind its strip.
        const there = smooth(0.08, 0.5, p);
        glare = glareOut * there + (dark ? 0 : SLIT.glare * (1 - there));
        seen = Math.min(seen, smooth(0.04, 0.3, p));
        if (!reduced) away = Math.min(away, 1 + (PAST - 1) * smooth(0.5, 1, p));
      } else {
        if (hasView) seen = Math.min(1, seen + dt / 0.45);
        lids = Math.min(1, lids + dt / 0.8);
        glare = cameBack ? dazzle : arrivedAt
          ? dazzle + 1 - smooth(DAZED_MS, DAZED_MS + ADAPT_MS, now - arrivedAt)
          : SLIT.glare + (1 - SLIT.glare) * smooth(0.06, 0.55, p);
        stepSeat(now, dt);
      }

      // ---------- WHERE THE EYE LOOKS ----------
      const way = approach(p, pictureNow.current(), vw, vh, caught);
      const full = focal(frame, vw, vh);
      const slit = way.k / SLIT.tangent;
      lens = (p === 1 ? full : slit * (full / slit) ** way.come) * PASS_ZOOM ** passed;
      if (p === 1) {
        end = limits(full, vw, vh);
        if (stand === "walk" && stills) {
          // Each still is a little wider than the window, and no more.
          const [, r, , t] = stills.view(step).win;
          end = {
            yaw: Math.max(0, Math.atan(r) - Math.atan(vw / 2 / full)) * 0.8,
            pitch: Math.max(0, Math.atan(t) - Math.atan(vh / 2 / full)) * 0.7,
          };
        } else {
          mid = 0;
          if (stand === "pane" || (stand === "cross" && crossing.to)) end = paneLimits(full, vw, vh);
        }
        reach = spare(frame, full, vw, vh);
      }
      if (!hand) {
        head.to.yaw = clamp(head.to.yaw, mid - end.yaw, mid + end.yaw);
        head.to.pitch = clamp(head.to.pitch, -end.pitch, end.pitch);
        peek.to.x = clamp(peek.to.x, -reach.x, reach.x);
        peek.to.y = clamp(peek.to.y, -reach.y, reach.y);
      }
      const lag = seat === "standing" ? HEAVY : PEEK_BACK;
      if (phase === "out") {
        peek.x = Math.min(1, p / 0.9) * peek.to.x;
        peek.y = Math.min(1, p / 0.9) * peek.to.y;
      } else {
        peek.x = towards(peek.x, soft(peek.to.x, reach.x, PEEK_GIVE), dt, lag);
        peek.y = towards(peek.y, soft(peek.to.y, reach.y, PEEK_GIVE), dt, lag);
      }
      if (phase !== "out" && phase !== "pass") {
        head.yaw = towards(head.yaw, mid + soft(head.to.yaw - mid, end.yaw), dt, HEAVY);
        head.pitch = towards(head.pitch, soft(head.to.pitch, end.pitch), dt, HEAVY);
      }
      press.amount = towards(press.amount, press.to, dt, press.to > press.amount ? 0.06 : 0.2);

      // The room has changed under a mouse that lies still.
      const as = `${arrivedAt > 0} ${seat} ${stand} ${dark && eyes > 0.3}`;
      if (as !== pointedAs && cursor.seen && !hand) {
        pointedAs = as;
        point(cursor.x, cursor.y);
      }

      // ---------- THE STILLS ----------
      if (stand === "walk" && phase !== "out" && stills) {
        const [x, d, z] = stills.view(step).eye;
        const tx = vw / 2 / lens;
        const ty = vh / 2 / lens;
        const up = z - ((SWAY * Math.abs(pace)) / PACE) * Math.cos((2 * Math.PI * metres(step)) / stride());
        const view = {
          eye: [x, d, up] as const, yaw: head.yaw, pitch: -head.pitch, win: [-tx, tx, -ty, ty] as const,
        };
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const key = [step, up, head.yaw, head.pitch, vw, vh, dpr].map((n) => n.toFixed(5)).join();
        if (key !== drawnWalk && stills.draw(step, view, vw, vh, dpr)) drawnWalk = key;
        const fits = Math.abs(head.yaw - mid) <= end.yaw + 0.03 && Math.abs(head.pitch) <= end.pitch + 0.03;
        if (drawnWalk && (fits || walkSeen)) walkSeen = Math.min(1, walkSeen + dt / HANDOVER_S);
      } else walkSeen = Math.max(0, walkSeen - dt / HANDOVER_S);
      const opacity = walkSeen.toFixed(3);
      if (walkCv.style.opacity !== opacity) walkCv.style.opacity = opacity;

      // While one place gives way to the other, each keeps its own look.
      const there = stand === "cross" ? crossing.to === 1 : at === 1;
      const look: Look = {
        way, frame, focal: lens,
        up: { x: room.slit * (1 - way.come) + peek.x, y: SLIT.up * (1 - way.come) + peek.y },
        ...(there ? was : head),
        pane: { at, ...(there ? head : was) },
        lamps, eyes, off: dark,
        blend, seen, glare, lids, away,
        // The frame is behind one's back while one sits.
        paper: seat === "sitting" && phase !== "out" ? 0 : paper,
        // On the way out it stays until the frame has closed inside it.
        sides: seat === "sitting" && p > 0.42 && at === 0,
        press,
      };
      // Nothing moves in there, so most of the time there is nothing to do.
      const key = [
        p, head.yaw, head.pitch, peek.x, peek.y, ...blend, seen, glare, lids, away, paper, press.amount, way.x, way.y,
        at, was.yaw, was.pitch, lamps, eyes, lens, dark ? 1 : 0,
      ].map((v) => v.toFixed(4)).join();
      if ((!force && key === drawn) || (walkSeen === 1 && stand === "walk")) return;
      force = false;
      drawn = key;
      gl.draw(look, vw, vh, Math.min(window.devicePixelRatio || 1, 2));

      const red = place(room.exit);
      if (red) exit.style.transform = `translate(${red.x.toFixed(1)}px, ${red.y.toFixed(1)}px)`;
    };
    raf = requestAnimationFrame(tick);

    const onVisible = () => {
      cancelAnimationFrame(raf);
      lastTick = performance.now();
      if (document.hidden || gone) return;
      // Browsers stop a film that nobody can see.
      if (seat === "film" && film && !film.video.ended) {
        stuckAt = lastTick;
        film.video.play().catch(() => { noFilm = true; });
      }
      force = true;
      raf = requestAnimationFrame(tick);
    };
    document.addEventListener("visibilitychange", onVisible);
    const onLost = (e: Event) => { e.preventDefault(); done(); };
    cv.addEventListener("webglcontextlost", onLost);
    walkCv.addEventListener("webglcontextlost", onLost);

    return () => {
      gone = true;
      go.current = null;
      clearTimeout(limit);
      cancelAnimationFrame(raf);
      abort.abort();
      film?.drop();
      sound.stop();
      noises.stop();
      stills?.dispose();
      gl.dispose();
      hubImage?.removeEventListener("load", wall);
      document.removeEventListener("visibilitychange", onVisible);
      cv.removeEventListener("webglcontextlost", onLost);
      walkCv.removeEventListener("webglcontextlost", onLost);
      window.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey);
      el.removeEventListener("contextmenu", onMenu);
      el.removeEventListener("wheel", onWheel);
    };
    // One visit, one run. `audio`, `direct` and `reduced` do not change in it.
  }, [audio, direct, reduced]);

  const out = () => go.current?.back();
  return (
    <div ref={root} className={styles.space} data-direct={direct ? "1" : undefined}>
      <canvas ref={canvas} aria-hidden className={styles.canvas} />
      <canvas ref={walking} aria-hidden className={styles.canvas} style={{ opacity: 0 }} />
      <button type="button" tabIndex={-1} aria-label="Back" className={styles.way} onClick={out} />
      <button ref={sign} type="button" tabIndex={-1} aria-label="Exit" className={styles.way} onClick={out} />
      <button type="button" tabIndex={-1} aria-label="Light" className={styles.way} onClick={() => go.current?.light()} />
      <button type="button" tabIndex={-1} aria-label="House" className={styles.way} onClick={() => go.current?.house()} />
    </div>
  );
}
