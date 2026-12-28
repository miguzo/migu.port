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
import { DOOR_SOUNDS } from "@/components/hub/door-sounds";
import { boxStyle, PICTURE_BOX } from "@/components/hub/geometry";
import { ENABLED_SPACES, warmSpace } from "@/components/hub/registry";
import { SpaceHost } from "@/components/hub/SpaceHost";
import { useHubAudio } from "@/components/hub/useHubAudio";
import { useThumb } from "@/components/hub/useThumb";
import { Grain } from "@/components/hub/Grain";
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

/** After a tap the recorder stays up long enough to be seen running. */
const RECORDER_HOLD_MS = 2600;
const RECORDER_SONGS = ["/sounds/Sadness.mp3", "/sounds/Climbing.mp3"];

/** Going up to the television, before it opens. */
const CLOSER_MS = 1300;
/** The card, once it is out of the drawer: the drawer, and where it hangs. */
const CARD_BOX = boxStyle([560, 330, 1860, 1190]);

/** Less than this is a pointer that lies still. */
const STILL_PX = 3;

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
  /** Touched, and come closer: the television before it opens, the card. */
  const [closer, setCloser] = useState<ZoneId | null>(null);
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
  const frameRef = useRef<HTMLDivElement>(null);
  const engine: EngineRef = useRef(null);

  const hoverSound = useRef<HTMLAudioElement | null>(null);
  const clickSound = useRef<HTMLAudioElement | null>(null);

  // ---------- THE RECORDER ----------
  // One touch plays, the next one stops, and the one after plays the next song.
  const [playing, setPlaying] = useState(false);
  const recorderIndex = useRef(0);
  const { tape } = sound;

  const touchRecorder = () => {
    playClickSound();
    const audio = tape();
    if (!audio) return;
    if (!audio.paused && !audio.ended) {
      audio.pause();
      return;
    }
    audio.onplaying = () => setPlaying(true);
    audio.onpause = audio.onerror = () => setPlaying(false);
    // It runs until somebody stops it, also while nobody is in the room.
    audio.loop = true;
    audio.src = RECORDER_SONGS[recorderIndex.current];
    recorderIndex.current = (recorderIndex.current + 1) % RECORDER_SONGS.length;
    setPlaying(true);
    audio.play().catch(() => setPlaying(false));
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

  // ---------- FADE OUT + NAVIGATION ----------
  /** Accepts an app route or a full external URL. */
  const fadeOutAndNavigate = (path: string) => {
    disarm();
    spaces.block(true);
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
      setCloser(null);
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
    // On the way to the television there is no other way.
    if (closer === "tv") return;
    setCloser(null);
    setHovered(null);
    sound.muffle(false);
  };

  // ---------- A TOUCH COMES CLOSER ----------
  const approaching = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(approaching.current), []);
  /**
   * The television gets clearer, and then it opens. The card comes out of its
   * drawer, and only the next touch follows it out of the site.
   */
  const goTo = (zone: Zone) => {
    if (closer === zone.id || (zone.id !== "tv" && zone.id !== "cv")) {
      clearTimeout(approaching.current);
      return fadeOutAndNavigate(zone.target);
    }
    disarm();
    playClickSound();
    if (hovered !== zone.id) onEnter(zone.id);
    setCloser(zone.id);
    if (zone.id !== "tv") return;
    spaces.block(true);
    approaching.current = setTimeout(() => fadeOutAndNavigate(zone.target), CLOSER_MS);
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
    if (zone.id === "tv" || zone.id === "cv") return goTo(zone);
    const hold = zone.target === "recorder" ? RECORDER_HOLD_MS : TOUCH_HOLD_MS;
    if (zone.target === "recorder") touchRecorder();
    else if (armed.current?.zone.id === zone.id) return fire();
    const relit = armed.current?.zone.id === zone.id;
    disarm();
    if (!relit) onEnter(zone.id);
    armed.current = {
      zone,
      seen: false,
      timer: setTimeout(() => fireNow.current(), relit ? hold : Math.max(hold, TOUCH_LIMIT_MS)),
    };
  };

  /** The lit picture is on screen: the hold starts now. */
  const onLit = () => {
    if (!armed.current || armed.current.seen) return;
    clearTimeout(armed.current.timer);
    armed.current.seen = true;
    armed.current.timer = setTimeout(
      () => fireNow.current(),
      armed.current.zone.target === "recorder" ? RECORDER_HOLD_MS : TOUCH_HOLD_MS
    );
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
    // The card goes back into its drawer.
    if (closer === "cv" && zone?.getAttribute("data-zone") !== "cv") onLeave();
  };
  const pressNow = useRef(onAnyPress);
  useEffect(() => { pressNow.current = onAnyPress; });
  useEffect(() => {
    const onDown = (e: PointerEvent) => pressNow.current(e);
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, []);

  // The room was moved, not touched: what a finger had lit goes out.
  const slid = useThumb(frameRef, () => {
    cancelTap();
    if (closer === "cv") onLeave();
    engine.current?.release();
  });

  // ---------- SPACES ----------
  const picture = useCallback(() => {
    const r = pictureRef.current?.getBoundingClientRect();
    return { left: r?.left ?? 0, top: r?.top ?? 0, width: r?.width ?? 0, height: r?.height ?? 0 };
  }, []);

  const { enter } = spaces;
  const openSpace = (id: SpaceId, held?: HeldPointer) => {
    cancelTap();
    return enter(id, held);
  };

  const inSpace = spaces.open !== null;

  // ---------- A POINTER THAT HAS REALLY MOVED ----------
  // Behind the gate, and behind a space, the cursor comes to lie on something.
  // Nothing answers it until the hand has moved: the first thing one sees is
  // the room.
  const pointer = useRef({ x: 0, y: 0, x0: 0, y0: 0, moved: false });
  const settled = useCallback(() => pointer.current.moved, []);
  useEffect(() => {
    const p = pointer.current;
    p.moved = false;
    p.x0 = p.x;
    p.y0 = p.y;
  }, [hasEntered, inSpace]);
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const p = pointer.current;
      p.x = e.clientX;
      p.y = e.clientY;
      if (Math.hypot(p.x - p.x0, p.y - p.y0) > STILL_PX) p.moved = true;
    };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerdown", onMove, true);
    return () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerdown", onMove, true);
    };
  }, []);

  // The doors are answered at once, even on a slow line.
  const { prepare } = sound;
  useEffect(() => {
    if (!pictureReady || !hasEntered) return;
    Object.values(DOOR_SOUNDS).flat().forEach(([url]) => prepare(url));
  }, [pictureReady, hasEntered, prepare]);

  // Back in the room: whatever was rolled up or fogged settles again.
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

      <Grain />

      {/* Opened by its address: no glimpse of the room before the space. */}
      {spaces.arriving && (
        <div aria-hidden style={{ position: "fixed", inset: 0, background: "black", zIndex: 9000 }} />
      )}

      {/* ===================== THE OPEN SPACE ===================== */}
      {[spaces.behind, spaces.open].map((it) => it && (
        <SpaceHost
          key={it.key}
          open={it}
          leaving={it === spaces.open && spaces.leaving}
          held={spaces.held}
          reduced={reduced}
          picture={picture}
          onGone={spaces.finish}
          onPass={spaces.pass}
        />
      ))}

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
        <div ref={frameRef} className={styles.frame}>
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
                src="/next/image/carsnew-misted.webp"
                alt="Menu principal"
                fill
                priority
                sizes={HUB_SIZES}
                onLoad={() => setPictureReady(true)}
                style={{ pointerEvents: "none" }}
              />
              {/* The recorder runs: the light behind its little window. */}
              {playing && (
                <svg aria-hidden viewBox="0 0 2127 1619" className={styles.running}>
                  <polygon points="1297,287 1340,277.5 1376,289 1324,299" fill="#c9762a" fillOpacity="0.72" />
                  <circle cx="1331" cy="306" r="4.5" fill="#ff3a22" />
                </svg>
              )}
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
          <div className={styles.near}>
            {hovered && (
              <Image
                src={HOVER_ART[hovered]}
                alt=""
                fill
                sizes={HUB_SIZES}
                priority
                onLoad={onLit}
                className={`${styles.lit} ${closer === hovered ? styles.closer : ""}`}
                data-art={hovered}
                style={{
                  objectFit: "contain",
                  position: "absolute",
                  inset: 0,
                  pointerEvents: "none",
                  zIndex: 10,
                }}
              />
            )}

            {/* The panes of the television, clearer from close by. */}
            {hovered === "tv" && (
              <div
                aria-hidden
                data-art="tv"
                className={`${styles.lit} ${styles.panes} ${closer === "tv" ? styles.closer : ""}`}
              >
                <Image src={HOVER_ART.tv} alt="" fill sizes={HUB_SIZES} loading="eager" style={{ objectFit: "contain" }} />
              </div>
            )}

            {/* The reel of the large recorder: a round piece of its picture. */}
            {hovered === "recorder" && (
              <div aria-hidden style={{ ...PICTURE_BOX, pointerEvents: "none", zIndex: 11 }}>
                <div data-reel className={`${styles.reel} ${playing ? styles.turning : ""}`}>
                  <div className={styles.reelPicture}>
                    <Image src={HOVER_ART.recorder} alt="" fill sizes={HUB_SIZES} loading="eager" />
                  </div>
                </div>
                {playing && (
                  <svg viewBox="0 0 2127 1619" className={styles.running}>
                    <defs>
                      <radialGradient id="reel-light" gradientUnits="userSpaceOnUse" cx="1140" cy="722" r="125">
                        <stop offset="0" stopColor="#ffab4e" stopOpacity="0.62" />
                        <stop offset="0.35" stopColor="#ee8a2c" stopOpacity="0.4" />
                        <stop offset="1" stopColor="#b85c14" stopOpacity="0.1" />
                      </radialGradient>
                      <radialGradient id="lamp-light">
                        <stop offset="0" stopColor="#ff5a3c" stopOpacity="1" />
                        <stop offset="0.24" stopColor="#ff2a14" stopOpacity="0.95" />
                        <stop offset="0.36" stopColor="#ff2a14" stopOpacity="0.3" />
                        <stop offset="1" stopColor="#ff2a14" stopOpacity="0" />
                      </radialGradient>
                    </defs>
                    <polygon points="1089,632 1244,648 1244,797 1086,782" fill="url(#reel-light)" />
                    <circle cx="1139" cy="778" r="17" fill="url(#lamp-light)" />
                  </svg>
                )}
              </div>
            )}
          </div>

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
          <OpeningZones engine={engine} sound={sound} settled={settled} slid={slid} onOpen={openSpace} />

          {/* The card is out: it is touched where it hangs. */}
          {closer === "cv" && (
            <div className={styles.near} style={{ zIndex: 21 }}>
              <div style={{ ...PICTURE_BOX, pointerEvents: "none" }}>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-hidden
                  data-zone="cv"
                  // The drawer keeps the focus. Losing it puts the card away.
                  onMouseDown={(e) => e.preventDefault()}
                  onPointerLeave={(e) => { if (e.pointerType !== "touch") onLeave(); }}
                  onClick={() => fadeOutAndNavigate(CV_URL)}
                  style={{
                    ...CARD_BOX, position: "absolute", pointerEvents: "auto",
                    background: "transparent", border: "none", cursor: "pointer",
                  }}
                />
              </div>
            </div>
          )}

          {/* === HOTZONES === */}
          {ZONES.map((z, i) => {
            // The mouse events a browser makes up after a touch are ignored:
            // they lit an object that nothing then put out.
            const shared = {
              "data-zone": z.id,
              tabIndex: inSpace ? -1 : undefined,
              onPointerEnter: (e: ReactPointerEvent) => {
                if (e.pointerType !== "touch" && settled()) onEnter(z.id);
              },
              onPointerMove: (e: ReactPointerEvent) => {
                if (e.pointerType !== "touch" && hovered !== z.id && settled()) onEnter(z.id);
              },
              onPointerLeave: (e: ReactPointerEvent) => {
                if (e.pointerType !== "touch" && closer !== "cv") onLeave();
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
                    else goTo(z);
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
                  else if (z.target === "recorder") touchRecorder();
                  else goTo(z);
                }}
              />
            );
          })}
        </div>
      </main>
    </>
  );
}
