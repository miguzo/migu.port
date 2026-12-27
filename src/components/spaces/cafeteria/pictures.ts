/** The pictures of the room, and which of its variants this visit gets. */
import { EYES, SIGN, type Eyes, type Frame, type V3 } from "./plan";
import type { Stops } from "./stop";

const ART = "/next/image/spaces/cafeteria/";
/** The way from the table to the last window. */
export const WALK = `${ART}walk/`;
const KEY = "cafeteria";

export function sheet(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/** Written by the script that packs the pictures. */
type Listed = {
  variants: number[];
  eyes: Eyes;
  exit: V3;
  slit: number;
  /** Without it one stays at the table. */
  stops?: Stops;
};
export type Room = Omit<Listed, "variants"> & { variant: number };
const PLAIN: Listed = { variants: [0], eyes: EYES, exit: SIGN, slit: 0.36 };
export const UNSEEN: Room = { variant: 0, eyes: EYES, exit: SIGN, slit: PLAIN.slit };

/** Any variant but the last one seen here. */
function choose(variants: number[]) {
  let last = -1;
  try { last = Number(localStorage.getItem(KEY) ?? -1); } catch { /* not allowed to remember */ }
  const others = variants.filter((v) => v !== last);
  const from = others.length ? others : variants;
  const variant = from[Math.floor(Math.random() * from.length)] ?? 0;
  try { localStorage.setItem(KEY, String(variant)); } catch { /* fine */ }
  return variant;
}

export async function findRoom(): Promise<Room> {
  let listed = PLAIN;
  try {
    const res = await fetch(`${ART}room.json`);
    if (res.ok) listed = { ...PLAIN, ...((await res.json()) as Partial<Listed>) };
  } catch { /* the first one, then */ }
  const { variants, eyes, exit, slit, stops } = listed;
  return { variant: choose(variants), eyes, exit, slit, stops };
}

function image(name: string) {
  const img = new Image();
  img.decoding = "async";
  img.src = `${ART}${name}.webp`;
  return img.decode().then(() => img);
}

export const loadSlit = () => image("slit");
/** From the hole, flat. */
export const loadView = (v: number, f: Frame) => image(`${v}-view${f.suffix}`);
/** From the table, all around. */
export const loadRound = (v: number, f: Frame) => image(`${v}-round${f.suffix}`);

/** From the last window, all around, with the lamps and without. */
export const loadPane = (v: number, f: Frame, dark: boolean) => image(`${v}-pane${dark ? "-dark" : ""}${f.suffix}`);

export type Film = { video: HTMLVideoElement; drop: () => void };

/** From one to the other. Whole before it starts, so that it never stalls. */
export async function loadFilm(v: number, f: Frame, signal: AbortSignal): Promise<Film> {
  const res = await fetch(`${ART}${v}-sit${f.suffix}.mp4`, { signal });
  if (!res.ok) throw new Error(`film: ${res.status}`);
  const url = URL.createObjectURL(await res.blob());
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.disableRemotePlayback = true;
  video.src = url;
  video.load();
  return {
    video,
    drop: () => {
      video.pause();
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    },
  };
}
