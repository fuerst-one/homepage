import type { MetadataRoute } from "next";
import { SITE_DESCRIPTION } from "../lib/seo";
import { ICON_BACKGROUND } from "../lib/renderAppIcon";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FUERST.ONE",
    short_name: "FUERST.ONE",
    description: SITE_DESCRIPTION,
    start_url: "/en",
    display: "standalone",
    background_color: ICON_BACKGROUND,
    theme_color: ICON_BACKGROUND,
    icons: (["any", "maskable"] as const).flatMap((purpose) =>
      [192, 512].map((size) => ({
        src: `/icon/${size}`,
        sizes: `${size}x${size}`,
        type: "image/png",
        purpose,
      })),
    ),
  };
}
