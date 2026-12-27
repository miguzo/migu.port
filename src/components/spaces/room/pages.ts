import type { Corner, Surface } from "../pages/surfaces";
import type { View } from "./renderer";

/** The lost pages of the house and the field. The script that renders the places prints the corners. */
export type Spot = "carpet" | "table" | "twig" | "snow";
type Corners = readonly [Corner, Corner, Corner, Corner];

/** One bends over each of them in the same way, so they lie the same in all four pictures. */
const BENT: Corners = [[0.3918, 0.2791], [0.7441, 0.2951], [0.7321, 0.8138], [0.3126, 0.7758]];
const near = (name: Spot): Surface => ({ picture: `/next/image/spaces/pages/on-${name}.webp`, corners: BENT });

export const LOST: Record<Spot, { view: View; at: Corners; near: Surface }> = {
  carpet: { view: "kneel", at: [[0.7654, 0.6123], [0.8152, 0.6278], [0.8225, 0.6716], [0.766, 0.6517]], near: near("carpet") },
  table: { view: "kneel", at: [[0.7848, 0.3675], [0.8095, 0.3684], [0.8222, 0.3731], [0.7956, 0.372]], near: near("table") },
  twig: { view: "field", at: [[0.6041, 0.8178], [0.6404, 0.8181], [0.6434, 0.8959], [0.6061, 0.8955]], near: near("twig") },
  snow: { view: "yard", at: [[0.543, 0.7785], [0.5528, 0.7765], [0.5554, 0.799], [0.5455, 0.801]], near: near("snow") },
};
