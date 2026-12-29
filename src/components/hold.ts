/** The last picture of a place stays while the next one loads, then leaves. */
const CROSS_MS = 2000;
/** The other place never came. */
const HOLD_MS = 12000;
/** The picture is there at once, or one does not wait for it. */
const DECODE_MS = 500;

/**
 * The last picture of a place, in front of everything while another page loads
 * behind it. It leaves slowly once that page shows itself. It lies outside of
 * React because the page it belongs to is gone by then. Resolves when it is on
 * the screen.
 */
export async function hold(picture: string, address: string, shown: string) {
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
  // Back was pressed, or the other page sent one elsewhere: there is nothing to wait for.
  const drop = () => {
    clearTimeout(timer);
    window.removeEventListener("popstate", drop);
    it.remove();
  };
  const look = () => {
    const here = window.location.pathname + window.location.search === address;
    arrived ||= here;
    if (arrived && !here) return drop();
    // Somebody may have to press ENTER first.
    const there = document.querySelector(`${shown}, button[aria-label="Enter"]`);
    if (!there && performance.now() - since < HOLD_MS) {
      timer = setTimeout(look, 60);
      return;
    }
    // The other place comes out of its own black first: 200 ms.
    timer = setTimeout(() => {
      it.style.opacity = "0";
      timer = setTimeout(drop, CROSS_MS + 200);
    }, 200);
  };
  window.addEventListener("popstate", drop);
  timer = setTimeout(look, 60);
}

/** The house between the hub and the walk. Its entrance and what is before its door belong to the walk, its main room and the field to the hub. */
export const HOUSE = {
  /** Out of the main room, into the entrance. */
  entrance: "/melody?at=entrance",
  /** Before the house, coming from the field. */
  yard: "/melody?at=yard",
  /** Out of the entrance, into the main room. */
  room: "/hub?in=floor&v=room&at=room",
  field: "/hub?in=floor&v=room&at=field",
} as const;

/** One has been through the maze: the room on the right is open, its window is lit. The walk writes it (melody-game, main.js). */
export const mazeDone = () => {
  try { return localStorage.getItem("melody-maze") === "1"; } catch { return false; }
};
