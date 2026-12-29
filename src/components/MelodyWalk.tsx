"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/** Where the walk ends: the same house, seen from the yard. */
const YARD = "/hub?in=floor&v=room&at=yard";
/** Its pictures, as components/spaces/Room.tsx asks for them. */
const yardPictures = () => {
  const small = Math.min(window.innerWidth, window.innerHeight) < 700 ? "-small" : "";
  return ["night", "lamp", "mask"].map((slot) => `/next/image/spaces/room/yard-${slot}${small}.webp`);
};
/** From the last picture of the walk to the yard. */
const CROSS_MS = 2000;
/** The yard never came. */
const HOLD_MS = 12000;
/** The last picture is there at once, or one does not wait for it. */
const DECODE_MS = 500;
/** The walk has not said that it can be seen: do not stay in the dark. */
const LATE_MS = 12000;

/**
 * The last picture of the walk, dark and in fog, stays in front of everything
 * while the hub loads behind it, and leaves slowly once the yard is drawn. It
 * lies outside of React because the page it belongs to is gone by then.
 * Resolves when it is on the screen.
 */
async function hold(picture: string) {
  const it = document.createElement("img");
  it.alt = "";
  it.src = picture;
  it.setAttribute("aria-hidden", "true");
  it.style.cssText = `position:fixed;inset:0;width:100%;height:100%;max-width:none;z-index:20000;pointer-events:none;background:#050506;transition:opacity ${CROSS_MS}ms ease-in-out`;
  await Promise.race([it.decode().catch(() => {}), new Promise((r) => setTimeout(r, DECODE_MS))]);
  document.body.appendChild(it);

  const since = performance.now();
  let arrived = false;
  let timer: ReturnType<typeof setTimeout>;
  // Back was pressed, or the hub gave up the yard: there is nothing to wait for.
  const drop = () => {
    clearTimeout(timer);
    window.removeEventListener("popstate", drop);
    it.remove();
  };
  const look = () => {
    const here = window.location.pathname + window.location.search === YARD;
    arrived ||= here;
    if (arrived && !here) return drop();
    // Somebody may have to press ENTER first.
    const there = document.querySelector('[data-view="yard"], button[aria-label="Enter"]');
    if (!there && performance.now() - since < HOLD_MS) {
      timer = setTimeout(look, 60);
      return;
    }
    // The yard comes out of its own black first: 200 ms.
    timer = setTimeout(() => {
      it.style.opacity = "0";
      timer = setTimeout(drop, CROSS_MS + 200);
    }, 200);
  };
  window.addEventListener("popstate", drop);
  timer = setTimeout(look, 60);
}

/**
 * Melody, entered through the glass of the television. The walk is one page of
 * its own under /public/melody: it says when it can be seen, when the house is
 * near, and when it is over. It ends before the house the hub stands in.
 */
export function MelodyWalk() {
  const router = useRouter();
  const frame = useRef<HTMLIFrameElement>(null);
  const [seen, setSeen] = useState(false);
  /** Back from the yard, one stands before the house, not at the beginning. */
  const [from, setFrom] = useState<string | null>(null);
  useEffect(() => {
    setFrom(window.history.state?.melodyHouse ? "/melody/index.html?house" : "/melody/index.html");
  }, []);

  useEffect(() => {
    let over = false;
    let gone = false;
    const walk = () => frame.current?.contentWindow as (Window & { melodyLast?: () => string }) | null | undefined;

    const end = async () => {
      over = true;
      try {
        const last = walk()?.melodyLast?.();
        if (last) await hold(last);
      } catch { /* Without it there is a short black. */ }
      if (gone) return;
      window.history.replaceState({ ...window.history.state, melodyHouse: true }, "");
      router.push(YARD);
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
        router.prefetch(YARD);
        yardPictures().forEach((src) => { new Image().src = src; });
      }
      if (e.data === "melody:out") { over = true; router.push("/hub"); }
      if (e.data === "melody:end") void end();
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
        allow="autoplay"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, outline: "none", opacity: seen ? 1 : 0, transition: "opacity 1.6s ease" }}
      />
    </main>
  );
}
