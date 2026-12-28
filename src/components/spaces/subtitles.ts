/**
 * What is said in a piece, written under the picture: yellow, narrow, in the
 * middle, there and gone without a fade. The lines lie beside the sound, as
 * [from, to, text] in seconds. Without them there is nothing.
 */
type Line = readonly [number, number, string];

/** The black under the picture stays between two lines that are this near. Seconds. */
const NEAR = 5;
const HIGH = "max(13vh,76px)";

export class Subtitles {
  private band = document.createElement("div");
  private text = document.createElement("p");
  private lines: Line[] = [];
  private shown = -1;
  private under = false;

  constructor(private host: HTMLElement, src: string) {
    this.band.dataset.subtitles = "";
    this.band.style.cssText =
      `position:absolute;left:0;right:0;bottom:0;height:${HIGH};background:#000;display:none;` +
      "align-items:center;justify-content:center;pointer-events:none;z-index:5;overflow:hidden";
    // The narrow letters are drawn from the wide ones: not every device has them.
    this.text.style.cssText =
      "margin:0;flex:none;width:112vw;text-align:center;text-wrap:balance;transform:scaleX(.82);color:rgb(248,207,57);" +
      "font:400 clamp(19px,3.9vh,44px)/1.22 Arial,Helvetica,'Liberation Sans',sans-serif";
    this.band.append(this.text);
    host.appendChild(this.band);
    fetch(src)
      .then((r) => (r.ok ? r.json() : []))
      .then((it: Line[]) => { this.lines = it; }, () => {});
  }

  /** Every frame. `at` is where the piece is, or null when it is not heard. */
  update(at: number | null) {
    const now = at === null ? -1 : this.lines.findIndex(([from, to]) => at >= from && at < to);
    const under = at !== null && this.lines.some(([from, to], i) =>
      (at >= from && at < to) || (at >= to && at < (this.lines[i + 1]?.[0] ?? -1) && this.lines[i + 1][0] - to < NEAR));
    if (under !== this.under) {
      this.under = under;
      this.band.style.display = under ? "flex" : "none";
      // What lies at the lower edge makes room.
      this.host.style.setProperty("--band", under ? HIGH : "0px");
    }
    if (now === this.shown) return;
    this.shown = now;
    this.text.textContent = now < 0 ? "" : this.lines[now][2];
  }

  dispose() { this.band.remove(); }
}
