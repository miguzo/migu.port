import type { SpaceId } from "@/components/spaces/types";

/** carsnew.png. Every number below that says "picture" is in these pixels. */
export const PICTURE_W = 2127;
export const PICTURE_H = 1619;

/**
 * The hub container is portrait and the picture is landscape, letterboxed in
 * its middle. The ratio is load-bearing: the old zones are percentages of it.
 */
const CONTAINER_RATIO = 1260 / 900;

/** Empty band above the picture, as a fraction of the container's height. */
const BAND = (CONTAINER_RATIO - PICTURE_H / PICTURE_W) / 2 / CONTAINER_RATIO;

/** The picture's own box inside the container, for absolutely placed layers. */
export const PICTURE_BOX = {
  position: "absolute",
  left: 0,
  width: "100%",
  top: `${BAND * 100}%`,
  height: `${(1 - 2 * BAND) * 100}%`,
} as const;

type Point = readonly [number, number];

const poly = (s: string): Point[] =>
  s.trim().split(/\s+/).map((p) => {
    const [x, y] = p.split(",");
    return [Number(x), Number(y)] as const;
  });

/**
 * The visible water, traced on the picture with the shadows opened up. It
 * goes round the front leg, which stands in the pool, and along the chair.
 */
export const POOL = poly(`
  843,900 860,903 893,901 906,900 960,896 1000,892 1055,889 1089,887
  1090,920 1100,943 1100,1200 1101,1230 1104,1260 1110,1285 1117,1308
  1121,1312 1134,1312 1141,1290 1146,1260 1150,1220 1153,1180 1157,1120
  1160,1090 1164,1066 1172,1053 1200,1051 1250,1058 1265,1064 1340,1069
  1360,1069 1450,1077 1512,1086 1522,1090 1500,1110 1460,1140 1430,1163
  1405,1183 1398,1200 1390,1222 1373,1240 1368,1255 1362,1275 1350,1297
  1338,1314 1320,1327 1298,1339 1265,1343 1245,1353 1220,1364 1190,1375
  1155,1384 1130,1381 1100,1365 1074,1352 1052,1333 1035,1305 1020,1275
  1000,1240 985,1210 970,1185 952,1168 935,1159 912,1160 900,1173 890,1190
  875,1215 860,1233 845,1244 830,1250 808,1250 795,1246 800,1200 806,1150
  813,1100 821,1050 829,1000 836,950
`);

/** The far leg of the desk. What widens below it is only its reflection. */
export const POOL_FAR_LEG = poly(`
  1195,1046 1236,1046 1237,1110 1232,1146 1198,1146 1193,1110
`);

/** The desk glass, down to the back of the chair. */
export const GLASS = poly(`
  1183,405 1190,399 1205,398 1300,402 1400,407 1460,413 1480,419 1488,430
  1486,470 1482,550 1475,620 1470,700 1465,790 1462,840 1455,857 1440,843
  1425,830 1400,816 1385,803 1370,787 1350,758 1335,742 1320,734 1305,731
  1290,734 1275,745 1250,768 1235,785 1215,800 1200,808 1180,820 1176,815
  1176,760 1178,660 1181,580 1182,500
`);

/** The torn strip on the left wall. Follows the real tear, tooth by tooth. */
export const FLAP = poly(`
  107,1054 127,1061 129,1068 128,1082 129,1089 127,1096 127,1110 128,1124
  127,1131 132,1138 131,1145 133,1159 133,1180 134,1187 137,1194 139,1201
  139,1208 141,1215 140,1222 140,1229 143,1243 144,1250 150,1257 153,1271
  151,1278 154,1285 158,1292 158,1299 156,1313 154,1320 157,1327 154,1334
  150,1341 143,1348 140,1352 120,1352 123,1341 121,1334 118,1327 112,1320
  108,1306 102,1299 99,1292 97,1285 99,1278 99,1271 97,1257 95,1243 93,1236
  80,1229 78,1222 81,1215 76,1208 77,1194 78,1173 80,1159 84,1145 82,1138
  83,1131 86,1124 86,1117 82,1110 85,1103 84,1096 85,1089 90,1082 96,1075
  100,1061 102,1054
`);

/** Where a finger or a cursor counts as being on the strip. */
const FLAP_HIT = poly(`
  46,1030 200,1000 205,1190 176,1290 150,1390 128,1440 82,1440
`);

export type OpeningZone = {
  id: SpaceId;
  label: string;
  /** Box in picture pixels: left, top, right, bottom. */
  box: readonly [number, number, number, number];
  /** Exact outline. Without one the box itself is the zone. */
  outline?: Point[];
  /** Box for fingers, which are wider than a cursor. Has no outline. */
  touchBox?: readonly [number, number, number, number];
};

/** The four ways out of the picture. They sit under the older zones. */
export const OPENINGS: OpeningZone[] = [
  { id: "floor", label: "The floor", box: [0, 1514, PICTURE_W, PICTURE_H] },
  { id: "under", label: "The pool", box: [790, 880, 1530, 1390], outline: POOL },
  { id: "glass", label: "The glass", box: [1170, 390, 1494, 862], outline: GLASS },
  {
    id: "cafeteria",
    label: "The torn wall",
    box: [40, 990, 215, 1450],
    outline: FLAP_HIT,
    touchBox: [0, 980, 235, 1470],
  },
];

const pct = (n: number) => `${+(n * 100).toFixed(3)}%`;

/** A box in picture pixels, as percentages of the picture. */
export const boxStyle = ([l, t, r, b]: readonly [number, number, number, number]) => ({
  left: pct(l / PICTURE_W),
  top: pct(t / PICTURE_H),
  width: pct((r - l) / PICTURE_W),
  height: pct((b - t) / PICTURE_H),
});

export const outlineClip = (
  outline: Point[],
  [l, t, r, b]: readonly [number, number, number, number]
) =>
  `polygon(${outline
    .map(([x, y]) => `${pct((x - l) / (r - l))} ${pct((y - t) / (b - t))}`)
    .join(", ")})`;
