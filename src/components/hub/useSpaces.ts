"use client";
import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import type { HubAudio, SpaceId, SpaceProps } from "@/components/spaces/types";
import { loadSpace, parseSpace, warmSpace } from "./registry";
import { depth, onFoot } from "./version";
import type { HubSound } from "./useHubAudio";

/** Spaces animate out of the hub picture first, so it stays alive that long. */
const COVERED_AFTER_MS = 1500;

/** From one space into another, the first stays this long under the second. */
const PASS_MS = 1500;
/** A space that never says it has left is taken away. */
const LEAVE_LIMIT_MS = 8000;

type Open = {
  key: number;
  id: SpaceId;
  Space: ComponentType<SpaceProps>;
  audio: HubAudio;
  close: (handOver?: boolean) => void;
  direct: boolean;
  /** Where it begins, for a visitor who comes from another space. */
  far?: number;
};

/** The pointer still down on the opening, for a space entered by holding. */
export type HeldPointer = { id: number; touch: boolean };

/**
 * The press that opened a space by being held ends inside it. The click the
 * browser makes of it was never meant for anything there.
 */
function swallowClick() {
  const stop = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
    done();
  };
  const done = () => window.removeEventListener("click", stop, true);
  window.addEventListener("click", stop, true);
  setTimeout(done, 100);
}

/** The address of a space, or of the hub. A version asked for with &v= stays asked for. */
function addressOf(id?: SpaceId) {
  const v = new URLSearchParams(window.location.search).get("v");
  const query = new URLSearchParams({ ...(id && { in: id }), ...(v && { v }) }).toString();
  return window.location.pathname + (query && `?${query}`);
}

const addressed = () => parseSpace(new URLSearchParams(window.location.search).get("in"));

/** The part of the Navigation API we read. Not in every browser yet. */
type NavigationLike = {
  currentEntry?: { index: number } | null;
  entries: () => { url: string | null; sameDocument: boolean }[];
};

/**
 * Is the entry before this one the hub itself, in this very document? Then
 * leaving a space is a step back. Otherwise it was opened by its address and
 * the entry is rewritten in place.
 */
function hubIsBehind(pushed: boolean) {
  const navigation = (window as unknown as { navigation?: NavigationLike }).navigation;
  const index = navigation?.currentEntry?.index;
  if (!navigation || index === undefined) return pushed;
  const before = index > 0 ? navigation.entries()[index - 1] : undefined;
  if (!before?.url || !before.sameDocument) return false;
  const url = new URL(before.url);
  return url.pathname === window.location.pathname && !parseSpace(url.searchParams.get("in"));
}

/**
 * Which space is open, and its place in the browser history.
 *
 * The address is read from window.location rather than useSearchParams: the
 * latter arrives a render late, and a quick back during that render would be
 * missed. It also keeps the hub in the prerendered HTML.
 */
export function useSpaces({ entered, sound }: { entered: boolean; sound: HubSound }) {
  const [open, setOpen] = useState<Open | null>(null);
  /** The space one has just walked out of, still under the new one. */
  const [behind, setBehind] = useState<Open | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [held, setHeld] = useState(false);
  const [covered, setCovered] = useState(false);
  /** Opened by address, not on screen yet. Cold: the hub must not flash first. */
  const [arriving, setArriving] = useState<{ id: SpaceId; cold: boolean } | null>(null);

  const current = useRef<Open | null>(null);
  const isLeaving = useRef(false);
  const pushed = useRef(false);
  /** A space being fetched, or a step back that has not landed yet. */
  const busy = useRef(false);
  /** The hub itself is on its way out. */
  const closed = useRef(false);
  const count = useRef(0);
  const { openRoom } = sound;

  const show = useCallback((id: SpaceId, Space: ComponentType<SpaceProps>, direct: boolean, far?: number) => {
    const room = openRoom();
    if (!room) return false;
    const next: Open = { key: ++count.current, id, Space, direct, far, audio: room.audio, close: room.close };
    current.current = next;
    isLeaving.current = false;
    setLeaving(false);
    setOpen(next);
    return true;
  }, [openRoom]);

  /** From an opening in the picture. Resolves false if it did not open. */
  const enter = useCallback(async (id: SpaceId, pointer?: HeldPointer): Promise<boolean> => {
    if (busy.current || current.current || closed.current) return false;
    // On foot there is one door to it, and it is not in the wall.
    if (id === "cafeteria" && onFoot()) return false;
    busy.current = true;
    let detach = () => {};
    let down = pointer !== undefined;
    let mine: Open | null = null;
    const push = () => {
      if (!mine || current.current !== mine || isLeaving.current) return;
      window.history.pushState(null, "", addressOf(id));
      pushed.current = true;
    };
    if (pointer) {
      setHeld(true);
      const up = (e: PointerEvent) => {
        if (e.pointerId !== pointer.id) return;
        down = false;
        setHeld(false);
        detach();
        swallowClick();
        if (pointer.touch) push();
      };
      detach = () => {
        window.removeEventListener("pointerup", up, true);
        window.removeEventListener("pointercancel", up, true);
      };
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", up, true);
    } else {
      setHeld(false);
    }
    try {
      const Space = await loadSpace(id);
      if (closed.current || !show(id, Space, false)) throw new Error("The hub is closed");
      mine = current.current;
      // Browsers only count a touch as a gesture once the finger lifts, and an
      // entry added without a gesture makes the back button jump over the hub.
      if (!(down && pointer?.touch)) push();
      return true;
    } catch {
      detach();
      setHeld(false);
      return false;
    } finally {
      busy.current = false;
    }
  }, [show]);

  /**
   * Out of one space and into another. The address follows, back is the hub.
   * On foot, back is the place one comes from, so it gets an entry of its own.
   */
  const pass = useCallback(async (key: number, id: SpaceId, far: number, followed = false) => {
    const was = current.current;
    if (!was || was.key !== key || isLeaving.current) return;
    try {
      const Space = await loadSpace(id);
      if (closed.current || current.current !== was || isLeaving.current) return;
      setBehind(was);
      if (!show(id, Space, false, far)) return;
      if (!followed) {
        if (onFoot()) window.history.pushState({ steps: depth() + 1 }, "", addressOf(id) + (id === "floor" ? "&at=yard" : ""));
        else window.history.replaceState(null, "", addressOf(id));
      }
      setTimeout(() => {
        was.close(true);
        setBehind((it) => (it === was ? null : it));
      }, PASS_MS);
    } catch {
      // It cannot be reached. The way home is the hub.
      if (current.current === was) finishNow.current(key);
    }
  }, [show]);

  const passNow = useRef(pass);
  useEffect(() => { passNow.current = pass; });

  /** The space is gone: put the hub, its sound and the history back. */
  const finish = useCallback((key: number) => {
    const was = current.current;
    if (!was || was.key !== key) return;
    const byBrowser = isLeaving.current;
    current.current = null;
    isLeaving.current = false;
    was.close();
    setOpen(null);
    setLeaving(false);
    setHeld(false);

    const here = addressed();
    if (byBrowser) {
      // Forward was pressed while it was leaving, or another space was asked.
      if (here) setArriving({ id: here, cold: false });
      else pushed.current = false;
      return;
    }
    if (!here) return;
    if (hubIsBehind(pushed.current)) {
      busy.current = true;
      const landed = () => {
        busy.current = false;
        window.removeEventListener("popstate", landed);
      };
      window.addEventListener("popstate", landed);
      setTimeout(landed, 600);
      window.history.back();
    } else {
      window.history.replaceState(null, "", addressOf());
    }
    pushed.current = false;
  }, []);

  const finishNow = useRef(finish);
  useEffect(() => { finishNow.current = finish; });

  // ---------- THE ADDRESS ----------
  useEffect(() => {
    closed.current = false;
    const read = (cold: boolean) => {
      const id = addressed();
      const now = current.current;
      if (now) {
        if (id && id !== now.id && onFoot()) {
          // Back or forward between two places. The hub is not on the way.
          void passNow.current(now.key, id, 0, true);
        } else if (id !== now.id) {
          isLeaving.current = true;
          setLeaving(true);
        }
      } else {
        setArriving(id && { id, cold });
        if (id) warmSpace(id);
      }
    };
    read(true);
    const onPopState = () => read(false);
    window.addEventListener("popstate", onPopState);
    return () => {
      closed.current = true;
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  // Opened by address. It waits for the gate, so that its beginning is seen.
  useEffect(() => {
    if (!arriving || !entered) return;
    let cancelled = false;
    loadSpace(arriving.id)
      .then((Space) => {
        if (cancelled || current.current) return;
        if (!show(arriving.id, Space, true)) throw new Error("No sound");
        setArriving(null);
      })
      .catch(() => {
        if (cancelled) return;
        // Back to the room, and an address that tells the truth.
        window.history.replaceState(null, "", addressOf());
        setArriving(null);
      });
    return () => { cancelled = true; };
  }, [arriving, entered, show]);

  // ---------- WHAT THE HUB DOES MEANWHILE ----------
  useEffect(() => {
    if (!open || leaving) {
      setCovered(false);
      return;
    }
    const timer = setTimeout(() => setCovered(true), COVERED_AFTER_MS);
    return () => clearTimeout(timer);
  }, [open, leaving]);

  useEffect(() => {
    if (!open || !leaving) return;
    const timer = setTimeout(() => finish(open.key), LEAVE_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [open, leaving, finish]);

  /** Once the hub has started fading to another page, nothing opens. */
  const block = useCallback((on: boolean) => { closed.current = on; }, []);

  return { open, behind, leaving, held, covered, arriving: arriving?.cold ?? false, enter, pass, finish, block };
}

export type OpenSpace = Open;
