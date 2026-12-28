import type { ComponentType } from "react";
import { version } from "./version";
import { SPACE_IDS, type SpaceId, type SpaceProps } from "@/components/spaces/types";

type SpaceModule = { default: ComponentType<SpaceProps> };

/**
 * The spaces that exist. To enable one, add its line. A space missing from
 * here is not reachable at all: its opening does not move, does not react, and
 * its address is ignored.
 */
const LOADERS: Partial<Record<SpaceId, () => Promise<SpaceModule>>> = {
  // Three versions, to compare: the room (the one visitors get), /hub?v=flat, and /hub?v=edge, the brass edge.
  floor: () => {
    if (version() === "room") return import("@/components/spaces/Room");
    if (version() === "flat") return import("@/components/spaces/Floor");
    return import("@/components/spaces/FloorSnow");
  },
  cafeteria: () => (version() === "room" ? import("@/components/spaces/CafeteriaOnFoot") : import("@/components/spaces/Cafeteria")),
  glass: () => import("@/components/spaces/Glass"),
};

export const ENABLED_SPACES: ReadonlySet<SpaceId> = new Set(
  SPACE_IDS.filter((id) => LOADERS[id])
);

/** Things that only answer the hand: they move under it, and nothing opens. */
export const ONLY_MOVES: ReadonlySet<SpaceId> = new Set<SpaceId>(["under"]);

/** Everything in the picture that moves. */
export const MOVING: ReadonlySet<SpaceId> = new Set([...ENABLED_SPACES, ...ONLY_MOVES]);

/** Never wait longer than this for a space's code. */
const LOAD_TIMEOUT_MS = 15000;

const cache = new Map<string, Promise<ComponentType<SpaceProps>>>();

/**
 * Fetches a space's code once. Also used to warm it, on hover or on the first
 * touch. A failure is forgotten, so the next attempt really tries again.
 */
export function loadSpace(id: SpaceId): Promise<ComponentType<SpaceProps>> {
  const key = `${id} ${version()}`;
  const known = cache.get(key);
  if (known) return known;
  const loader = LOADERS[id];
  if (!loader) return Promise.reject(new Error(`No space called ${id}`));

  let timer: ReturnType<typeof setTimeout> | undefined;
  const loading = Promise.race([
    loader().then((m) => m.default),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${id} took too long`)), LOAD_TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timer));

  cache.set(key, loading);
  loading.catch(() => cache.delete(key));
  return loading;
}

export const warmSpace = (id: SpaceId) => {
  if (ENABLED_SPACES.has(id)) loadSpace(id).catch(() => {});
};

/** Reads ?in=, ignoring anything that is not a space we have. */
export const parseSpace = (value: string | null): SpaceId | null =>
  value && ENABLED_SPACES.has(value as SpaceId) ? (value as SpaceId) : null;
