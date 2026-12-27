/**
 * The contract between the hub and the four spaces that open from it.
 *
 * A space is a client component that covers the window (position: fixed,
 * inset: 0), owns its own way out, and is loaded only when it is opened.
 */

export type SpaceId = "floor" | "under" | "cafeteria" | "glass";

export const SPACE_IDS: SpaceId[] = ["floor", "under", "cafeteria", "glass"];

/** Where the hub picture sits in the window, in CSS pixels. */
export type PictureRect = { left: number; top: number; width: number; height: number };

/** How the hub's own ambient bed is heard from where the visitor stands. */
export type RoomTone = {
  /** 0 to 1. The hub plays at 0.8. */
  gain: number;
  /** Everything above this is removed. 20000 is open. */
  lowpass: number;
  /** Everything below this is removed. 20 is open. */
  highpass: number;
};

export type HubAudio = {
  /** The hub's only AudioContext. Never close it, never create another. */
  ctx: AudioContext;
  /**
   * Everything a space plays goes in here, not into ctx.destination. The hub
   * fades it out and disconnects it after onLeave, so nothing outlives a space.
   */
  out: GainNode;
  /** Glides the ambient bed to another tone over `seconds`. */
  setRoom: (tone: Partial<RoomTone>, seconds: number) => void;
  /** Fetches and decodes a file once, then serves it from memory. */
  load: (url: string) => Promise<AudioBuffer>;
};

export type SpaceProps = {
  /** The hub picture's rectangle right now. Call it again after a resize. */
  picture: () => PictureRect;
  audio: HubAudio;
  /**
   * True when the space was opened by its address, without going through the
   * hub picture. There is then no gesture to continue from, and maybe no sound
   * permission yet.
   */
  direct: boolean;
  /** prefers-reduced-motion. No long camera moves, no swinging, no shaking. */
  reduced: boolean;
  /**
   * True while the visitor is still holding the pointer that opened the space.
   * Only the pool uses it: the hold that opens it is the hold that sinks.
   */
  held: boolean;
  /** Turns true when the visitor pressed the browser back button. Leave now. */
  leaving: boolean;
  /** Call once the space has finished its own way out. The hub is under it. */
  onLeave: () => void;
  /**
   * Go straight into another space, without the hub between. This one stays
   * on screen, and is heard, until the other has faded in over it. Call it
   * once, then neither onLeave nor setRoom. `far` is where the other begins.
   */
  onPass: (to: SpaceId, far: number) => void;
  /** Set when one came from another space: 0 is where this one begins, 1 its far end. */
  far?: number;
};
