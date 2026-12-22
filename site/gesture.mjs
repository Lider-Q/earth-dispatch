import { orbitUnproject, wrapLongitude } from './orbit.mjs';
import { FLAT_MAX_LAT, MAP_EARTH_RADIUS, flatMercator, flatGeographic, flatWorldSize } from './flat-map.mjs';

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

export function globeHandoffScale(baseRadius, cap) {
  // Approximately 3.15 km/CSS px at the spherical center. A narrow
  // viewport or a software renderer can use its natural limit earlier.
  return Math.min(cap * .9, Math.max(4.7, MAP_EARTH_RADIUS / (Math.max(1,baseRadius) * 3150)));
}
// Only numerical noise is ignored. Input direction, not a second visible
// scale threshold or an animation timer, determines which way to hand off.
export const PROJECTION_EPSILON = 1e-6;
export const projectionIn = (ground,edge) => ground < edge*(1-PROJECTION_EPSILON);
export const projectionOut = (ground,edge) => ground >= edge*(1+PROJECTION_EPSILON);
export function flatScaleForOrbit(radius, latitude) {
  return Math.log2(Math.max(256,2*Math.PI*radius*Math.cos(gClamp(latitude,-FLAT_MAX_LAT,FLAT_MAX_LAT)*toRad))/256);
}
export function placeFlatAnchor(geo, x, y, width, height, zoom) {
  const {x:u,y:v}=flatMercator(geo[1],geo[0]), world=flatWorldSize(zoom);
  return {...flatGeographic(u+(width/2-x)/world,v+(height/2-y)/world), zoom};
}

// Reconcile the scale-bar's new center after an anchored projection change.
// Near the poles that center may be many degrees from the cursor. A zoom-in
// must not suddenly show a wider scale there just because the projection changed.
export function placeFlatHandoff(geo,x,y,width,height,radius,minZoom,maxZoom) {
  let zoom=gClamp(flatScaleForOrbit(radius,geo[1]),minZoom,maxZoom);
  for(let n=0;n<6;n++) {
    const view=placeFlatAnchor(geo,x,y,width,height,zoom);
    const next=gClamp(flatScaleForOrbit(radius,view.lat),minZoom,maxZoom);
    if(next<=zoom+1e-5)return view;
    zoom=next;
  }
  return placeFlatAnchor(geo,x,y,width,height,zoom);
}
