"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { HOUSE, hold } from "./hold";

/** Without WebGL there is no walk: the same house, as the hub has it. */
const YARD = "/hub?in=floor&v=room&at=yard";
/** The pictures of the main room, as components/spaces/Room.tsx asks for them. */
const roomPictures = () => {
  const small = Math.min(window.innerWidth, window.innerHeight) < 700 ? "-small" : "";
  return ["night", "lamp", "body", "mask"].map((slot) => `/next/image/spaces/room/kneel-${slot}${small}.webp`);
};
/** The walk has not said that it can be seen: do not stay in the dark. */
const LATE_MS = 12000;

/**
 * Melody, entered through the glass of the television. The walk is one page of
 * its own under /public/melody: it says when it can be seen, when the house is
 * near, and when one goes into the main room, where the hub stands, or out to
 * the field. From there one comes back into the entrance, or before the house.
 */
export function MelodyWalk() {
  const router = useRouter();
  const frame = useRef<HTMLIFrameElement>(null);
  const [seen, setSeen] = useState(false);
  const [from, setFrom] = useState<string | null>(null);
  /** Before the house the picture is the one the hub has just shown: no black. */
  const [same, setSame] = useState(false);
  useEffect(() => {
    const at = new URLSearchParams(window.location.search).get("at");
    setSame(at === "yard");
    setFrom("/melody/index.html" + (at === "entrance" ? "?hall" : at === "yard" ? "?house" : ""));
  }, []);

  useEffect(() => {
    let over = false;
    let gone = false;
    const walk = () => frame.current?.contentWindow as (Window & { melodyLast?: () => string; __m?: { mode: string } }) | null | undefined;

    const end = async (to: "room" | "field") => {
      over = true;
      const inside = walk()?.__m?.mode === "maze";
      try {
        const last = walk()?.melodyLast?.();
        if (last) await hold(last, HOUSE[to], `[data-view="${to === "room" ? "kneel" : "field"}"]`);
      } catch { /* Without it there is a short black. */ }
      if (gone) return;
      // Back is the entrance one came out of, not the beginning of the walk.
      window.history.replaceState(window.history.state, "", inside ? HOUSE.entrance : HOUSE.yard);
      router.push(HOUSE[to]);
    };
    const hear = (e: MessageEvent) => {
      if (over || e.origin !== window.location.origin || e.source !== walk()) return;
      if (e.data === "melody:ready") {
        setSeen(true);
        clearInterval(broken);
        // The keys belong to the walk, unless somebody is on the way out.
        if (!document.activeElement || document.activeElement === document.body) frame.current?.focus();
      }
      if (e.data === "melody:near") {
        router.prefetch(HOUSE.room);
        roomPictures().forEach((src) => { new Image().src = src; });
      }
      if (e.data === "melody:out") { over = true; router.push("/hub"); }
      if (e.data === "melody:room") void end("room");
      if (e.data === "melody:field") void end("field");
    };
    // Inside the walk, Escape is heard by the walk itself.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || over) return;
      over = true;
      router.push("/hub");
    };
    window.addEventListener("message", hear);
    window.addEventListener("keydown", onKey);
    const late = setTimeout(() => setSeen(true), LATE_MS);
    // Without WebGL, or without its pictures, there is no walk: one is there already.
    const broken = setInterval(() => {
      if (over || !walk()?.document.body?.classList.contains("none")) return;
      over = true;
      clearInterval(broken);
      router.replace(YARD);
    }, 400);
    return () => {
      gone = true;
      window.removeEventListener("message", hear);
      window.removeEventListener("keydown", onKey);
      clearTimeout(late);
      clearInterval(broken);
    };
  }, [router]);

  return (
    <main style={{ position: "fixed", inset: 0, background: "#000" }}>
      <iframe
        ref={frame}
        src={from ?? undefined}
        title="Melody"
        data-walk={seen ? "" : undefined}
        allow="autoplay"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, outline: "none", opacity: seen ? 1 : 0, transition: same ? "none" : "opacity 1.6s ease" }}
      />
    </main>
  );
}
