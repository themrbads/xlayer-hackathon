// A QR code drawn as inline SVG. Always dark on light so it scans in the dark theme too.
import { useMemo } from "react";
import { qrMatrix } from "./qrcode";

const QUIET = 4; // modules of empty border the spec asks for

export function Qr({ text, size = 200, label }: { text: string; size?: number; label: string }) {
  const grid = useMemo(() => {
    try { return qrMatrix(text); } catch { return null; }
  }, [text]);
  if (!grid) return null;
  const n = grid.length + QUIET * 2;
  // One path: a 1x1 square per dark module.
  let d = "";
  grid.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x + QUIET} ${y + QUIET}h1v1h-1z`; }));
  return (
    <svg role="img" aria-label={label} width={size} height={size} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges">
      <rect width={n} height={n} fill="#ffffff" />
      <path d={d} fill="#14171c" />
    </svg>
  );
}
