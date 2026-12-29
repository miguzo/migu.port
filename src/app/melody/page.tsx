import type { Metadata } from "next";
import { MelodyWalk } from "@/components/MelodyWalk";

export const metadata: Metadata = {
  title: "Melody",
};

export default function MelodyPage() {
  return <MelodyWalk />;
}
