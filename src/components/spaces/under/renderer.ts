/**
 * The surface seen from both sides, in one shader and in linear light.
 *
 * Above the line of the water: the hub picture, coming closer. Under it: a
 * hole in the shape of the pool, and through it the same picture, bent by the
 * surface, drunk by the water, smaller and smaller.
 */
import { PICTURE_W } from "@/components/hub/geometry";
import { ABOVE, HOLE, HUB_RATIO, MIDDLE, STRETCH, UNIT, type View } from "./view";

export type Water = {
  /** Seconds. */
  time: number;
  /** 0 to 1: how much the surface has just been disturbed. */
  stir: number;
  /** How far down the light has to come, 0 to 1. Usually the depth. */
  dark: number;
  /** 0 to 1: how much of the last light gets through. */
  open: number;
  /** 0 to 1: water still running over the eyes. */
  wet: number;
};

/** The part of the world the distance map covers: left, top, width, height. */
const MAP = { x: -0.95, y: -0.9, w: 1.7, h: 1.6 };
const MAP_W = 170;
const MAP_H = 160;

const VERT = `#version 300 es
in vec2 a; void main(){ gl_Position=vec4(a,0.,1.); }`;

const f = (n: number) => n.toFixed(6);

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D uHub,uMap;
uniform vec2 uRes;
uniform vec3 uPicture,uHole,uRoom;
uniform float uDpr,uRoll,uLine,uFar,uTime,uStir,uDark,uOpen,uWet,uTexels;
out vec4 o;
const vec3 PAGE=vec3(0.00972,0.00972,0.01096);
const float THICK=.17;
const float RATIO=${f(HUB_RATIO)};
vec3 enc(vec3 c){ return mix(c*12.92,1.055*pow(max(c,vec3(1e-6)),vec3(1./2.4))-.055,step(.0031308,c)); }
float h(vec2 p){ vec3 a=fract(p.xyx*.1031); a+=dot(a,a.yzx+33.33); return fract((a.x+a.y)*a.z); }
float n(vec2 p){
  vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);
}
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<4;i++){ s+=a*n(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.7; a*=.5; } return s; }

// Distance to the edge of the hole, positive inside.
float edge(vec2 v){ return texture(uMap,(v-vec2(${f(MAP.x)},${f(MAP.y)}))/vec2(${f(MAP.w)},${f(MAP.h)})).r; }

// Which way the same noise leans, and how much.
vec2 lean(vec2 p){
  vec2 i=floor(p),f=fract(p);
  vec2 w=f*f*f*(f*(f*6.-15.)+10.),g=30.*f*f*(f*(f-2.)+1.);
  float a=h(i),b=h(i+vec2(1,0)),c=h(i+vec2(0,1)),d=h(i+vec2(1,1));
  return g*vec2(mix(b-a,d-c,w.y),mix(c-a,d-b,w.x));
}

// The slope of the surface. Long slow water, and what the body has stirred.
vec2 slope(vec2 v){
  float t=uTime;
  vec2 q=v+.10*vec2(n(v*3.1+t*.13),n(v*3.1+9.-t*.11));
  vec2 s=1.08*lean(q*3.6+vec2(t*.22,-t*.15))+1.36*lean(q*8.+vec2(-t*.34,t*.27))+vec2(.94,1.32)*lean(q*vec2(17.,24.)+vec2(t*.5,-t*.7));
  s+=uStir*(.78*lean(q*6.5+vec2(t*.9,t*.6))+vec2(1.10,1.78)*lean(q*vec2(13.,21.)-vec2(t*1.3,-t))+vec2(1.08,1.56)*lean(q*vec2(36.,52.)+vec2(-t*2.,t*2.3)));
  return s;
}

// The small chop, leaving the place where one went in. Only the sizes that
// can be seen from here: what is finer is blur, what is wider is not chop.
// It comes in pixels, and no wave is steep enough to fold the picture over.
vec2 chop(vec2 v,float k){
  vec2 out_=v/(length(v)+.12),sum=vec2(0.);
  float size=30.;
  for(int i=0;i<5;i++){
    float px=k/size;
    float w=smoothstep(6.,15.,px)*(1.-smoothstep(34.,75.,px));
    if(w>0.){
      float a=float(i)*7.3;
      vec2 p=mat2(.8,.6,-.6,.8)*v*size*vec2(1.,1.35)+a;
      vec2 way=mat2(.8,.6,-.6,.8)*out_*(1.1+1.2*uStir);
      float c=uTime*.7+a,c0=fract(c),c1=fract(c+.5);
      vec2 g=lean(p-way*c0+floor(c)*3.1)*(1.-abs(2.*c0-1.))+lean(p-way*c1+floor(c+.5)*5.7)*(1.-abs(2.*c1-1.));
      sum+=w*px*g;
    }
    size*=2.1;
  }
  // A wave pushes the way it goes, and hardly to its sides.
  vec2 along=v/(length(v)+.03);
  return .4*sum+.6*along*dot(along,sum);
}

vec3 hub(vec2 uv,float lod){
  // Past its edges the walls go on, darker. The water does not show the seam.
  vec2 e=max(abs(uv-.5)-.5,0.);
  return textureLod(uHub,1.-abs(1.-abs(uv)),lod).rgb*exp(-16.*(e.x+e.y));
}

vec3 above(vec2 px){
  vec2 q=(px-uPicture.xy)/uPicture.z;
  vec2 v=(q*${f(PICTURE_W)}-vec2(${f(MIDDLE.x)},${f(MIDDLE.y)}))/${f(UNIT)}*vec2(1.,${f(STRETCH)});
  float pool=smoothstep(.0,.05,edge(v));
  vec2 s=slope(v)*uStir;
  q+=s*vec2(1.,.6)*.0024*pool;
  vec2 uv=vec2(q.x,q.y/RATIO);
  vec2 e=min(uv,1.-uv)*vec2(uPicture.z,uPicture.z*RATIO)*uDpr;
  vec3 c=textureLod(uHub,clamp(uv,0.,1.),log2(max(uTexels/(uPicture.z*uDpr),1.))).rgb;
  c*=1.+.35*pool*uStir*clamp(-s.y*.5-s.x*.3,-.6,1.2);
  return mix(PAGE,c,clamp(min(e.x,e.y)+.5,0.,1.));
}

vec3 under(vec2 px){
  float cr=cos(uRoll),sr=sin(uRoll);
  mat2 turn=mat2(cr,-sr,sr,cr);
  vec2 p=turn*(px-uHole.xy);
  vec2 v=p/uHole.z;
  // Thick water between here and the hole: even its outline is not still.
  float deep=uDark;
  vec2 lazy=vec2(n(v*2.3+vec2(uTime*.21,3.))-.5,n(v*2.3+vec2(8.,-uTime*.19))-.5);
  v+=lazy*(.02+.10*smoothstep(.1,.9,deep));
  // The long water leans the room a little. It must not melt it: a leg of the
  // desk is a leg until it is too blurred to be one. Far down it may.
  vec2 s=slope(v)*mix(.30,.75,smoothstep(.45,.8,deep));
  float gust=smoothstep(.25,.75,n(v*4.3+vec2(uTime*.23,-uTime*.17)));
  vec2 fine=chop(v,uHole.z)*(.35+.9*gust);
  float sd=edge(v+s*.010+fine*.25/uHole.z);

  // What the water leaves of the light, red last. Then the dim parts go under.
  vec3 left=exp(-vec3(2.9,3.6,3.85)*deep*(1.+.12*deep));
  float toe=.10*smoothstep(.12,.92,deep);

  // The room, through the surface.
  vec2 r=(turn*(px-uRoom.xy))/uRoom.z;
  vec2 bend=s*(.018*min(1.,.45+uFar*.7)+.010*deep);
  bend+=fine*mix(.20,.14,smoothstep(.18,.32,deep))*smoothstep(.02,.10,deep)/uRoom.z;
  vec2 uv=vec2(${f(ABOVE.u)},${f(ABOVE.v)})+vec2(r.x+bend.x,(r.y+bend.y)/RATIO);
  float lod=log2(max(uTexels/(uRoom.z*uDpr),1.))+.4+.5*uStir+1.1*smoothstep(.0,.35,deep);
  // And the more water, the less one sees through it.
  float wide=(.0012+.0135*smoothstep(.08,.48,deep))*(.65+.7*gust);
  float each=max(lod,log2(max(uTexels*wide*.5,1.)));
  vec3 c=vec3(0.);
  float spin=6.283*h(gl_FragCoord.xy);
  for(int i=0;i<10;i++){
    float a=float(i)*2.39996+spin*.35;
    c+=hub(uv+vec2(cos(a),sin(a)/RATIO)*wide*sqrt((float(i)+.5)/10.),each);
  }
  c*=.1;
  vec3 seen=c;
  c=max(pow(c,vec3(1.15))*vec3(.88,.73,.655)*left-toe*left,0.);
  // The only thing up there that gives light of its own: the television, and
  // under it what the floor sends back. It is the last to go.
  vec2 tv=abs(uv-vec2(.4617,.5550))/vec2(.034,.100);
  float screen=1.-smoothstep(.8,1.15,max(tv.x,tv.y));
  float last=smoothstep(.12,.70,deep)*(1.-smoothstep(.90,.985,deep));
  vec3 lit=mix(seen,textureLod(uHub,uv,max(lod-1.,0.)).rgb,smoothstep(.45,.8,deep));
  c+=screen*lit*vec3(.82,.98,1.05)*last*(.55+.5*n(vec2(uTime*1.7,4.)));
  vec2 glow=(uv-vec2(.4617,.5450))/vec2(.075,.115);
  c+=vec3(.030,.040,.044)*exp(-dot(glow,glow))*last*(.4+1.2*n(v*9.+uTime*.7));

  // A side of a wave that leans away shows only the dark it stands over.
  vec2 tilt=s+fine*.016;
  c*=1.-.42*smoothstep(.25,1.5,length(tilt))*(1.-.5*deep);
  c*=1.+.40*clamp(dot(tilt,vec2(-.35,-.8)),-.9,1.1)*(1.-deep);

  // The hole closes: its edge is eaten as one goes down.
  float eaten=.17*smoothstep(.45,.95,deep)+(fbm(v*5.+uTime*.05)-.45)*.16*smoothstep(.1,.8,deep);
  float soft=.007+.006*uFar;
  float hole=smoothstep(eaten-soft,eaten+soft,sd);
  c*=hole;

  // The floor has a thickness. One sees more of the side that is further off.
  const vec2 EYE=vec2(.16,.42);
  float ring=edge((v+EYE)*(1.-THICK/max(uFar,THICK*1.3))-EYE+(vec2(n(v*17.),n(v*17.+8.))-.5)*.05);
  float wall=smoothstep(-soft*.6,soft*.6,ring)*(1.-hole);
  // Its stuff is the rough plaster of the plinth, the coarsest thing up there.
  vec2 g=abs(fract(v*vec2(1.3,1.0)+.07*lazy)*2.-1.);
  vec3 stone=textureLod(uHub,vec2(.235,.452)+g*vec2(.092,.235),max(0.,log2(uTexels*.092*2.6/(uHole.z*uDpr))+.3)).rgb;
  stone*=stone*(.4+1.2*fbm(v*6.+2.));
  c+=wall*stone*vec3(.62,.44,.36)*exp(sd*17.)*left*(1.-smoothstep(.5,.85,deep));

  // Not clear water: a little of the light stays in it, around the hole.
  float out_=max(-sd,0.);
  float murk=.35+1.1*fbm(v*1.7+vec2(uTime*.03,-uTime*.05));
  c+=(1.-hole)*vec3(.019,.0088,.0070)*(1.-.6*wall)*exp(-out_*(4.2+2.*deep))*murk*left*(1.-smoothstep(.55,.9,deep));

  // A few specks near the top, gone in two seconds.
  float near=(1.-smoothstep(.16,.34,deep))*smoothstep(.05,.1,deep);
  if(near>0.){
    for(int i=0;i<7;i++){
      float a=float(i);
      vec3 q=vec3(h(vec2(a,1.))-.5,h(vec2(a,2.))-.5,.12+h(vec2(a,3.))*.75);
      float z=uFar-q.z; if(z<.05) continue;
      vec2 at=(q.xy*1.1+.02*vec2(sin(uTime*.4+a),cos(uTime*.3+a*2.)))/z*uFar;
      float size=.0022/z*uFar;
      float b=length(v-at)/size;
      c+=near*vec3(.10,.085,.075)*(1.-smoothstep(.35,1.,b))*smoothstep(.05,.2,z)*(.4+.6*h(vec2(a,5.)))*.5;
    }
  }
  return c*uOpen;
}

void main(){
  vec2 px=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uDpr;
  // The line of the water against the eyes.
  float w=px.x/max(uRes.y/uDpr,1.);
  float line=uLine+(uRes.y/uDpr)*(.030*sin(w*3.1+uTime*1.9)+.012*sin(w*8.3-uTime*3.1)+.030*(n(vec2(w*5.,uTime*1.1))-.5));
  float m=px.y-line;
  vec3 c=vec3(0.);
  if(m<1.5){
    vec2 q=px;
    // It climbs a little on the glass of the eye, and bends what is there.
    float lens=exp(m/16.);
    q.y+=lens*34.;
    if(uWet>0.){
      vec2 g=px/uRes.y*uDpr;
      float run=n(vec2(g.x*11.,g.y*1.6-uTime*2.6))*n(vec2(g.x*23.+4.,g.y*3.-uTime*3.4));
      q+=vec2(n(g*vec2(9.,3.)-vec2(0.,uTime*2.2))-.5,run*1.4)*uWet*17.;
    }
    c=above(q)*(1.-.55*lens);
  }
  if(m>-1.5){
    vec3 u=under(px+vec2(0.,-26.*exp(-m/20.)))*(1.-.6*exp(-m/55.));
    u+=vec3(.20,.21,.21)*exp(-abs(m-1.)/1.6)*(.35+.65*n(vec2(w*9.,uTime*1.5)))*step(uLine,uRes.y/uDpr*1.1);
    c=mix(c,u,clamp((m+1.5)/3.,0.,1.));
  }
  // Two throws of a die: without them so much dark comes in steps.
  float d=h(gl_FragCoord.xy+fract(uTime)*61.)+h(gl_FragCoord.yx+fract(uTime)*37.+17.)-1.;
  vec3 e=enc(c);
  o=vec4(e+d/255.*smoothstep(.0,.004,max(e.r,max(e.g,e.b))),1.);
}`;

/** Averages each value with its neighbours along one direction. */
function soften(map: Float32Array, stride: number, count: number) {
  const reach = 4;
  const other = stride === 1 ? MAP_W : 1;
  const line = new Float32Array(count);
  for (let l = 0; l < map.length / count; l++) {
    for (let i = 0; i < count; i++) {
      let sum = 0;
      for (let k = -reach; k <= reach; k++) sum += map[l * other + Math.min(count - 1, Math.max(0, i + k)) * stride];
      line[i] = sum / (2 * reach + 1);
    }
    for (let i = 0; i < count; i++) map[l * other + i * stride] = line[i];
  }
}

/** How far each point is from the outline, positive inside. */
function distances() {
  const out = new Float32Array(MAP_W * MAP_H);
  for (let j = 0; j < MAP_H; j++) {
    for (let i = 0; i < MAP_W; i++) {
      const x = MAP.x + ((i + 0.5) / MAP_W) * MAP.w;
      const y = MAP.y + ((j + 0.5) / MAP_H) * MAP.h;
      let best = Infinity;
      let inside = false;
      for (let a = 0, b = HOLE.length - 1; a < HOLE.length; b = a++) {
        const [ax, ay] = HOLE[a];
        const [bx, by] = HOLE[b];
        const ex = bx - ax;
        const ey = by - ay;
        const t = Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
        best = Math.min(best, (x - ax - ex * t) ** 2 + (y - ay - ey * t) ** 2);
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      }
      out[j * MAP_W + i] = Math.sqrt(best) * (inside ? 1 : -1);
    }
  }
  // Water has no corners.
  for (let pass = 0; pass < 3; pass++) {
    soften(out, 1, MAP_W);
    soften(out, MAP_W, MAP_H);
  }
  return out;
}

export class UnderRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private at = new Map<string, WebGLUniformLocation | null>();
  private textures: WebGLTexture[] = [];
  private texels = 1;

  /** Throws when WebGL 2 is not there. */
  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
    if (!gl) throw new Error("No WebGL 2");
    this.gl = gl;
    const shader = (type: number, source: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      return s;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "link");
    this.program = program;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(program, "a");
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);

    this.texture(0, "uHub");
    this.texture(1, "uMap");
    // Half floats: the only ones every WebGL 2 can also filter.
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, MAP_W, MAP_H, 0, gl.RED, gl.FLOAT, distances());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }

  private texture(unit: number, name: string) {
    const { gl } = this;
    const t = gl.createTexture()!;
    this.textures.push(t);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(this.u(name), unit);
  }

  private u(name: string) {
    if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.program, name));
    return this.at.get(name)!;
  }

  /** The hub picture, decoded to linear light by the texture unit itself. */
  put(image: HTMLImageElement) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    this.texels = image.naturalWidth || PICTURE_W;
  }

  draw(v: View, water: Water, width: number, height: number, dpr: number) {
    const { gl, canvas } = this;
    const w = Math.round(width * dpr);
    const h = Math.round(height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(this.u("uRes"), w, h);
    gl.uniform1f(this.u("uDpr"), dpr);
    gl.uniform3f(this.u("uPicture"), v.picture.x, v.picture.y, v.picture.w);
    gl.uniform3f(this.u("uHole"), v.hole.x, v.hole.y, v.hole.k);
    gl.uniform3f(this.u("uRoom"), v.room.x, v.room.y, v.room.w);
    gl.uniform1f(this.u("uRoll"), v.roll);
    gl.uniform1f(this.u("uLine"), v.line);
    gl.uniform1f(this.u("uFar"), v.far);
    gl.uniform1f(this.u("uTexels"), this.texels);
    gl.uniform1f(this.u("uTime"), water.time);
    gl.uniform1f(this.u("uStir"), water.stir);
    gl.uniform1f(this.u("uDark"), water.dark);
    gl.uniform1f(this.u("uOpen"), water.open);
    gl.uniform1f(this.u("uWet"), water.wet);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.textures.forEach((t) => this.gl.deleteTexture(t));
    this.gl.deleteProgram(this.program);
  }
}
