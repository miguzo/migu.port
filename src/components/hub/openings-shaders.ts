/**
 * One fragment shader for each opening. They all receive `p`, the position in
 * picture pixels, and answer in premultiplied alpha:
 *   (0, 0, 0, 0)   leaves the picture alone
 *   (rgb, 0)       adds light to it
 *   (rgb * a, a)   covers it
 * The first one is what they return wherever nothing moves, which is what
 * makes the canvas invisible.
 */

export const VERT = `#version 300 es
in vec2 aPos;
uniform vec4 uBox;
out vec2 p;
const vec2 SIZE = vec2(2127.0, 1619.0);
void main() {
  p = mix(uBox.xy, uBox.zw, aPos);
  vec2 c = p / SIZE * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
}`;

const HEAD = `#version 300 es
precision highp float;
in vec2 p;
out vec4 color;
uniform sampler2D uPicture;
uniform sampler2D uMask;
uniform float uLod;
uniform float uTime;
const vec2 SIZE = vec2(2127.0, 1619.0);
vec3 picture(vec2 q) { return textureLod(uPicture, q / SIZE, uLod).rgb; }
vec3 pictureSoft(vec2 q, float more) { return textureLod(uPicture, q / SIZE, uLod + more).rgb; }
vec4 mask(vec2 q) { return texture(uMask, q / SIZE); }
float hash(vec2 q) {
  vec3 a = fract(vec3(q.xyx) * 0.1031);
  a += dot(a, a.yzx + 33.33);
  return fract((a.x + a.y) * a.z);
}
float noise(vec2 q) {
  vec2 i = floor(q), f = fract(q);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
`;

/** A light running along the brass, and the planks warming under it. */
export const FLOOR = `${HEAD}
uniform vec2 uGlints[4];   // x, strength
uniform float uWarm;
uniform vec3 uPress;       // x, seconds since the touch, strength
void main() {
  vec3 c = picture(p);
  // The bar is the only yellow thing in this band.
  float bar = smoothstep(1533.0, 1537.0, p.y) * smoothstep(1560.0, 1556.0, p.y)
            * smoothstep(0.10, 0.30, c.r - c.b);
  // The planks stop at the grey frame on the right.
  float wood = smoothstep(1557.0, 1562.0, p.y) * smoothstep(2060.0, 1860.0, p.x);
  float line = exp(-pow((p.y - 1551.0) / 2.6, 2.0));
  float crown = exp(-pow((p.y - 1543.0) / 9.0, 2.0));
  // A reflection is paler than the metal it runs on.
  vec3 metal = mix(c, vec3(dot(c, vec3(0.3, 0.6, 0.1))), 0.45);
  vec3 light = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    float s = uGlints[i].y;
    if (s <= 0.0) continue;
    float d = p.x - uGlints[i].x;
    float core = exp(-pow(d / 46.0, 2.0));
    float body = exp(-pow(d / 170.0, 2.0));
    light += s * bar * (vec3(1.0, 0.93, 0.76) * line * (core + 0.35 * body)
                      + metal * vec3(1.0, 0.93, 0.80) * crown * (0.75 * core + 0.55 * body));
    // What the bar throws on the planks just below it.
    float spill = exp(-pow(d / 230.0, 2.0)) * smoothstep(1619.0, 1562.0, p.y);
    light += s * wood * c * vec3(1.0, 0.72, 0.36) * spill * 0.55;
  }
  float breathe = 0.86 + 0.14 * sin(uTime * 2.1);
  light += uWarm * breathe * wood * c * vec3(1.05, 0.66, 0.28);
  // Under the hand the whole length of the bar takes the light, unevenly.
  float worn = 0.55 + 0.45 * noise(vec2(p.x * 0.011 - uTime * 0.9, 3.0));
  light += uWarm * bar * worn * (metal * vec3(1.0, 0.92, 0.76) * crown * 0.85 + vec3(1.0, 0.92, 0.74) * line * 0.30);
  // A touch runs along it both ways, and it stays lit until something opens.
  if (uPress.z > 0.0) {
    float reach = 260.0 + 2600.0 * uPress.y;
    float off = abs(p.x - uPress.x);
    float lit = smoothstep(reach, reach - 320.0, off);
    float edge = exp(-pow((off - reach + 160.0) / 120.0, 2.0));
    light += uPress.z * (lit * 0.55 + edge) * bar * (metal * crown + vec3(1.0, 0.93, 0.76) * line * 0.55);
    light += uPress.z * (lit * 0.35 + edge * 0.6) * wood * c * vec3(1.0, 0.72, 0.36);
  }
  light += uWarm * wood * vec3(0.040, 0.020, 0.006);
  color = vec4(light, 0.0);
}`;

/** Rings that bend the reflections, seen from above at the tiles' own angle. */
export const POOL = `${HEAD}
const int DROPS = 12;
uniform vec4 uDrops[DROPS];   // x, y, age in seconds, strength
uniform float uStir;           // 0 to 1: a hand is over the water
uniform float uSize;           // rings are larger where the picture is small
void main() {
  float water = smoothstep(0.52, 0.98, mask(p).r);
  if (water <= 0.0) { color = vec4(0.0); return; }
  // The floor is foreshortened, and shrinks a little as it goes back.
  float far = mix(0.80, 1.0, clamp((p.y - 880.0) / 430.0, 0.0, 1.0));
  vec2 slope = vec2(0.0);
  for (int i = 0; i < DROPS; i++) {
    vec4 k = uDrops[i];
    if (k.w <= 0.0) continue;
    vec2 d = (p - k.xy) / vec2(1.0, 0.56) / far / uSize;
    float r = length(d) + 0.001;
    float front = 74.0 * k.z;
    float x = r - front;
    // A packet of three or four rings, widening and dying as it travels.
    float width = 24.0 + 15.0 * k.z;
    float wave = cos(x * 0.158) * exp(-(x * x) / (width * width));
    float fade = exp(-k.z * 0.62) * smoothstep(0.0, 0.14, k.z) / (1.0 + r * 0.0025);
    slope += d / r * wave * fade * k.w;
  }
  vec2 bend = vec2(slope.x * 10.0, slope.y * 16.0) * uSize * water;
  // The whole surface gives, not only where the rings pass.
  if (uStir > 0.0) {
    vec2 q = p / vec2(1.0, 0.56);
    vec2 swell = vec2(noise(q * 0.016 + vec2(uTime * 0.55, 0.0)), noise(q * 0.016 + vec2(31.0, -uTime * 0.6))) - 0.5;
    bend += swell * vec2(20.0, 26.0) * uStir * water;
    slope += swell * 0.45 * uStir * water;
  }
  float moved = length(bend);
  float a = smoothstep(0.10, 0.70, moved);
  vec3 c = picture(p + bend);
  // The side of a ring that leans towards the lamp catches a little of it.
  float lit = max(0.0, dot(slope, vec2(-0.45, -0.89)));
  float dark = max(0.0, dot(slope, vec2(0.45, 0.89)));
  vec3 spec = vec3(0.62, 0.70, 0.76) * (0.24 * lit + 0.42 * lit * lit * lit) * water;
  c *= 1.0 - 0.28 * min(1.0, dark) * water;
  color = vec4(c * a + spec, a);
}`;

/**
 * The mist is in the picture. Where a hand has opened it she is behind it, and
 * now and then there is a breath on the inside.
 */
export const GLASS = `${HEAD}
uniform float uFog;     // 0 to 1
uniform float uRadius;
uniform float uDrift;
uniform sampler2D uMist;  // red: 1 misted, 0 open
uniform sampler2D uHer;   // the glass as it is without mist
uniform float uHerOn;
uniform vec4 uMistBox;
uniform vec4 uHerBox;
void main() {
  float pane = smoothstep(0.45, 0.95, mask(p).g);
  if (pane <= 0.0) { color = vec4(0.0); return; }
  vec2 d = (p - vec2(1303.0, 676.0 - uDrift)) / vec2(1.0, 1.12);
  float n = noise(p * 0.030 + 7.0) * 0.6 + noise(p * 0.075) * 0.3 + noise(p * 0.19) * 0.1;
  float r = length(d) + (n - 0.5) * uRadius * 0.75;
  float f = uFog * smoothstep(uRadius * 1.12, uRadius * 0.12, r) * pane;
  // Where it is open. The side of a stroke breaks up into drops.
  vec2 q = (p - uMistBox.xy) / (uMistBox.zw - uMistBox.xy);
  float still = texture(uMist, q).r;
  float drops = noise(p * 0.55) * 0.6 + noise(p * 0.23 + 40.0) * 0.4 - 0.5;
  float open = uHerOn * pane * (1.0 - smoothstep(0.02, 0.86, still + drops * 0.20 * smoothstep(0.0, 0.3, still)));
  vec4 under = vec4(0.0);
  if (open > 0.002) {
    vec3 her = texture(uHer, (p - uHerBox.xy) / (uHerBox.zw - uHerBox.xy)).rgb;
    // The water that was pushed aside hangs on the lower side, and catches a little light.
    float below = texture(uMist, q + vec2(0.0, 7.0) / (uMistBox.zw - uMistBox.xy)).r - still;
    float bead = smoothstep(0.05, 0.4, below) * open * (1.0 - open) * 4.0 * smoothstep(0.35, 0.8, noise(p * 0.12 + 9.0));
    under = vec4(her * open + vec3(0.13, 0.145, 0.15) * bead, open);
  }
  if (f <= 0.002) { color = under; return; }
  float grain = 0.90 + 0.20 * noise(p * 0.9);
  vec3 behind = pictureSoft(p, 3.4 * smoothstep(0.0, 0.5, f));
  vec3 c = behind * 0.80 + vec3(0.262, 0.305, 0.330) * grain * (0.45 + 0.55 * f);
  float a = min(1.0, f * 0.95);
  color = vec4(c * a, a) + under * (1.0 - a);
}`;

/** The strip rolls back over itself, and a large lit room is behind it. */
export const FLAP = `${HEAD}
uniform float uLift;    // how far the fold has travelled, in picture pixels
uniform float uCurl;    // radius of the roll
uniform float uFlutter;
uniform sampler2D uSlit;
uniform float uSlitOn;
uniform vec4 uSlitBox;
uniform float uDark;     // 1: the light has been put out in there
const vec2 N = vec2(0.98545, -0.17000);
const float EDGE = -53.0;
const vec3 COLD = vec3(0.90, 0.965, 1.0);
float paper(vec2 q) { return smoothstep(0.34, 0.66, mask(q).b); }
vec4 over(vec4 top, vec4 under) { return top + under * (1.0 - top.a); }
void main() {
  float along = dot(p, vec2(0.17000, 0.98545));
  float wave = sin(along * 0.021 + uTime * 1.7) * 0.5 + sin(along * 0.047 - uTime * 2.6) * 0.3;
  float lift = max(0.0, uLift + min(uLift, 18.0) * 0.24 * wave * uFlutter);
  float s = dot(p, N);
  // The left side never comes off: the fold stops where the strip is stuck.
  float stuck = -78.0 - 38.0 * smoothstep(1060.0, 1150.0, along)
              + 11.0 * smoothstep(1290.0, 1345.0, along);
  float fold = max(EDGE - lift, stuck);
  float d = s - fold;
  float r = uCurl;
  float here = paper(p);
  vec4 o = vec4(0.0);

  // Light on the wall around the hole.
  float strength = min(1.0, uLift / 26.0) * (1.0 - 0.94 * uDark);
  float near = mask(p).a * smoothstep(-46.0, 14.0, d);
  o.rgb += (picture(p) * 0.55 + 0.05) * COLD * near * strength * 0.62 * (1.0 - here);

  // The hole: whatever paper was there has gone round the fold.
  if (d > 0.0) {
    float under = 0.76 + 0.24 * smoothstep(0.0, r * 2.6, d);
    under *= mix(1.0, 0.86, smoothstep(1100.0, 1360.0, p.y));
    vec3 behind = COLD * under;
    if (uSlitOn > 0.0) {
      vec3 room = texture(uSlit, (p - uSlitBox.xy) / uSlitBox.zw).rgb;
      room = mix(room, room * room * vec3(0.10, 0.12, 0.14) + vec3(0.010, 0.012, 0.014), uDark);
      // Only the shadow of the roll, close to it. The rest is the room's own.
      behind = room * mix(0.80, 1.0, smoothstep(0.0, r * 2.2, d));
      // The paper has a thickness, and the light catches its edge.
      float lip = smoothstep(0.62, 0.95, here) * (1.0 - smoothstep(0.95, 1.0, paper(p + vec2(2.6, 1.2))));
      behind = mix(behind, vec3(0.93, 0.92, 0.88) * (1.0 - 0.8 * uDark), 0.55 * lip);
    }
    o = over(vec4(behind, 1.0) * here, o);
  }

  // Shadow of the roll on the paper that has not moved yet.
  if (d <= 0.0) {
    float shade = smoothstep(0.1, 0.8, mask(p + N * (3.14159 * r - 2.0 * d + r * 0.9)).a);
    float a = 0.42 * shade * strength * exp(d / (r * 3.5 + 10.0));
    o = over(vec4(0.0, 0.0, 0.0, a), o);
  }

  if (d < r) {
    // Front of the paper, climbing the roll.
    if (d > 0.0) {
      float t = asin(clamp(d / r, 0.0, 1.0));
      vec2 q = p + N * (r * t - d);
      float a = paper(q);
      vec3 c = picture(q) * (1.0 - 0.42 * (d / r) * (d / r));
      o = over(vec4(c * a, a), o);
    }
    // Its back, over the top and then flat.
    float t = d > 0.0 ? 3.14159 - asin(clamp(d / r, 0.0, 1.0)) : 3.14159;
    float len = d > 0.0 ? r * t : 3.14159 * r - d;
    vec2 q = p + N * (len - d);
    float a = paper(q);
    float turn = clamp((d + r) / (2.0 * r), 0.0, 1.0);
    float fibre = noise(q * vec2(0.55, 0.16)) * 0.6 + noise(q * 0.9) * 0.4;
    vec3 c = vec3(0.83, 0.79, 0.715) * (0.84 + 0.18 * fibre);
    // Not quite flat: it bulges a little between the fold and its free edge.
    c *= 0.88 + 0.12 * smoothstep(0.0, 40.0, -d);
    c *= mix(0.96, 0.62, smoothstep(0.45, 1.0, turn));
    // Thin paper: the light behind comes through close to the fold.
    c += COLD * 0.20 * smoothstep(0.5, 0.95, turn) * strength;
    // A torn edge is paler than the sheet.
    float rim = 1.0 - smoothstep(0.55, 1.0, mask(q).b);
    c = mix(c, vec3(0.86, 0.84, 0.79), rim * 0.55);
    o = over(vec4(c * a, a), o);
  }
  color = o;
}`;
