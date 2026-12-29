// next.config.ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // The player box is never wider than min(98vw, 430px), so the default
    // device sizes (which top out at 3840) only ever pick candidates far
    // larger than anything we can display. These are sized to the real box:
    // 430 = 1x desktop, 860 = 2x, 1290 = 3x phone.
    deviceSizes: [430, 640, 860, 1080, 1290, 1920],
  },
  // The pieces of Melody carry a hash of what is in them in their names, so
  // they never change. Its index.html does not, and is asked for every time.
  headers: async () => [
    {
      source: "/melody/:kind(t|s)/:file*",
      headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
    },
  ],
};

export default nextConfig;
