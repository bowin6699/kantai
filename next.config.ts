import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Classic rendering: this app is a data-mirror with lots of client-side
  // fetching, the strict "cache components" prerender rules only get in the way.
  cacheComponents: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // 静态图片（如首页头图）：一年强缓存，避免每次进首页都回源 304 往返。
  async headers() {
    return [
      {
        source: "/images/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
    ];
  },
};

export default nextConfig;
