"use client";
import { useEffect, useRef, useState } from "react";
import type { SpaceProps } from "./types";

/** STUB: enough to try the shell with. To be overwritten by the real one. */
export default function Floor({ direct, leaving, onLeave }: SpaceProps) {
  const [shown, setShown] = useState(false);
  const [going, setGoing] = useState(false);
  const leave = useRef(onLeave);
  useEffect(() => { leave.current = onLeave; });

  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, []);
  useEffect(() => {
    if (!leaving && !going) return;
    const id = setTimeout(() => leave.current(), 500);
    return () => clearTimeout(id);
  }, [leaving, going]);

  return (
    <div
      data-stub={direct ? "direct" : "from-hub"}
      onClick={() => setGoing(true)}
      style={{
        position: "fixed", inset: 0, background: "#14100c",
        opacity: shown && !leaving && !going ? 1 : 0, transition: "opacity 0.5s ease",
      }}
    />
  );
}
