import { LOGO_MARK } from "../lib/logoMark";

/** The F.1 mark at text size; the letters follow the surrounding text colour. */
export function LogoMark({ className }: { className?: string }) {
  const { width, height, path, dot, dotColor } = LOGO_MARK;
  return (
    <svg
      className={className}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      focusable="false"
    >
      <path d={path} fill="currentColor" />
      <rect
        x={dot.x}
        y={dot.y}
        width={dot.size}
        height={dot.size}
        fill={dotColor}
      />
    </svg>
  );
}
