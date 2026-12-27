"use client";
import { Component, useCallback, type ReactNode } from "react";
import type { PictureRect, SpaceId } from "@/components/spaces/types";
import type { OpenSpace } from "./useSpaces";

/** Above the whole hub, below its ENTER gate (9999) and its exit fade (10000). */
const SPACE_Z = 5000;

/** A space that breaks gives the visitor back to the hub. */
class Boundary extends Component<{ onBreak: () => void; children: ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  componentDidCatch() {
    this.props.onBreak();
  }
  render() {
    return this.state.broken ? null : this.props.children;
  }
}

export function SpaceHost({
  open, leaving, held, reduced, picture, onGone, onPass,
}: {
  open: OpenSpace;
  leaving: boolean;
  held: boolean;
  reduced: boolean;
  picture: () => PictureRect;
  onGone: (key: number) => void;
  onPass: (key: number, to: SpaceId, far: number) => void;
}) {
  const { key, Space, audio, direct, far } = open;
  const gone = useCallback(() => onGone(key), [onGone, key]);
  const pass = useCallback((to: SpaceId, at: number) => onPass(key, to, at), [onPass, key]);
  return (
    <div data-space={open.id} style={{ position: "relative", zIndex: SPACE_Z }}>
      <Boundary key={key} onBreak={gone}>
        <Space
          picture={picture}
          audio={audio}
          direct={direct}
          reduced={reduced}
          held={held}
          leaving={leaving}
          onLeave={gone}
          onPass={pass}
          far={far}
        />
      </Boundary>
    </div>
  );
}
