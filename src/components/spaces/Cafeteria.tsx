"use client";
import { useEffect, useRef } from "react";
import type { SpaceProps } from "./types";
import { FlatRenderer } from "./cafeteria/flat";
import { approach, frameOutline, TEAR, type Point } from "./cafeteria/hole";
import { findRoom, loadFilm, loadRound, loadSlit, loadView, sheet, UNSEEN, type Film, type Room } from "./cafeteria/pictures";
import {
  around, DOORWAY, EDGE, eyeAt, focal, frameFor, limits, onWindow, SLIT, smooth, spare, type Frame, type V3,
} from "./cafeteria/plan";
import { CafeteriaRenderer, type Look } from "./cafeteria/renderer";
import { CafeteriaSound } from "./cafeteria/sound";
import { PICTURE_H, PICTURE_W } from "@/components/hub/geometry";
import { leaveOnWall } from "@/components/hub/traces";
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

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const towards = (from: number, to: number, dt: number, tau: number) => to + (from - to) * Math.exp(-dt / tau);
/** Past the end it still gives a little, less and less. */
const soft = (v: number, end: number, give = GIVE) => {
  const over = Math.abs(v) - end;
  return over <= 0 ? v : Math.sign(v) * (end + give * (1 - Math.exp(-over / give)));
};

type Way = "paper" | "exit" | null;

export default function Cafeteria(props: SpaceProps) {
  const { audio, direct, reduced, leaving, onLeave } = props;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const sign = useRef<HTMLButtonElement>(null);

  const leave = useRef(onLeave);
  const pictureNow = useRef(props.picture);
  useEffect(() => { leave.current = onLeave; pictureNow.current = props.picture; });

  /** Filled by the effect below, for `leaving` and the two buttons. */
  const go = useRef<{ back: () => void } | null>(null);
  useEffect(() => {
    if (leaving) go.current?.back();
  }, [leaving]);

  useEffect(() => {
    const el = root.current!;
    const cv = canvas.current!;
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
      if (arrivedAt) leaveOnWall({ torn: true });
      leave.current();
    };

    let gl: CafeteriaRenderer | FlatRenderer;
    try {
      gl = new CafeteriaRenderer(cv);
    } catch {
      gl = new FlatRenderer(cv);
    }
    const sound = new CafeteriaSound(audio);

    // ---------- STATE ----------
    let phase: "load" | "in" | "here" | "out" = "load";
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
      id: number; way: Way; touch: boolean; x: number; y: number; far: boolean;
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
    let shown = -1;
    const abort = new AbortController();

    const fail = () => {
      if (gone) return;
      if (phase === "load") done();
      else back();
    };
    let asked = 0;
    const fetchSet = async (f: Frame) => {
      const mine = ++asked;
      const stale = () => gone || mine !== asked;
      if (seat === "standing") {
        const view = await loadView(room.variant, f);
        if (stale()) return;
        // The film may have started meanwhile. It keeps the frame it has.
        if (seat === "standing") {
          gl.picture("uView", view);
          frame = f;
          hasView = force = true;
        }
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
      const at = onWindow(point, eyeAt(room.eyes, along), head.yaw, head.pitch, lens);
      return at && { x: vw / 2 + at.x - peek.x * lens, y: vh / 2 + at.y + peek.y * lens };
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
      if (!arrivedAt || phase === "out") return null;
      if (seat === "sitting") {
        if (Math.abs(around(x - vw / 2, y - vh / 2, head.yaw, head.pitch, lens)) > EDGE - 12 / lens) return "paper";
      } else if (!inFrame(x, y)) return "paper";
      const at = place(room.exit);
      const near = touch ? 30 : 24;
      if (at && Math.abs(x - at.x) < near && Math.abs(y - at.y) < near) return "exit";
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
      if (gone || phase === "out") return;
      if (phase === "load") { done(); return; }
      phase = "out";
      since = performance.now();
      glareOut = glare;
      hand = null;
      delete el.dataset.hand;
      sound.leave(reduced ? FADE_MS / 1000 : (p * OUT_MS) / 1000, reduced);
      if (reduced) {
        el.style.background = "none";
        el.style.opacity = "0";
      }
    }
    go.current = { back };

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
      if (seat === "sitting" && phase !== "out") {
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
    };

    // ---------- THE HAND ----------
    const turn = (dx: number, dy: number, touch: boolean) => {
      const k = (touch ? TURN.touch : TURN.mouse) / lens;
      const room = GIVE * 3;
      restAt = 0;
      if (seat === "standing") {
        peek.to.x = clamp(peek.to.x - dx * k, -reach.x - PEEK_GIVE * 3, reach.x + PEEK_GIVE * 3);
        peek.to.y = clamp(peek.to.y + dy * k, -reach.y - PEEK_GIVE * 3, reach.y + PEEK_GIVE * 3);
      }
      if (seat !== "sitting") return;
      head.to.yaw = clamp(head.to.yaw - dx * k, -end.yaw - room, end.yaw + room);
      head.to.pitch = clamp(head.to.pitch + dy * k, -end.pitch - room, end.pitch + room);
    };
    const cursor = { x: 0, y: 0, seen: false };
    let pointedAs = "";
    /** A hand on what a click answers, an open one where one can look around. */
    const point = (x: number, y: number) => {
      const goes = arrivedAt && phase !== "out" && (seat === "standing" || !!wayAt(x, y, false));
      if (goes) el.dataset.hand = "go";
      else if (seat === "sitting") el.dataset.hand = "look";
      else delete el.dataset.hand;
    };
    const onDown = (e: PointerEvent) => {
      if (hand || e.button !== 0 || !arrivedAt || phase === "out") return;
      restAt = 0;
      const touch = e.pointerType !== "mouse";
      const way = wayAt(e.clientX, e.clientY, touch);
      const at = { x: e.clientX, y: e.clientY };
      hand = { id: e.pointerId, way, touch, ...at, far: false, trail: [{ ...at, t: e.timeStamp }] };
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
      const { way, far, trail, touch } = hand;
      hand = null;
      press.to = 0;
      if (e.type === "pointercancel") return;
      // A tap goes. A hand that moved was looking around.
      if (!far) {
        if (way) back();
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
        if (!(e.target instanceof HTMLButtonElement)) sit();
        return;
      }
      const step = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (!step) return;
      e.preventDefault();
      turn(step[0] * lens * 0.16, step[1] * lens * 0.1, false);
    };
    // A finger that rests is not a request for a menu.
    const onMenu = (e: Event) => { if (hand?.touch) e.preventDefault(); };

    window.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    el.addEventListener("contextmenu", onMenu);

    // ---------- EVERY FRAME ----------
    let last = born;
    let drawn = "";
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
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
        sound.begin();
      }

      if (phase === "out") {
        // Dark again: what is left is what the hub shows behind its strip.
        const there = smooth(0.08, 0.5, p);
        glare = glareOut * there + SLIT.glare * (1 - there);
        seen = Math.min(seen, smooth(0.04, 0.3, p));
        if (!reduced) away = Math.min(away, 1 + (PAST - 1) * smooth(0.5, 1, p));
      } else {
        if (hasView) seen = Math.min(1, seen + dt / 0.45);
        lids = Math.min(1, lids + dt / 0.8);
        glare = arrivedAt
          ? 1 - smooth(DAZED_MS, DAZED_MS + ADAPT_MS, now - arrivedAt)
          : SLIT.glare + (1 - SLIT.glare) * smooth(0.06, 0.55, p);
        stepSeat(now, dt);
      }

      // ---------- WHERE THE EYE LOOKS ----------
      const way = approach(p, pictureNow.current(), vw, vh, caught);
      const full = focal(frame, vw, vh);
      const slit = way.k / SLIT.tangent;
      lens = p === 1 ? full : slit * (full / slit) ** way.come;
      if (p === 1) {
        end = limits(full, vw, vh);
        reach = spare(frame, full, vw, vh);
      }
      if (!hand) {
        head.to.yaw = clamp(head.to.yaw, -end.yaw, end.yaw);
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
      if (phase !== "out") {
        head.yaw = towards(head.yaw, soft(head.to.yaw, end.yaw), dt, HEAVY);
        head.pitch = towards(head.pitch, soft(head.to.pitch, end.pitch), dt, HEAVY);
      }
      press.amount = towards(press.amount, press.to, dt, press.to > press.amount ? 0.06 : 0.2);

      // The room has changed under a mouse that lies still.
      const as = `${arrivedAt > 0} ${seat}`;
      if (as !== pointedAs && cursor.seen && !hand) {
        pointedAs = as;
        point(cursor.x, cursor.y);
      }

      const look: Look = {
        way, frame, focal: lens,
        up: { x: room.slit * (1 - way.come) + peek.x, y: SLIT.up * (1 - way.come) + peek.y },
        yaw: head.yaw, pitch: head.pitch,
        blend, seen, glare, lids, away,
        // The frame is behind one's back while one sits.
        paper: seat === "sitting" && phase !== "out" ? 0 : paper,
        // On the way out it stays until the frame has closed inside it.
        sides: seat === "sitting" && p > 0.42,
        press,
      };
      // Nothing moves in there, so most of the time there is nothing to do.
      const key = [
        p, head.yaw, head.pitch, peek.x, peek.y, ...blend, seen, glare, lids, away, paper, press.amount, way.x, way.y,
      ].map((v) => v.toFixed(4)).join();
      if (!force && key === drawn) return;
      force = false;
      drawn = key;
      gl.draw(look, vw, vh, Math.min(window.devicePixelRatio || 1, 2));

      const at = place(room.exit);
      if (at) exit.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    };
    raf = requestAnimationFrame(tick);

    const onVisible = () => {
      cancelAnimationFrame(raf);
      last = performance.now();
      if (document.hidden || gone) return;
      // Browsers stop a film that nobody can see.
      if (seat === "film" && film && !film.video.ended) {
        stuckAt = last;
        film.video.play().catch(() => { noFilm = true; });
      }
      force = true;
      raf = requestAnimationFrame(tick);
    };
    document.addEventListener("visibilitychange", onVisible);
    const onLost = (e: Event) => { e.preventDefault(); done(); };
    cv.addEventListener("webglcontextlost", onLost);

    return () => {
      gone = true;
      go.current = null;
      clearTimeout(limit);
      cancelAnimationFrame(raf);
      abort.abort();
      film?.drop();
      sound.stop();
      gl.dispose();
      hubImage?.removeEventListener("load", wall);
      document.removeEventListener("visibilitychange", onVisible);
      cv.removeEventListener("webglcontextlost", onLost);
      window.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey);
      el.removeEventListener("contextmenu", onMenu);
    };
    // One visit, one run. `audio`, `direct` and `reduced` do not change in it.
  }, [audio, direct, reduced]);

  const out = () => go.current?.back();
  return (
    <div ref={root} className={styles.space} data-direct={direct ? "1" : undefined}>
      <canvas ref={canvas} aria-hidden className={styles.canvas} />
      <button type="button" tabIndex={-1} aria-label="Back" className={styles.way} onClick={out} />
      <button ref={sign} type="button" tabIndex={-1} aria-label="Exit" className={styles.way} onClick={out} />
    </div>
  );
}
