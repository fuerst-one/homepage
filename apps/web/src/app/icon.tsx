import { ICON_PADDING, renderAppIcon } from "../lib/renderAppIcon";

export const runtime = "nodejs";

const ICONS = [
  { size: 32, padding: ICON_PADDING.favicon },
  { size: 192, padding: ICON_PADDING.maskable },
  { size: 512, padding: ICON_PADDING.maskable },
];

export function generateImageMetadata() {
  return ICONS.map(({ size }) => ({
    id: String(size),
    size: { width: size, height: size },
    contentType: "image/png",
  }));
}

export default async function Icon({ id }: { id: Promise<string> }) {
  const requested = Number(await id);
  const icon = ICONS.find(({ size }) => size === requested) ?? ICONS[0];
  return renderAppIcon(icon.size, icon.padding);
}
