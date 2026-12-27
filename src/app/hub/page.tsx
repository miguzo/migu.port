"use client";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  useState, useEffect, useRef, useCallback, useSyncExternalStore,
  type MouseEvent, type PointerEvent as ReactPointerEvent,
} from "react";
import { HUB_SIZES } from "@/lib/player-config";
import { DustOverlay } from "@/components/DustOverlay";
import type { SpaceId } from "@/components/spaces/types";
import { OpeningsCanvas, OpeningZones, type EngineRef } from "@/components/hub/Openings";
import { PICTURE_BOX } from "@/components/hub/geometry";
import { ENABLED_SPACES, warmSpace } from "@/components/hub/registry";
import { SpaceHost } from "@/components/hub/SpaceHost";
import { useHubAudio } from "@/components/hub/useHubAudio";
import { useSpaces, type HeldPointer } from "@/components/hub/useSpaces";
import styles from "@/components/hub/hub.module.css";

/** Remembers that the ambient bed has already been unlocked this session. */
const ENTERED_KEY = "hub:entered";

/** The CV zone leaves the site rather than opening the local /cv page. */
const CV_URL = "https://igordubreucq.com";

/**
 * Visual fade to black on exit. Deliberately shorter than NAVIGATE_DELAY_MS:
 * when both were 600ms the next page could mount while the screen was still
 * translucent, so you saw it loading through the fade. Now the screen is
 * solid black for ~300ms before anything changes.
 */
const EXIT_FADE_MS = 300;

/** Matches the 0.6s audio gain ramp, so the sound finishes fading too. */
const NAVIGATE_DELAY_MS = 600;

/**
 * A finger has no hover. A tap lights the object for this long, counted from
 * the moment its picture is really there, and only then leaves.
 */
const TOUCH_HOLD_MS = 900;
/** Leave anyway if the lit picture never arrives. */
const TOUCH_LIMIT_MS = 2500;

type ZoneId = "player" | "recorder" | "cv" | "tv";

/** The lit-up artwork shown while a zone is hovered. */
const HOVER_ART: Record<ZoneId, string> = {
  player: "/next/image/player_selected.png",
  cv: "/next/image/cv_selected.png",
  recorder: "/next/image/recorder.png",
  tv: "/next/image/tv.png",
};

type Zone = {
  id: ZoneId;
  label: string;
  left: string;
  top: string;
  width: string;
  height: string;
  /** An app route, a full URL, or "recorder" to play a sound instead. */
  target: string;
};

/**
 * Hotzones over the artwork. Several zones may share an id: they then light
 * the same overlay and do the same thing, which is how the note, and the other
 * player objects in the scene, all lead to the music player.
 *
 * Percentages are of the container box, not of the image. The container is
 * portrait (900:1260, at any size) while carsnew.png is landscape, so
 * `contain` letterboxes it: the picture occupies the full width but only the
 * middle ~54% of the height. That is why the vertical numbers look compressed.
 *
 * The openings to the spaces are not here but in components/hub/geometry.ts.
 */
const ZONES: Zone[] = [
  // The handwritten note on the plinth.
  { id: "player",   label: "Music player",           left: "18%",   top: "36%",   width: "15%", height: "10%",  target: "/" },
  // The keypad unit standing on top of the plinth.
  { id: "player",   label: "Music player",           left: "23%",   top: "29.8%", width: "11%", height: "5.2%", target: "/" },
  // The keypad unit on the floor, against the base of the plinth.
  { id: "player",   label: "Music player",           left: "16.5%", top: "61%",   width: "9%",  height: "8%",   target: "/" },

  { id: "cv",       label: "CV (igordubreucq.com)",  left: "73%",   top: "43%",   width: "15%", height: "10%",  target: CV_URL },
  { id: "recorder", label: "Tape recorder",          left: "54%",   top: "26%",   width: "15%", height: "10%",  target: "recorder" },
  { id: "tv",       label: "TV",                     left: "38%",   top: "45%",   width: "15%", height: "10%",  target: "/tv" },
];

const isExternal = (target: string) => /^https?:\/\//i.test(target);

const REDUCED = "(prefers-reduced-motion: reduce)";
const onReducedChange = (notify: () => void) => {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};

export default function HomeMenu() {
  const router = useRouter();
  const [hovered, setHovered] = useState<ZoneId | null>(null);
  const reduced = useSyncExternalStore(
    onReducedChange,
    () => window.matchMedia(REDUCED).matches,
    () => false
  );

  // ENTER overlay states
  const [hasEntered, setHasEntered] = useState(false);
  /** Fading to black on the way out. */
  const [leaving, setLeaving] = useState(false);
  const [pictureReady, setPictureReady] = useState(false);

  const sound = useHubAudio(hasEntered);
  const audioReady = sound.ready;
  const spaces = useSpaces({ entered: hasEntered, sound });

  const imageRef = useRef<HTMLImageElement>(null);
  const pictureRef = useRef<HTMLDivElement>(null);
  const engine: EngineRef = useRef(null);

  const hoverSound = useRef<HTMLAudioElement | null>(null);
  const clickSound = useRef<HTMLAudioElement | null>(null);

  // ⭐ Recorder audio (persistent, no overlapping)
  const recorderAudioRef = useRef<HTMLAudioElement | null>(null);
  const recorderFade = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  const recorderSounds = ["/sounds/Sadness.mp3", "/sounds/Climbing.mp3"];
  const recorderIndex = useRef(0);

  const playNextRecorderSound = () => {
    playClickSound(); // CLICK SOUND FIRST

    // Stop previous playing sound to prevent overlap
    stopRecorderSound();

    const index = recorderIndex.current;
    const audio = new Audio(recorderSounds[index]);
    recorderAudioRef.current = audio;

    audio.volume = 1;
    audio.play().catch(() => {});

    recorderIndex.current = (index + 1) % recorderSounds.length;
  };

  // ---------- LOAD HOVER SOUND ----------
  useEffect(() => {
    hoverSound.current = new Audio("/sounds/PageON.mp3");
    hoverSound.current.volume = 1.0;

    clickSound.current = new Audio("/sounds/Button.mp3");
    clickSound.current.volume = 1.0;
  }, []);

  const playClickSound = () => {
    if (!clickSound.current) return;
    clickSound.current.currentTime = 0;
    clickSound.current.play().catch(() => {});
  };

  // ---------- SHOULD THE ENTER GATE APPEAR AT ALL? ----------
  // It only exists to obtain the user gesture that lets an AudioContext start.
  // Coming from the player via "i", or back from /tv and /cv, is a client-side
  // navigation: the document already has user activation, so no gesture is
  // needed and the gate is pure friction. Same once this session has entered.
  useEffect(() => {
    const enteredBefore = sessionStorage.getItem(ENTERED_KEY) === "1";
    const alreadyActivated = navigator.userActivation?.hasBeenActive ?? false;
    if (enteredBefore || alreadyActivated) setHasEntered(true);
  }, []);

  useEffect(() => {
    if (hasEntered) sessionStorage.setItem(ENTERED_KEY, "1");
  }, [hasEntered]);

  const handleEnter = () => {
    if (!audioReady) return;
    setHasEntered(true); // useHubAudio resumes the context and starts the bed
  };

  // ---------- HOVER ----------
  const playHoverSound = () => {
    if (!hoverSound.current) return;
    hoverSound.current.currentTime = 0;
    // Refused when nothing has been clicked yet. Silence is the right answer.
    hoverSound.current.play().catch(() => {});
  };

  // ⭐ STOP recorder sound on navigate
  const stopRecorderSound = () => {
    clearInterval(recorderFade.current);
    if (recorderAudioRef.current) {
      recorderAudioRef.current.pause();
      recorderAudioRef.current.currentTime = 0;
    }
  };

  /** Entering a space: the tape is left behind in the room, not cut. */
  const fadeRecorderSound = () => {
    const audio = recorderAudioRef.current;
    if (!audio || audio.paused) return;
    clearInterval(recorderFade.current);
    recorderFade.current = setInterval(() => {
      audio.volume = Math.max(0, audio.volume - 0.05);
      if (audio.volume === 0) stopRecorderSound();
    }, 40);
  };

  useEffect(() => () => {
    clearInterval(recorderFade.current);
    recorderAudioRef.current?.pause();
  }, []);

  // ---------- FADE OUT + NAVIGATION ----------
  /** Accepts an app route or a full external URL. */
  const fadeOutAndNavigate = (path: string) => {
    disarm();
    spaces.block(true);
    stopRecorderSound(); // <--- IMPORTANT FIX
    // Fade the picture out with the sound. Without it you watched the hub sit
    // there for 600ms and then land on a half-loaded page.
    setLeaving(true);
    sound.fadeOut(0.6);

    setTimeout(() => {
      if (isExternal(path)) window.location.href = path;
      else router.push(path);
    }, NAVIGATE_DELAY_MS);
  };

  // Coming back from another site, the browser may restore this very page
  // where it was left: black and silent.
  const { fadeIn } = sound;
  const { block } = spaces;
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      setLeaving(false);
      setHovered(null);
      block(false);
      fadeIn(1);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [block, fadeIn]);

  // ---------- BUTTON HOVER ----------
  const onEnter = (type: ZoneId) => {
    setHovered(type);
    playHoverSound();
    sound.muffle(true);
  };

  const onLeave = () => {
    setHovered(null);
    sound.muffle(false);
  };

  // ---------- TOUCH ----------
  /** The object a finger has lit, and what it is about to do. */
  const armed = useRef<{
    zone: Zone;
    seen: boolean;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  /** What the last press was made with. Browsers fake a mouse after a touch. */
  const byTouch = useRef(false);

  const disarm = () => {
    if (!armed.current) return;
    clearTimeout(armed.current.timer);
    armed.current = null;
  };

  const fire = () => {
    const zone = armed.current?.zone;
    if (!zone) return;
    if (zone.target !== "recorder") return fadeOutAndNavigate(zone.target);
    disarm();
    onLeave();
  };
  // Timers outlive the render that set them.
  const fireNow = useRef(fire);
  useEffect(() => { fireNow.current = fire; });
  useEffect(() => () => {
    if (armed.current) clearTimeout(armed.current.timer);
  }, []);

  const tapZone = (zone: Zone) => {
    if (zone.target === "recorder") playNextRecorderSound();
    else if (armed.current?.zone.id === zone.id) return fire();
    const relit = armed.current?.zone.id === zone.id;
    disarm();
    if (!relit) onEnter(zone.id);
    armed.current = {
      zone,
      seen: false,
      timer: setTimeout(() => fireNow.current(), relit ? TOUCH_HOLD_MS : TOUCH_LIMIT_MS),
    };
  };

  /** The lit picture is on screen: the hold starts now. */
  const onLit = () => {
    if (!armed.current || armed.current.seen) return;
    clearTimeout(armed.current.timer);
    armed.current.seen = true;
    armed.current.timer = setTimeout(() => fireNow.current(), TOUCH_HOLD_MS);
  };

  // A tap anywhere else takes it back. The first one also fetches the code of
  // the spaces, which a mouse does by passing over them.
  const cancelTap = () => {
    if (!armed.current) return;
    disarm();
    onLeave();
  };
  const onAnyPress = (e: PointerEvent) => {
    const touch = e.pointerType === "touch";
    if (touch && !byTouch.current) ENABLED_SPACES.forEach(warmSpace);
    byTouch.current = touch;
    const zone = (e.target as Element | null)?.closest?.("[data-zone]");
    if (armed.current && zone?.getAttribute("data-zone") !== armed.current.zone.id) cancelTap();
  };
  const pressNow = useRef(onAnyPress);
  useEffect(() => { pressNow.current = onAnyPress; });
  useEffect(() => {
    const onDown = (e: PointerEvent) => pressNow.current(e);
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, []);

  // ---------- SPACES ----------
  const picture = useCallback(() => {
    const r = pictureRef.current?.getBoundingClientRect();
    return { left: r?.left ?? 0, top: r?.top ?? 0, width: r?.width ?? 0, height: r?.height ?? 0 };
  }, []);

  const { enter } = spaces;
  const openSpace = async (id: SpaceId, held?: HeldPointer) => {
    cancelTap();
    const opened = await enter(id, held);
    if (opened) fadeRecorderSound();
    return opened;
  };

  // Back in the room: whatever was rolled up or fogged settles again.
  const inSpace = spaces.open !== null;
  useEffect(() => {
    if (!inSpace) engine.current?.release();
  }, [inSpace]);

  return (
    <>
      {/* ===================== FADE TO BLACK ON EXIT ===================== */}
      <div
        aria-hidden
        style={{
          position: "fixed",
          inset: 0,
          background: "black",
          opacity: leaving ? 1 : 0,
          // Swallows further clicks once the exit has started.
          pointerEvents: leaving ? "auto" : "none",
          transition: `opacity ${EXIT_FADE_MS}ms ease`,
          zIndex: 10000,
        }}
      />

      {/* Opened by its address: no glimpse of the room before the space. */}
      {spaces.arriving && (
        <div aria-hidden style={{ position: "fixed", inset: 0, background: "black", zIndex: 9000 }} />
      )}

      {/* ===================== THE OPEN SPACE ===================== */}
      {spaces.open && (
        <SpaceHost
          open={spaces.open}
          leaving={spaces.leaving}
          held={spaces.held}
          reduced={reduced}
          picture={picture}
          onGone={spaces.finish}
        />
      )}

      {/* ===================== ENTER OVERLAY ===================== */}
      {!hasEntered && (
        <button
          type="button"
          onClick={handleEnter}
          disabled={!audioReady}
          aria-label={audioReady ? "Enter" : "Loading"}
          style={{
            border: "none",
            font: "inherit",
            position: "fixed",
            inset: 0,
            background: "black",
            color: "white",
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            fontSize: "3rem",
            cursor: audioReady ? "pointer" : "default",
            opacity: audioReady ? 1 : 0.3,
            zIndex: 9999,
            transition: "opacity 0.4s ease",
          }}
        >
          {audioReady ? "ENTER" : "LOADING..."}
        </button>
      )}

      {/* ===================== MAIN PAGE ===================== */}
      <main
        className={styles.room}
        style={{
          background: "#19191b",
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          overflow: "hidden",
        }}
      >
        <div className={styles.frame}>
          {/* === BACKGROUND === */}
          <div
            style={{
              width: "100%",
              height: "100%",
              position: "absolute",
              inset: 0,
              filter: hovered ? "blur(6px)" : "none",
              transition: "filter 0.3s ease",
            }}
          >
            {/* The image fills a box of its own ratio instead of being
                letterboxed by object-fit, so that the canvas over it can have
                the very same box. */}
            <div ref={pictureRef} data-picture style={PICTURE_BOX}>
              <Image
                ref={imageRef}
                src="/next/image/carsnew.png"
                alt="Menu principal"
                fill
                priority
                sizes={HUB_SIZES}
                onLoad={() => setPictureReady(true)}
                style={{ pointerEvents: "none" }}
              />
              {/* The openings move. */}
              <OpeningsCanvas
                engine={engine}
                image={imageRef}
                paused={spaces.covered || !hasEntered}
                reduced={reduced}
              />
            </div>
          </div>

          {/* Dust drifts in front of the scene, behind the hotzones. */}
          <div style={{ ...PICTURE_BOX, pointerEvents: "none" }}>
            <DustOverlay paused={spaces.covered} />
          </div>

          {/* === OVERLAYS === */}
          {hovered && (
            <Image
              src={HOVER_ART[hovered]}
              alt=""
              fill
              sizes={HUB_SIZES}
              priority
              onLoad={onLit}
              style={{
                objectFit: "contain",
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
                zIndex: 10,
              }}
            />
          )}

          {/* Fetched once the room is there, so a tap lights at once. */}
          {pictureReady && hasEntered && (
            <div
              aria-hidden
              style={{
                position: "absolute", inset: 0, visibility: "hidden", pointerEvents: "none",
              }}
            >
              {Object.values(HOVER_ART).map((src) => (
                <Image key={src} src={src} alt="" fill sizes={HUB_SIZES} loading="eager" />
              ))}
            </div>
          )}

          {/* === OPENINGS TO THE SPACES === */}
          <OpeningZones engine={engine} onOpen={openSpace} />

          {/* === HOTZONES === */}
          {ZONES.map((z, i) => {
            // The mouse events a browser makes up after a touch are ignored:
            // they lit an object that nothing then put out.
            const shared = {
              "data-zone": z.id,
              tabIndex: inSpace ? -1 : undefined,
              onPointerEnter: (e: ReactPointerEvent) => {
                if (e.pointerType !== "touch") onEnter(z.id);
              },
              onPointerLeave: (e: ReactPointerEvent) => {
                if (e.pointerType !== "touch") onLeave();
              },
              onFocus: () => {
                if (!byTouch.current) onEnter(z.id);
              },
              onBlur: () => {
                if (!byTouch.current) onLeave();
              },
              style: {
                position: "absolute" as const,
                left: z.left,
                top: z.top,
                width: z.width,
                height: z.height,
                background: "transparent",
                border: "none",
                cursor: "pointer",
                display: "block",
                zIndex: 20,
              },
            };

            // Leaving the site: a real <a> so ctrl/cmd/middle-click still
            // opens a new tab the normal way.
            if (isExternal(z.target)) {
              return (
                <a
                  key={`${z.id}-${i}`}
                  href={z.target}
                  aria-label={z.label}
                  {...shared}
                  onClick={(e: MouseEvent) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    if (byTouch.current) tapZone(z);
                    else fadeOutAndNavigate(z.target);
                  }}
                />
              );
            }

            return (
              <button
                key={`${z.id}-${i}`}
                type="button"
                aria-label={z.label}
                {...shared}
                onClick={() => {
                  if (byTouch.current) tapZone(z);
                  else if (z.target === "recorder") playNextRecorderSound();
                  else fadeOutAndNavigate(z.target);
                }}
              />
            );
          })}
        </div>
      </main>
    </>
  );
}
