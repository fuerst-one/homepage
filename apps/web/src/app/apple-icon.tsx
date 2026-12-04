import { ICON_PADDING, renderAppIcon } from "../lib/renderAppIcon";

export const runtime = "nodejs";
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return renderAppIcon(size.width, ICON_PADDING.homeScreen);
}
