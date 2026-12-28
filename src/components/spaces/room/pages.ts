import type { Corner, Surface } from "../pages/surfaces";
import type { View } from "./renderer";

/** The lost pages of the house and the field. The script that renders the places prints the corners. */
export type Spot = "carpet" | "table" | "ground" | "snow";
type Corners = readonly [Corner, Corner, Corner, Corner];

/** One bends over each of them in the same way, so they lie the same in all four pictures. */
const BENT: Corners = [[0.3918, 0.2791], [0.7441, 0.2951], [0.7321, 0.8138], [0.3126, 0.7758]];
const near = (name: string): Surface => ({ picture: `/next/image/spaces/pages/on-${name}.webp`, corners: BENT });

export const LOST: Record<Spot, { view: View; at: Corners; near: Surface }> = {
  carpet: { view: "kneel", at: [[0.7654, 0.6123], [0.8152, 0.6278], [0.8225, 0.6716], [0.766, 0.6517]], near: near("carpet") },
  table: { view: "kneel", at: [[0.8769, 0.3664], [0.914, 0.3639], [0.9241, 0.3824], [0.8843, 0.3866]], near: near("table") },
  ground: { view: "field", at: [[0.5215, 0.8423], [0.5588, 0.8512], [0.5289, 0.8734], [0.4898, 0.8631]], near: near("field") },
  snow: { view: "yard", at: [[0.6255, 0.8886], [0.6547, 0.8859], [0.6793, 0.8955], [0.6491, 0.8985]], near: near("snow") },
};
