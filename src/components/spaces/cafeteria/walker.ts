/** One place at a time: a round picture around the eye, or a flat one under it. On film. */
import { cover, Film, HEAD, Program, type Exposure } from "../film";
import { ROUND, type V3 } from "./plan";

const FRAG = `${HEAD}
uniform sampler2D uLit,uDark; uniform vec2 uRes,uTurn,uShift; uniform float uFocal,uFlat,uLamps,uEyes,uGlare,uGone; uniform vec3 uEye; uniform vec2 uTired;
const vec2 HALF=vec2(${ROUND.yaw.toFixed(5)},${ROUND.pitch.toFixed(5)});
// The room, in metres: 20 wide, 3 high, 15 deep. What one tube gives to each place in it.
const vec3 LOW=vec3(-10.,0.,0.),HIGH=vec3(10.,3.,15.);
float onTube(vec3 p,vec3 d,float blur){
  if(d.y<=.001) return 0.;
  vec2 q=(p+d*(3.-p.y)/d.y).xz-uTired-vec2(0.,.14); vec2 e=vec2(.60,.15);
  vec2 s=smoothstep(e+blur,e-blur,abs(q)); return s.x*s.y;
}
float without(vec3 d){
  vec3 far=mix(LOW,HIGH,step(0.,d)),t3=(far-uEye)/(d+vec3(1e-5)); float t=min(t3.x,min(t3.y,t3.z)); vec3 p=uEye+d*t;
  vec3 lamp=vec3(uTired.x,2.95,uTired.y+.14),to=lamp-p; float r2=max(dot(to,to),.08); vec3 l=to/sqrt(r2);
  bool up=t3.y<=t+1e-4&&d.y>0.,down=t3.y<=t+1e-4&&d.y<0.;
  vec3 n=up?vec3(0.,-1.,0.):down?vec3(0.,1.,0.):t3.x<=t+1e-4?vec3(-sign(d.x),0.,0.):vec3(0.,0.,-sign(d.z));
  float share=up?.16*exp(-r2*1.6):min(.22,1.05*max(l.y,0.)*max(dot(n,l),0.)/r2);
  float seen=onTube(uEye,d,.02);
  // Its image in the waxed floor, and in the glass of the wall.
  if(down) seen=max(seen,.55*onTube(p,d*vec3(1.,-1.,1.),.16));
  if(p.z>14.9&&p.y>1.04&&p.y<2.4&&((p.x>-8.75&&p.x<-2.95)||(p.x>3.1&&p.x<7.1))) seen=max(seen,.95*onTube(p,d*vec3(1.,1.,-1.),.03));
  return 1.-uGone*max(share,seen*.9);
}
void main(){
  vec2 t=(gl_FragCoord.xy-.5*uRes)/uFocal; vec3 c;
  if(uFlat>0.) c=texture(uLit,.5+t*vec2(1.,-1.)+uShift).rgb;
  else {
    float s=sin(uTurn.y),k=cos(uTurn.y); vec3 d=vec3(t.x,s+t.y*k,k-t.y*s);
    vec2 u=.5+.5*vec2(atan(d.x,d.z)+uTurn.x,atan(d.y,length(d.xz)))/HALF*vec2(1.,-1.);
    c=texture(uLit,u).rgb*uLamps;
    if(uGone>.004){ float a=atan(d.x,d.z)+uTurn.x,l=length(d.xz); c*=without(normalize(vec3(sin(a)*l,d.y,cos(a)*l))); }
    // Out of the light one sees nothing. Then what is bright comes first.
    if(uEyes>0.&&uLamps<1.){ vec3 n=texture(uDark,u).rgb; float l=max(n.r,max(n.g,n.b)); c+=n*pow(uEyes,1.+5.*(1.-smoothstep(0.,.45,l)))*(1.-uLamps); }
  }
  vec3 x=c*(1.+2.6*uGlare)+.05*uGlare; c+=(.86*(1.-exp(-x/.86))-c)*uGlare;
  o=vec4(c,1.);
}`;

export type Sight = {
  lit: string;
  dark?: string;
  /** CSS pixels for a tangent of 1. For a flat picture: how wide it is. */
  focal: number;
  flat: boolean;
  yaw: number;
  pitch: number;
  /** A flat picture moves a little under the eye, in parts of it. */
  shift: readonly [number, number];
  lamps: number;
  eyes: number;
  glare: number;
  /** Where the eye is, in metres, and the tube that is tired: x, z, and how much of its light is gone. */
  eye?: V3;
  tired?: readonly [number, number];
  gone?: number;
};

export class Walker {
  private gl: WebGL2RenderingContext;
  private it: Program;
  private film: Film;
  private pictures = new Map<string, WebGLTexture>();

  /** Throws when WebGL 2 is not there. */
  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
    if (!gl) throw new Error("No WebGL 2");
    this.gl = gl;
    cover(gl);
    this.it = new Program(gl, FRAG);
    this.film = new Film(gl);
    gl.useProgram(this.it.it);
    gl.uniform1i(this.it.u("uLit"), 0);
    gl.uniform1i(this.it.u("uDark"), 1);
  }

  has(name: string) { return this.pictures.has(name); }

  put(name: string, image: HTMLImageElement) {
    const { gl } = this;
    const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    let from: TexImageSource = image;
    if (image.naturalWidth > limit) {
      const small = document.createElement("canvas");
      small.width = limit;
      small.height = Math.round((image.naturalHeight * limit) / image.naturalWidth);
      small.getContext("2d")?.drawImage(image, 0, 0, small.width, small.height);
      from = small;
    }
    const t = this.pictures.get(name) ?? gl.createTexture()!;
    this.pictures.set(name, t);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, from);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  draw(s: Sight, vw: number, vh: number, exposure: Exposure) {
    const { gl, it, film } = this;
    const { dpr } = exposure;
    film.open(Math.round(vw * dpr), Math.round(vh * dpr));
    gl.useProgram(it.it);
    [s.lit, s.dark ?? s.lit].forEach((name, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, this.pictures.get(name) ?? null);
    });
    gl.uniform2f(it.u("uRes"), gl.canvas.width, gl.canvas.height);
    gl.uniform2f(it.u("uTurn"), s.yaw, s.pitch);
    gl.uniform2f(it.u("uShift"), s.shift[0], s.shift[1]);
    gl.uniform1f(it.u("uFocal"), s.focal * dpr);
    gl.uniform1f(it.u("uFlat"), s.flat ? 1 : 0);
    gl.uniform1f(it.u("uLamps"), s.lamps);
    gl.uniform1f(it.u("uEyes"), s.dark && this.has(s.dark) ? s.eyes : 0);
    gl.uniform1f(it.u("uGlare"), s.glare);
    gl.uniform1f(it.u("uGone"), s.eye && s.tired ? s.gone ?? 0 : 0);
    if (s.eye && s.tired) {
      gl.uniform3f(it.u("uEye"), s.eye[0], s.eye[1], s.eye[2]);
      gl.uniform2f(it.u("uTired"), s.tired[0], s.tired[1]);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    film.develop(exposure);
  }

  dispose() {
    this.pictures.forEach((t) => this.gl.deleteTexture(t));
    this.film.dispose();
    this.gl.deleteProgram(this.it.it);
  }
}
