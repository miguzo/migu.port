import type { SpaceId } from "@/components/spaces/types";

type Strike = readonly [url: string, volume: number];
const DIR = "/sounds/spaces/";

/**
 * What each opening is made of: a hand passing over it, and a hand on it.
 * The brass, the water, the glass, the paper on the wall.
 */
export const DOOR_SOUNDS: Record<SpaceId, readonly [Strike, Strike]> = {
  floor: [[`${DIR}floor/cord-off.mp3`, 0.12], [`${DIR}floor-snow/wood.mp3`, 1.8]],
  under: [[`${DIR}glass/drop.mp3`, 0.18], [`${DIR}glass/drop.mp3`, 0.6]],
  glass: [[`${DIR}glass/finger-end-2.mp3`, 0.14], [`${DIR}glass/finger-end-1.mp3`, 0.5]],
  cafeteria: [[`${DIR}cafeteria/paper-back.mp3`, 0.12], [`${DIR}cafeteria/paper-tear.mp3`, 0.6]],
};
