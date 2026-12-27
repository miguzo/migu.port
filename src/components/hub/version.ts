/** What &v= asks for: versions of a place, to compare. */
export const version = () => new URLSearchParams(window.location.search).get("v") ?? "";

/**
 * The version in which the places are one ground: the hub on the floor of a
 * room, a door to the field, and the cafeteria across it, entered by its door.
 */
export const onFoot = () => version() === "room";

/** How many entries of ours are behind this one. */
export const depth = () => (window.history.state as { steps?: number } | null)?.steps ?? 0;
