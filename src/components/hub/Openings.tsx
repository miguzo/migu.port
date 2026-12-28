"use client";
import {
  useCallback, useEffect, useRef,
  type CSSProperties, type MutableRefObject, type PointerEvent as ReactPointerEvent, type RefObject,
} from "react";
import type { SpaceId } from "@/components/spaces/types";
import { boxStyle, OPENINGS, outlineClip, PICTURE_BOX, PICTURE_H, PICTURE_W } from "./geometry";
import { createOpenings, type OpeningsEngine } from "./openings-engine";
import { ENABLED_SPACES, MOVING, ONLY_MOVES, warmSpace } from "./registry";
import { DOOR_SOUNDS } from "./door-sounds";
import type { HubSound } from "./useHubAudio";
import type { HeldPointer } from "./useSpaces";
import styles from "./hub.module.css";

/** A finger has no hover, so it is shown the movement for this long first. */
/** On a phone the pool waits this long: a thumb may only want to move the room. */
const THUMB_MS = 130;
const PRESS_MS = 350;
/** A cursor that trembles on an edge does not ring twice. */
const BRUSH_MS = 500;

/** The strip on the wall: how far to pull, and how much of that is enough. */
const PULL_PX = 90;
const PULL_ENOUGH = 0.62;
const PULL_SLOP_PX = 6;

export type EngineRef = MutableRefObject<OpeningsEngine | null>;

/**
 * The movement of the openings, painted over the picture and only where it
 * moves. It goes beside the image, in the same box: it lines up with it to the
 * pixel and is blurred with it when an object is hovered. Decorative: without
 * it everything still opens.
 */
export function OpeningsCanvas({
  engine, image, paused, reduced,
}: {
  engine: EngineRef;
  image: RefObject<HTMLImageElement | null>;
  paused: boolean;
  reduced: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pausedNow = useRef(paused);

  useEffect(() => {
    if (!canvas.current || !image.current || ENABLED_SPACES.size === 0) return;
    const made = createOpenings(canvas.current, image.current, MOVING, reduced);
    engine.current = made;
    made?.setRunning(!pausedNow.current);
    return () => {
      made?.destroy();
      engine.current = null;
    };
  }, [engine, image, reduced]);

  useEffect(() => {
    pausedNow.current = paused;
    engine.current?.setRunning(!paused);
  }, [engine, paused]);

  return (
    <canvas
      ref={canvas}
      aria-hidden
      data-openings
      style={{
        position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none",
      }}
    />
  );
}

/** The places to touch. Under the older zones, which win where they overlap. */
export function OpeningZones({
  engine, sound, settled, slid, onOpen,
}: {
  engine: EngineRef;
  sound: HubSound;
  /** False while the pointer only happens to lie where it was. */
  settled: () => boolean;
  /** This touch has moved the room, and is not meant for anything in it. */
  slid: () => boolean;
  /** Resolves false when the space did not open after all. */
  onOpen: (id: SpaceId, held?: HeldPointer) => Promise<boolean>;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const pressed = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const down = useRef(false);
  const pull = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const point = (e: ReactPointerEvent) => {
    const r = layer.current?.getBoundingClientRect();
    if (!r?.width) return null;
    const x = ((e.clientX - r.left) / r.width) * PICTURE_W;
    const y = ((e.clientY - r.top) / r.height) * PICTURE_H;
    engine.current?.point(x, y);
    at.current = { x, y };
    return { x, y };
  };

  const at = useRef({ x: PICTURE_W / 2, y: PICTURE_H / 2 });
  const brushed = useRef({ id: "" as string, at: 0 });
  /** The one a pointer is on, once it has really moved there. */
  const lit = useRef<SpaceId | null>(null);
  /** A hand passes over it, or takes hold of it. */
  const ring = (id: SpaceId, touch: boolean) => {
    const [brush, press] = DOOR_SOUNDS[id];
    if (touch) return sound.strike(...press);
    const now = performance.now();
    if (brushed.current.id === id && now - brushed.current.at < BRUSH_MS) return;
    brushed.current = { id, at: now };
    sound.strike(...brush);
  };
  /** It answers at once. What is behind it may take its time. */
  const answer = (id: SpaceId) => {
    engine.current?.press(id, at.current.x, at.current.y);
    ring(id, true);
  };

  const light = (id: SpaceId) => {
    lit.current = id;
    engine.current?.hover(id, true);
    ring(id, false);
  };

  const open = useCallback(async (id: SpaceId, held?: HeldPointer) => {
    lit.current = null;
    const opened = await onOpen(id, held);
    // Opened: the strip stays rolled up until the visitor is back.
    if (opened) engine.current?.opened(id);
    else engine.current?.release();
  }, [engine, onOpen]);

  const peel = () => {
    answer("cafeteria");
    if (engine.current) engine.current.peel(() => open("cafeteria"));
    else open("cafeteria");
  };

  const onDown = (id: SpaceId, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!e.isPrimary || e.button !== 0 || ONLY_MOVES.has(id)) return;
    const spot = point(e);
    pressed.current = performance.now();
    clearTimeout(timer.current);
    if (e.pointerType === "touch") {
      warmSpace(id);
      engine.current?.hover(id, true);
    }
    if (id === "under") {
      if (spot) engine.current?.drop(spot.x, spot.y);
      answer(id);
      const held = { id: e.pointerId, touch: e.pointerType === "touch" };
      down.current = true;
      if (!held.touch) open(id, held);
      else {
        timer.current = setTimeout(() => {
          if (slid()) engine.current?.release();
          else open(id, down.current ? held : undefined);
        }, THUMB_MS);
      }
    } else if (id === "cafeteria") {
      e.currentTarget.setPointerCapture(e.pointerId);
      pull.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    }
  };

  const onMove = (e: ReactPointerEvent) => {
    point(e);
    const p = pull.current;
    if (!p || p.id !== e.pointerId) return;
    const dx = p.x - e.clientX;
    const dy = Math.abs(e.clientY - p.y);
    if (!p.moved && Math.hypot(dx, dy) < PULL_SLOP_PX) return;
    p.moved = true;
    // It comes off to the left. Pulling up or down helps, but less.
    const amount = 0.3 + (Math.max(0, dx) + dy * 0.45) / PULL_PX;
    if (amount >= 0.3 + PULL_ENOUGH) {
      pull.current = null;
      peel();
    } else {
      engine.current?.pull(amount);
    }
  };

  const onUp = (id: SpaceId, e: ReactPointerEvent) => {
    down.current = false;
    if (id === "cafeteria") {
      const p = pull.current;
      if (!p || p.id !== e.pointerId) return;
      pull.current = null;
      if (!p.moved) return peel();
      engine.current?.pull(null);
    }
    // A finger that slid away never becomes a click. Let it settle.
    if (e.pointerType === "touch" && id !== "under") {
      timer.current = setTimeout(() => engine.current?.hover(id, false), 90);
    }
  };

  const onCancel = (id: SpaceId) => {
    down.current = false;
    pull.current = null;
    engine.current?.pull(null);
    if (id !== "under") engine.current?.hover(id, false);
  };

  const onClick = (id: SpaceId, touch: boolean, detail: number) => {
    if (ONLY_MOVES.has(id)) return;
    if (id === "under" || id === "cafeteria") {
      // Already handled by the pointer. detail 0 is a click without one, from
      // assistive technology.
      if (detail !== 0) return;
      if (id === "cafeteria") peel();
      else {
        answer(id);
        open(id);
      }
      return;
    }
    answer(id);
    clearTimeout(timer.current);
    const seen = performance.now() - pressed.current;
    if (touch && seen < PRESS_MS) timer.current = setTimeout(() => open(id), PRESS_MS - seen);
    else open(id);
  };

  const lastType = useRef("mouse");

  return (
    <div ref={layer} style={{ ...PICTURE_BOX, pointerEvents: "none" }}>
      {OPENINGS.filter((o) => MOVING.has(o.id)).map((o) => {
        const box = boxStyle(o.box);
        const touch = o.touchBox && boxStyle(o.touchBox);
        const vars = {
          "--l": box.left, "--t": box.top, "--w": box.width, "--h": box.height,
          ...(o.outline && { "--clip": outlineClip(o.outline, o.box) }),
          ...(touch && {
            "--tl": touch.left, "--tt": touch.top, "--tw": touch.width, "--th": touch.height,
            "--tclip": "none",
          }),
          pointerEvents: "auto",
          // It is not something to press.
          ...(ONLY_MOVES.has(o.id) && { cursor: "inherit" }),
        } as CSSProperties;
        return (
          <button
            key={o.id}
            type="button"
            tabIndex={-1}
            aria-label={o.label}
            data-opening={o.id}
            className={[
              styles.opening,
              o.id === "floor" && styles.floor,
              (o.id === "under" || o.id === "cafeteria") && styles.held,
            ].filter(Boolean).join(" ")}
            style={vars}
            onPointerEnter={(e) => {
              if (e.pointerType === "touch") return;
              warmSpace(o.id);
              point(e);
              if (settled()) light(o.id);
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === "touch") return;
              engine.current?.hover(o.id, false);
              lit.current = null;
            }}
            onPointerDown={(e) => {
              lastType.current = e.pointerType;
              onDown(o.id, e);
            }}
            onPointerMove={(e) => {
              onMove(e);
              // The first real movement of a pointer that was there already.
              if (e.pointerType !== "touch" && lit.current !== o.id && settled()) light(o.id);
            }}
            onPointerUp={(e) => onUp(o.id, e)}
            onPointerCancel={() => onCancel(o.id)}
            onClick={(e) => onClick(o.id, lastType.current === "touch", e.detail)}
            onContextMenu={(e) => {
              // A long press is how one goes down the pool, not a menu.
              if (lastType.current === "touch") e.preventDefault();
            }}
          />
        );
      })}
    </div>
  );
}
