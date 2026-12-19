import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keeps the dev badge out of demo recordings
  devIndicators: false,
  // Lets a production build run beside the dev server (NEXT_DIST_DIR=.next-build pnpm build)
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
