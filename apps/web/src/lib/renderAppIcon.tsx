import { ImageResponse } from "next/og";
import { LOGO_MARK } from "./logoMark";

export const ICON_BACKGROUND = "#000000";
const MARK_COLOR = "#f6f5f4";
const {
  width: MARK_WIDTH,
  height: MARK_HEIGHT,
  path: MARK_PATH,
  dot: DOT,
} = LOGO_MARK;

/** Padding around the mark, in percent of the mark's larger side. */
export const ICON_PADDING = {
  // Tab icons are tiny, so the mark fills more of the square.
  favicon: 14,
  homeScreen: 22,
  // Keeps the mark inside the maskable safe zone (a circle of 80% diameter).
  maskable: 40,
} as const;

export function AppIconMark({
  size,
  padding,
}: {
  size: number;
  padding: number;
}) {
  const side = Math.max(MARK_WIDTH, MARK_HEIGHT);
  const inset = (padding * side) / 100;
  const tile = side + inset * 2;
  const left = (MARK_WIDTH - side) / 2 - inset;
  const top = (MARK_HEIGHT - side) / 2 - inset;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`${left} ${top} ${tile} ${tile}`}
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect
        x={left}
        y={top}
        width={tile}
        height={tile}
        fill={ICON_BACKGROUND}
      />
      <path d={MARK_PATH} fill={MARK_COLOR} />
      <rect
        x={DOT.x}
        y={DOT.y}
        width={DOT.size}
        height={DOT.size}
        fill={LOGO_MARK.dotColor}
      />
    </svg>
  );
}

export function renderAppIcon(size: number, padding: number) {
  return new ImageResponse(
    <div style={{ display: "flex", width: "100%", height: "100%" }}>
      <AppIconMark size={size} padding={padding} />
    </div>,
    { width: size, height: size },
  );
}
