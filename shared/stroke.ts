// Freihand-Striche: aus den Punkten eines Strichs wird ein gefüllter Umriss – auf dem Board wie im Export.
import { getStroke } from 'perfect-freehand';

/** Punkte [x0,y0,x1,y1,…] → gefüllter SVG-Pfad mit natürlicher Strichstärke. */
export function strokePath(flat: number[], size: number, marker = false): string {
  const pts: number[][] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) pts.push([flat[i], flat[i + 1]]);
  if (!pts.length) return '';
  const outline = getStroke(pts, marker
    ? { size, thinning: 0, smoothing: 0.6, streamline: 0.4, simulatePressure: false, last: true }
    : { size, thinning: 0.55, smoothing: 0.55, streamline: 0.45, simulatePressure: true, last: true });
  if (!outline.length) return '';
  const f = (n: number) => n.toFixed(1);
  let d = `M${f(outline[0][0])} ${f(outline[0][1])} Q`;
  for (let i = 0; i < outline.length; i++) {
    const [x0, y0] = outline[i];
    const [x1, y1] = outline[(i + 1) % outline.length];
    d += ` ${f(x0)} ${f(y0)} ${f((x0 + x1) / 2)} ${f((y0 + y1) / 2)}`;
  }
  return d + ' Z';
}
