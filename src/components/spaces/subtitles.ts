/**
 * What is said in a piece, written low on the picture: yellow, narrow, in the
 * middle, there and gone without a fade. The lines lie beside the sound, as
 * [from, to, text] in seconds. Without them there is nothing.
 */
type Line = readonly [number, number, string];

export class Subtitles {
  private text = document.createElement("p");
  private lines: Line[] = [];
  private shown = -1;

  constructor(host: HTMLElement, src: string) {
    this.text.dataset.subtitles = "";
    // The narrow letters are drawn from the wide ones: not every device has them.
    // The thin dark edge keeps them apart from a white table or a lit window.
    this.text.style.cssText =
      "position:absolute;left:-6vw;bottom:calc(max(6.5vh,38px) + env(safe-area-inset-bottom));width:112vw;margin:0;" +
      "text-align:center;text-wrap:balance;transform:translateY(50%) scaleX(.82);pointer-events:none;z-index:5;" +
      "color:rgb(248,207,57);font:400 clamp(19px,3.9vh,44px)/1.22 Arial,Helvetica,'Liberation Sans',sans-serif;" +
      "text-shadow:0 0 2px rgba(0,0,0,.95),0 0 3px rgba(0,0,0,.8),0 1px 10px rgba(0,0,0,.6)";
    host.appendChild(this.text);
    fetch(src)
      .then((r) => (r.ok ? r.json() : []))
      .then((it: Line[]) => { this.lines = it; }, () => {});
  }

  /** Every frame. `at` is where the piece is, or null when it is not heard. */
  update(at: number | null) {
    const now = at === null ? -1 : this.lines.findIndex(([from, to]) => at >= from && at < to);
    if (now === this.shown) return;
    this.shown = now;
    this.text.textContent = now < 0 ? "" : this.lines[now][2];
  }

  dispose() { this.text.remove(); }
}
