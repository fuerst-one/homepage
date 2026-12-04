// "F.1" glyph: 3-unit strokes, 5-unit gaps. The 1 starts on the F's
// middle-arm row and is as tall as the F; the middle arm's tip sits right above
// the 1's flag tip, so their parallel 45° cuts line up.
export const LOGO_MARK = {
  width: 22,
  height: 30,
  path: [
    "M0 0H3V19L0 22Z",
    "M0 0H19L16 3H0Z",
    "M0 8H16L13 11H0Z",
    "M19 8H22V27L19 30V11H16Z",
  ].join(""),
  dot: { x: 8, y: 16, size: 6 },
  dotColor: "#c6e985",
} as const;
