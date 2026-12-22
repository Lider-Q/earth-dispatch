import { orbitUnproject, wrapLongitude } from './orbit.mjs';

const toRad = Math.PI / 180;
const gClamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function zoomWheelFactor(delta, mode, pageHeight) {
  const px = delta * (mode === 1 ? 16 : mode === 2 ? pageHeight : 1);
  return Math.exp(-gClamp(px, -240, 240) * .00175);
}

export function screenToOrbit(x, y, geometry, lon, lat) {
  const [cx, cy, radius] = geometry;
  const u = (x - cx) / radius, v = (cy - y) / radius;
  const d = u * u + v * v;
  return d <= 1 ? orbitUnproject(u, v, Math.sqrt(1 - d), lon, lat) : null;
}

// Solve for a north-up camera with a fixed screen anchor, rather than applying
// an approximate linear translation. At the rim and poles the requested point
// can be unreachable after zooming out; use the nearest feasible orientation.
export function placeOrbitAnchor(geo, x, y, geometry, oldLat) {
  const [cx, cy, radius] = geometry;
  let u = (x - cx) / radius, v = (cy - y) / radius;
  const len = Math.hypot(u, v), cl = Math.cos(geo[1] * toRad);
  const fit = Math.min(1, .995 / (len || 1), Math.max(1e-7, cl * .9999) / (Math.abs(u) || 1e-7));
  u *= fit; v *= fit;
  const z = Math.sqrt(Math.max(0, 1 - u*u - v*v));
  const offset = Math.atan2(v, z);
  const sine = gClamp(Math.sin(geo[1] * toRad) / Math.hypot(v, z), -1, 1);
  const main = Math.asin(sine);
  const poles = [main, Math.PI - main, -Math.PI - main].map(p => (p - offset) / toRad);
  const valid = poles.filter(p => Math.abs(p) <= 90);
  const lat = valid.length
    ? valid.reduce((a, b) => Math.abs(b - oldLat) < Math.abs(a - oldLat) ? b : a)
    : gClamp(poles[0], -90, 90);
  const lon = wrapLongitude(geo[0] - Math.atan2(u, z*Math.cos(lat*toRad) - v*Math.sin(lat*toRad)) / toRad);
  return [lon, lat];
}
