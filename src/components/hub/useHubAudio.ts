"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { HubAudio, RoomTone } from "@/components/spaces/types";

/** How the ambient bed sounds when the visitor is simply in the hub. */
const NORMAL: RoomTone = { gain: 0.8, lowpass: 20000, highpass: 20 };

/** What hovering an object does to the bed. */
const HOVER_LOWPASS = 300;

/** A space's own sounds are gone this long after it closes. */
const OUT_FADE_S = 0.5;
const BACK_TO_NORMAL_S = 1.2;

/**
 * An AudioParam that remembers its own ramp. Reading `param.value` in the
 * middle of a ramp is not reliable in every browser, and a glide that starts
 * from the wrong place clicks.
 */
class Glide {
  private from: number;
  private to: number;
  private start = 0;
  private end = 0;

  constructor(private param: AudioParam, private ctx: AudioContext, value: number) {
    this.from = this.to = value;
    param.setValueAtTime(value, ctx.currentTime);
  }

  private now() {
    const t = this.ctx.currentTime;
    if (t >= this.end || this.end <= this.start) return this.to;
    return this.from + ((this.to - this.from) * (t - this.start)) / (this.end - this.start);
  }

  go(to: number, seconds: number) {
    const t = this.ctx.currentTime;
    const from = this.now();
    this.param.cancelScheduledValues(t);
    this.param.setValueAtTime(from, t);
    if (seconds > 0) this.param.linearRampToValueAtTime(to, t + seconds);
    else this.param.setValueAtTime(to, t);
    this.from = from;
    this.to = to;
    this.start = t;
    this.end = t + Math.max(0, seconds);
  }
}

/**
 * The recorder is as far away as the bed is, and at full level beside it. It
 * is never out of hearing: somebody left it running.
 */
const tapeGain = (room: number) => Math.min(1, 0.1 + (0.9 * room) / NORMAL.gain);

/** The recorder on the desk. It stands in the room, so it is heard from there. */
type Tape = { audio: HTMLAudioElement; glide: { highpass: Glide; lowpass: Glide; gain: Glide } };

type Graph = {
  ctx: AudioContext;
  highpass: BiquadFilterNode;
  lowpass: BiquadFilterNode;
  gain: GainNode;
  glide: { highpass: Glide; lowpass: Glide; gain: Glide };
  tone: RoomTone;
  source: AudioBufferSourceNode | null;
  buffers: Map<string, Promise<AudioBuffer>>;
  tape: Tape | null;
};

/**
 * The hub's sound: ambient source, highpass, lowpass, gain, out. One context
 * for the whole room, handed to the spaces so they never make their own.
 *
 * `entered` is the ENTER gate: nothing plays before it.
 */
export function useHubAudio(entered: boolean) {
  const graph = useRef<Graph | null>(null);
  const ambient = useRef<AudioBuffer | null>(null);
  const [ready, setReady] = useState(false);

  // ---------- BUILD + PRELOAD THE BED ----------
  useEffect(() => {
    const ctx = new AudioContext();
    const highpass = ctx.createBiquadFilter();
    highpass.type = "highpass";
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    const gain = ctx.createGain();
    highpass.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(ctx.destination);

    const g: Graph = {
      ctx, highpass, lowpass, gain,
      glide: {
        highpass: new Glide(highpass.frequency, ctx, NORMAL.highpass),
        lowpass: new Glide(lowpass.frequency, ctx, NORMAL.lowpass),
        gain: new Glide(gain.gain, ctx, 0),
      },
      tone: { ...NORMAL },
      source: null,
      buffers: new Map(),
      tape: null,
    };
    graph.current = g;

    let cancelled = false;
    fetch("/sounds/Ambient.mp3")
      .then((res) => res.arrayBuffer())
      .then((data) => ctx.decodeAudioData(data))
      .then((decoded) => {
        if (cancelled) return;
        ambient.current = decoded;
        setReady(true);
      })
      .catch(() => {});

    // Without this the AudioContext outlives the page: navigating away with
    // the browser back button (rather than through the exit fade, which ramps
    // the gain down) left the ambient loop playing over the next page.
    return () => {
      cancelled = true;
      g.source?.stop();
      g.source = null;
      g.tape?.audio.pause();
      graph.current = null;
      ctx.close().catch(() => {});
    };
  }, []);

  // ---------- START THE BED ONCE WE ARE PAST THE GATE ----------
  // If the context cannot resume yet (a cold load straight to /hub, where no
  // gesture has happened), wait silently for the first click or key rather
  // than putting the ENTER screen back up. A touch only counts as a gesture
  // when the finger lifts, hence the click and the pointerup.
  useEffect(() => {
    if (!entered || !ready) return;
    let cancelled = false;
    const events = ["pointerdown", "pointerup", "click", "keydown"] as const;

    const start = async () => {
      const g = graph.current;
      if (cancelled || !g || g.source) return;
      try {
        if (g.ctx.state === "suspended") await g.ctx.resume();
      } catch { /* needs a gesture; the listeners below will retry */ }
      if (cancelled || g.source || g.ctx.state !== "running" || !ambient.current) return;
      const source = g.ctx.createBufferSource();
      source.buffer = ambient.current;
      source.loop = true;
      source.connect(g.highpass);
      source.start();
      g.source = source;
      g.glide.gain.go(g.tone.gain, 1);
      detach();
    };
    const detach = () => events.forEach((e) => window.removeEventListener(e, start));

    start();
    events.forEach((e) => window.addEventListener(e, start));
    return () => { cancelled = true; detach(); };
  }, [entered, ready]);

  // ---------- WHAT THE HUB AND THE SPACES CAN DO WITH IT ----------
  const actions = useMemo(() => {
    const setRoom = (tone: Partial<RoomTone>, seconds: number) => {
      const g = graph.current;
      if (!g) return;
      g.tone = { ...g.tone, ...tone };
      if (tone.lowpass !== undefined) g.glide.lowpass.go(tone.lowpass, seconds);
      if (tone.highpass !== undefined) g.glide.highpass.go(tone.highpass, seconds);
      // Before the bed has started, its first fade in will use the new gain.
      if (tone.gain !== undefined && g.source) g.glide.gain.go(tone.gain, seconds);
      const tape = g.tape?.glide;
      if (tone.lowpass !== undefined) tape?.lowpass.go(tone.lowpass, seconds);
      if (tone.highpass !== undefined) tape?.highpass.go(tone.highpass, seconds);
      if (tone.gain !== undefined) tape?.gain.go(tapeGain(tone.gain), seconds);
    };

    const load = (url: string): Promise<AudioBuffer> => {
      const g = graph.current;
      if (!g) return Promise.reject(new Error("The hub is closed"));
      const known = g.buffers.get(url);
      if (known) return known;
      const loading = fetch(url)
        .then((res) => {
          if (!res.ok) throw new Error(`${url}: ${res.status}`);
          return res.arrayBuffer();
        })
        .then((data) => g.ctx.decodeAudioData(data));
      g.buffers.set(url, loading);
      loading.catch(() => g.buffers.delete(url));
      return loading;
    };

    return {
      /** Hovering an object pushes the room behind a wall. */
      muffle: (on: boolean) => {
        const g = graph.current;
        g?.glide.lowpass.go(on ? HOVER_LOWPASS : g.tone.lowpass, on ? 0.2 : 0.4);
      },
      fadeOut: (seconds: number) => {
        graph.current?.glide.gain.go(0, seconds);
        graph.current?.tape?.glide.gain.go(0, seconds);
      },

      /** Fetched early, so that a touch is answered at once. */
      prepare: (url: string) => { load(url).catch(() => {}); },
      /** One short sound of the room itself. Too late, it is not played. */
      strike: (url: string, volume: number) => {
        const g = graph.current;
        if (!g || g.ctx.state === "closed") return;
        const asked = performance.now();
        load(url).then((buffer) => {
          if (g.ctx.state !== "running" || performance.now() - asked > 350) return;
          const source = g.ctx.createBufferSource();
          const gain = g.ctx.createGain();
          source.buffer = buffer;
          gain.gain.value = volume;
          source.connect(gain).connect(g.ctx.destination);
          source.start();
        }, () => { /* silence is fine */ });
      },

      /** The recorder's own player, always the same one. */
      tape: (): HTMLAudioElement | null => {
        const g = graph.current;
        if (!g) return null;
        if (g.tape) return g.tape.audio;
        const { ctx, tone } = g;
        const audio = new Audio();
        const highpass = ctx.createBiquadFilter();
        const lowpass = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        highpass.type = "highpass";
        lowpass.type = "lowpass";
        ctx.createMediaElementSource(audio).connect(highpass).connect(lowpass).connect(gain).connect(ctx.destination);
        g.tape = {
          audio,
          glide: {
            highpass: new Glide(highpass.frequency, ctx, tone.highpass),
            lowpass: new Glide(lowpass.frequency, ctx, tone.lowpass),
            gain: new Glide(gain.gain, ctx, tapeGain(tone.gain)),
          },
        };
        return audio;
      },
      /** Undoes fadeOut, for a page that comes back from the browser's cache. */
      fadeIn: (seconds: number) => {
        const g = graph.current;
        if (g?.source) g.glide.gain.go(g.tone.gain, seconds);
        g?.tape?.glide.gain.go(tapeGain(g.tone.gain), seconds);
      },

      /** A fresh output for a space, and the way to give it back. */
      openRoom: (): { audio: HubAudio; close: (handOver?: boolean) => void } | null => {
        const g = graph.current;
        if (!g) return null;
        const out = g.ctx.createGain();
        out.connect(g.ctx.destination);
        let alive = true;
        return {
          audio: {
            ctx: g.ctx,
            out,
            setRoom: (tone, seconds) => { if (alive) setRoom(tone, seconds); },
            load,
          },
          /** Handed over to another space, which already has the bed as it wants it. */
          close: (handOver) => {
            if (!alive) return;
            alive = false;
            if (!handOver) setRoom(NORMAL, BACK_TO_NORMAL_S);
            const t = g.ctx.currentTime;
            const from = out.gain.value;
            out.gain.cancelScheduledValues(t);
            out.gain.setValueAtTime(from, t);
            out.gain.linearRampToValueAtTime(0, t + OUT_FADE_S);
            setTimeout(() => out.disconnect(), OUT_FADE_S * 1000 + 100);
          },
        };
      },
    };
  }, []);

  return { ready, ...actions };
}

export type HubSound = ReturnType<typeof useHubAudio>;
