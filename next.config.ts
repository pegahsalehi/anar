import type { NextConfig } from "next";

export const foodImageServerActionBodySizeLimit = "2mb";

const nextConfig: NextConfig = {
  devIndicators: false,
  experimental: {
    serverActions: {
      bodySizeLimit: foodImageServerActionBodySizeLimit,
    },
  },
  reactStrictMode: true,
};

export default nextConfig;
