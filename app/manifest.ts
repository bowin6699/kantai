import type { MetadataRoute } from "next";
import { BRAND } from "@/lib/brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${BRAND.zh} ${BRAND.en}`,
    short_name: BRAND.zh,
    description: BRAND.description,
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: BRAND.colors.brand,
    lang: "zh-CN",
    categories: ["sports", "news"],
    icons: [
      { src: "/icon-192.png?v=3", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png?v=3", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/apple-touch-icon.png?v=3", sizes: "180x180", type: "image/png" },
    ],
  };
}
