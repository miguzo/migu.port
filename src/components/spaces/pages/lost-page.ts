/**
 * One bends over a sheet that lies somewhere. It covers the place one is in, a
 * cut in and a cut out, and takes care of the way back by itself: a touch,
 * Escape and the browser's back all put one where one was.
 *
 *   const lost = new LostPages(root, reduced);
 *   lost.open(SURFACES.aisle, pageAt("aisle"));   // on a touch
 *   lost.isOpen                                   // is one bent over it?
 *   lost.dispose();
 */
import { cover, Film, HEAD, Program } from "../film";
import { inkOf, type Corner, type Surface } from "./surfaces";
import { depth } from "@/components/hub/version";

const FRAG = `${HEAD}
uniform sampler2D uOn,uInk; uniform vec2 uRes,uShift; uniform float uSize; uniform mat3 uTo;
void main(){
  vec2 t=(gl_FragCoord.xy-.5*uRes)/uSize*vec2(1.,-1.); vec2 u=.5+t+uShift;
  vec3 c=texture(uOn,u).rgb; vec3 p=uTo*vec3(u,1.); vec2 q=p.xy/p.z;
  if(q.x>0.&&q.y>0.&&q.x<1.&&q.y<1.) c*=mix(vec3(1.),vec3(.016,.018,.026),texture(uInk,q).r);
  o=vec4(c,1.);
}`;
const CUT_MS = [70, 330, 90] as const;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** From the picture to the sheet in it, column by column, as WebGL wants it. */
export function toSheet([a, b, c, d]: readonly [Corner, Corner, Corner, Corner]): number[] {
  // The square goes to the four corners. Then the other way round.
  const sx = a[0] - b[0] + c[0] - d[0];
  const sy = a[1] - b[1] + c[1] - d[1];
  const [x1, y1, x2, y2] = [b[0] - c[0], b[1] - c[1], d[0] - c[0], d[1] - c[1]];
  const k = x1 * y2 - x2 * y1;
  const g = (sx * y2 - x2 * sy) / k;
  const h = (x1 * sy - sx * y1) / k;
  const m = [b[0] - a[0] + g * b[0], d[0] - a[0] + h * d[0], a[0], b[1] - a[1] + g * b[1], d[1] - a[1] + h * d[1], a[1], g, h, 1];
  const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = m;
  const i = [
    m4 * m8 - m5 * m7, m2 * m7 - m1 * m8, m1 * m5 - m2 * m4,
    m5 * m6 - m3 * m8, m0 * m8 - m2 * m6, m2 * m3 - m0 * m5,
    m3 * m7 - m4 * m6, m1 * m6 - m0 * m7, m0 * m4 - m1 * m3,
  ];
  return [i[0], i[3], i[6], i[1], i[4], i[7], i[2], i[5], i[8]];
}

const picture = async (src: string) => {
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  await img.decode();
  return img;
};

export class LostPages {
  private cv = document.createElement("canvas");
  private gl: WebGL2RenderingContext | null = null;
  private it!: Program;
  private film!: Film;
  private pictures: WebGLTexture[] = [];
  private raf = 0;
  private asked = 0;
  private since = 0;
  /** Since when one gets up again. */
  private up = 0;
  private lean = { x: 0, y: 0, tx: 0, ty: 0 };
  private at = "";

  constructor(private host: HTMLElement, private reduced: boolean) {
    this.cv.setAttribute("aria-hidden", "true");
    this.cv.dataset.lost = "";
    this.cv.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:none;cursor:pointer;touch-action:none;z-index:3";
    this.cv.addEventListener("pointerdown", this.hush);
    this.cv.addEventListener("pointerup", this.touched);
    host.appendChild(this.cv);
  }

  get isOpen() { return this.at !== ""; }

  private hush = (e: Event) => e.stopPropagation();
  private touched = (e: PointerEvent) => {
    e.stopPropagation();
    if (e.button === 0 && performance.now() - this.since > 500) this.back();
  };
  private key = (e: KeyboardEvent) => {
    if (e.key !== "Escape" && e.key !== "Enter" && e.key !== " ") return;
    e.stopImmediatePropagation();
    e.preventDefault();
    this.back();
  };
  private move = (e: PointerEvent) => {
    this.lean.tx = (e.clientX / window.innerWidth) * 2 - 1;
    this.lean.ty = (e.clientY / window.innerHeight) * 2 - 1;
  };
  private popped = () => {
    if (new URLSearchParams(window.location.search).get("page") === null) this.close();
  };
  private back() {
    if (this.up) return;
    if (new URLSearchParams(window.location.search).get("page") !== null) window.history.back();
    else this.close();
  }

  private start() {
    if (this.gl) return true;
    const gl = this.cv.getContext("webgl2", { alpha: false, antialias: false });
    if (!gl) return false;
    this.gl = gl;
    cover(gl);
    this.it = new Program(gl, FRAG);
    this.film = new Film(gl);
    gl.useProgram(this.it.it);
    gl.uniform1i(this.it.u("uOn"), 0);
    gl.uniform1i(this.it.u("uInk"), 1);
    this.pictures = [gl.createTexture()!, gl.createTexture()!];
    return true;
  }

  private put(which: 0 | 1, image: HTMLImageElement) {
    const gl = this.gl!;
    gl.activeTexture(gl.TEXTURE0 + which);
    gl.bindTexture(gl.TEXTURE_2D, this.pictures[which]);
    // The ink is an amount, not a colour.
    gl.texImage2D(gl.TEXTURE_2D, 0, which ? gl.RGBA8 : gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  open(surface: Surface, page: number) {
    if (this.isOpen || !this.start()) return;
    this.at = surface.picture;
    const mine = ++this.asked;
    const query = new URLSearchParams(window.location.search);
    query.set("page", String(page));
    window.history.pushState({ steps: depth() + 1 }, "", `${window.location.pathname}?${query}`);
    window.addEventListener("popstate", this.popped);
    window.addEventListener("keydown", this.key, true);
    window.addEventListener("pointermove", this.move);
    this.up = 0;
    this.since = performance.now();
    this.lean = { x: 0, y: 0, tx: 0, ty: 0 };
    let ready = false;
    let shown = 0;
    Promise.all([picture(surface.picture), picture(inkOf(page))]).then(([on, ink]) => {
      if (mine !== this.asked || !this.isOpen) return;
      this.put(0, on);
      this.put(1, ink);
      ready = true;
    }, () => { if (mine === this.asked) this.back(); });

    const { gl, it, film, cv, lean } = { gl: this.gl!, it: this.it, film: this.film, cv: this.cv, lean: this.lean };
    const to = toSheet(surface.corners);
    cv.style.display = "block";
    cv.style.opacity = "0";
    let last = performance.now();
    const tick = (now: number) => {
      this.raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const [shut, hold, wide] = CUT_MS;
      const t = now - this.since;
      if (this.up) {
        const s = now - this.up;
        cv.style.opacity = String(s < hold ? 1 : clamp(1 - (s - hold) / wide, 0, 1));
        if (s > hold + wide) { this.gone(); return; }
      } else cv.style.opacity = String(clamp(t / shut, 0, 1));
      if (ready && !shown && t > hold) shown = now;
      const light = this.up ? clamp(1 - (now - this.up) / shut, 0, 1) : shown ? clamp((now - shown) / wide, 0, 1) : 0;
      lean.x += (lean.tx - lean.x) * (1 - Math.exp(-dt / 0.5));
      lean.y += (lean.ty - lean.y) * (1 - Math.exp(-dt / 0.5));
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      const breath = this.reduced ? 0 : 0.0011 * Math.sin((now / 1000) * ((2 * Math.PI * 14) / 60));
      // The whole sheet, and as much of what is around it as there is.
      const { w, h, x, y } = sheetIn(surface);
      const size = Math.max(vw, vh, Math.min((vw * 0.94) / w, (vh * 0.94) / h)) * 1.04;
      const spare = { x: Math.max(0, 0.5 - vw / 2 / size), y: Math.max(0, 0.5 - vh / 2 / size) };
      const look = (mid: number, far: number, l: number) => clamp(mid - 0.5 + l * 0.03, -far, far);
      film.open(Math.round(vw * dpr), Math.round(vh * dpr));
      gl.useProgram(it.it);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.pictures[0]);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.pictures[1]);
      gl.uniform2f(it.u("uRes"), gl.canvas.width, gl.canvas.height);
      gl.uniform2f(it.u("uShift"), look(x, spare.x, lean.x), look(y, spare.y, lean.y + breath * 30));
      gl.uniform1f(it.u("uSize"), size * dpr);
      gl.uniformMatrix3fv(it.u("uTo"), false, to);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      film.develop({ amount: 0.9, light, time: this.reduced ? 0 : (now / 1000) % 3600, dpr, halo: [0.6, 0.2] });
    };
    this.raf = requestAnimationFrame(tick);
  }

  private close() {
    if (!this.isOpen || this.up) return;
    this.up = performance.now();
  }

  private gone() {
    cancelAnimationFrame(this.raf);
    this.at = "";
    this.up = 0;
    this.cv.style.display = "none";
    window.removeEventListener("popstate", this.popped);
    window.removeEventListener("keydown", this.key, true);
    window.removeEventListener("pointermove", this.move);
  }

  dispose() {
    this.gone();
    this.asked++;
    this.cv.remove();
    if (!this.gl) return;
    this.pictures.forEach((t) => this.gl!.deleteTexture(t));
    this.film.dispose();
    this.gl.deleteProgram(this.it.it);
    this.gl = null;
  }
}

/** The sheet in the picture: its middle, and how wide and high it is. */
function sheetIn({ corners }: Surface) {
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}
