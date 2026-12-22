/** Flat, wrapping Web Mercator stage. Offline: NASA Blue Marble; opt-in: OpenFreeMap vectors. */
export const FLAT_MAX_LAT = 85.0511287798066;
export const FLAT_MIN_ZOOM = 0;
export const FLAT_MAX_ZOOM = 18;
export const FLAT_STREET_ORIGIN = 'https://tiles.openfreemap.org';
const fmBound = (n, a, b) => Math.max(a, Math.min(b, n));
const fmWrap = (n) => ((n % 1) + 1) % 1;
export const flatWorldSize = (zoom) => 256 * 2 ** zoom;
export function flatMercator(lat, lon) {
  const radians = fmBound(lat, -FLAT_MAX_LAT, FLAT_MAX_LAT) * Math.PI / 180;
  return { x: fmWrap((lon + 180) / 360), y: fmBound(.5 - Math.asinh(Math.tan(radians)) / (2 * Math.PI), 0, 1) };
}
export function flatGeographic(x, y) {
  return {
    lat: Math.atan(Math.sinh((.5 - fmBound(y, 0, 1)) * 2 * Math.PI)) * 180 / Math.PI,
    lon: fmWrap(x) * 360 - 180
  };
}
const fmLayers = Object.freeze({
  landcover: 0, landuse: 1, park: 2, water: 3, waterway: 4, boundary: 5,
  building: 6, aeroway: 7, transportation: 8, place: 9, water_name: 10, transportation_name: 11
});
const fmMaxBytes = 2 * 1024 * 1024;
const fmCacheLimit = 56;
const fmActiveLimit = 4;
const fmText = new TextDecoder();

class FmPbf {
  constructor(bytes) { this.bytes = bytes; this.at = 0; }
  v() {
    let value = 0, scale = 1;
    for (let n = 0; n < 10 && this.at < this.bytes.length; n++) {
      const byte = this.bytes[this.at++];
      value += (byte & 127) * scale;
      if (!(byte & 128)) {
        if (!Number.isSafeInteger(value)) throw Error('invalid vector tile integer');
        return value;
      }
      scale *= 128;
    }
    throw Error('invalid vector tile varint');
  }
  slice(length = this.v()) {
    if (length > this.bytes.length - this.at) throw Error('truncated vector tile');
    const bytes = this.bytes.subarray(this.at, this.at + length);
    this.at += length;
    return bytes;
  }
  skip(w) {
    if (w === 0) this.v();
    else if (w === 1) this.slice(8);
    else if (w === 2) this.slice();
    else if (w === 5) this.slice(4);
    else throw Error('invalid vector tile wire type');
  }
  fields(fn) {
    while (this.at < this.bytes.length) {
      const key = this.v(), field = Math.floor(key / 8), wire = key % 8;
      if (!field) throw Error('invalid vector tile field');
      if (!fn(field, wire)) this.skip(wire);
    }
  }
}
function fmValue(bytes) {
  let value;
  const reader = new FmPbf(bytes);
  reader.fields((f, w) => {
    if (f === 1 && w === 2) value = fmText.decode(reader.slice());
    else if ([4, 5, 6, 7].includes(f) && w === 0) value = reader.v();
    else return false;
    return true;
  });
  return value;
}
function fmZigZag(value) { return value % 2 ? -(value + 1) / 2 : value / 2; }
function fmGeometry(bytes, extent, type, budget) {
  const r = new FmPbf(bytes), paths = [];
  let x = 0, y = 0, path;
  while (r.at < r.bytes.length) {
    const command = r.v(), id = command % 8, count = Math.floor(command / 8);
    if (!count || count > 50_000 || (id !== 1 && id !== 2 && id !== 7)) throw Error('invalid vector geometry');
    if (id === 7) {
      if (count !== 1 || !path || type !== 3) throw Error('invalid polygon ring');
      continue; // Canvas closes the ring when filling.
    }
    budget.points -= count;
    if (budget.points < 0) throw Error('vector tile geometry limit exceeded');
    for (let i = 0; i < count; i++) {
      x += fmZigZag(r.v()); y += fmZigZag(r.v());
      if (Math.abs(x) > 8 * extent || Math.abs(y) > 8 * extent) throw Error('vector point out of tile bounds');
      if (id === 1) { path = []; paths.push(path); }
      if (!path) throw Error('vector line starts without an anchor');
      path.push(x / extent, y / extent);
    }
  }
  return paths;
}
export function decodeFlatVectorTile(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > fmMaxBytes) throw Error('oversize or invalid vector tile');
  const r = new FmPbf(bytes), layers = Object.create(null), budget = { points: 155_000 };
  r.fields((field, wire) => {
    if (field !== 3 || wire !== 2) return false;
    const layer = new FmPbf(r.slice()), keys = [], values = [], packed = [];
    let name, extent = 4096;
    layer.fields((f, w) => {
      if (f === 1 && w === 2) name = fmText.decode(layer.slice());
      else if (f === 2 && w === 2) packed.push(layer.slice());
      else if (f === 3 && w === 2) keys.push(fmText.decode(layer.slice()));
      else if (f === 4 && w === 2) values.push(fmValue(layer.slice()));
      else if (f === 5 && w === 0) extent = layer.v();
      else return false;
      return true;
    });
    if (!Object.hasOwn(fmLayers, name) || !extent || extent > 65_536) return true;
    if (packed.length > 20_000) throw Error('vector tile feature limit exceeded');
    const features = [];
    for (const packedFeature of packed) {
      const feature = new FmPbf(packedFeature), attrs = Object.create(null);
      let type, geometry;
      feature.fields((f, w) => {
        if (f === 2 && w === 2) {
          const tags = new FmPbf(feature.slice());
          while (tags.at < tags.bytes.length) {
            const key = keys[tags.v()], val = values[tags.v()];
            if (key && (/^name(?::[a-zA-Z\-]+)?$/.test(key) ||
                ['class', 'subclass', 'rank', 'admin_level', 'disputed', 'brunnel'].includes(key))) {
              attrs[key] = typeof val === 'string' ? val.slice(0, 180) : val;
            }
          }
        } else if (f === 3 && w === 0) type = feature.v();
        else if (f === 4 && w === 2) geometry = feature.slice();
        else return false;
        return true;
      });
      if (geometry && type >= 1 && type <= 3) features.push({ type, attrs, paths: fmGeometry(geometry, extent, type, budget) });
    }
    layers[name] = features;
    return true;
  });
  return layers;
}
async function fmLimited(response, limit) {
  if (!response.body) throw Error('missing response stream');
  const reader = response.body.getReader(), parts = [];
  let length = 0;
  try {
    const declared = Number(response.headers.get('content-length'));
    if (declared > limit) throw Error('oversize response');
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) throw Error('oversize response');
      parts.push(value);
    }
  } catch (error) {
    try { await reader.cancel(); } catch {}
    throw error;
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return bytes;
}
const fmRoadStyles = {
  motorway: ['#d6a264', 2.4], trunk: ['#c8a67e', 2.1], primary: ['#baa491', 1.8],
  secondary: ['#a99485', 1.5], tertiary: ['#8f8390', 1.2], minor: ['#746e82', .9],
  service: ['#605c73', .65], track: ['#575465', .55], path: ['#676179', .55],
  rail: ['#a18ba9', .6], transit: ['#8e829b', .6]
};
function fmStroke(ctx, feature, size) {
  for (const p of feature.paths) {
    if (p.length < 4) continue;
    ctx.moveTo(p[0] * size, p[1] * size);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * size, p[i + 1] * size);
    if (feature.type === 3) ctx.closePath();
  }
}
function fmLabelAnchor(feature, entry) {
  const p = feature.paths.reduce((a, v) => (v.length > (a?.length ?? 0)) ? v : a, null);
  if (!p?.length) return null;
  const index = Math.floor(p.length / 4) * 2;
  const u = p[index], v = p[index + 1];
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return null;
  return { x: entry.left + entry.size * u, y: entry.top + entry.size * v };
}

export class FlatMap {
  constructor(canvas, { onStatus = () => {} } = {}) {
    this.canvas = canvas; this.ctx = canvas?.getContext?.('2d', { alpha: false }) ?? null;
    this.onStatus = onStatus; this.status = 'offline';
    this.lat = 0; this.lon = 0; this.zoom = 0; this.width = 1; this.height = 1; this.ratio = 1;
    this.center = flatMercator(0, 0); this.locale = 'en'; this.texture = null;
    this.online = false; this.cache = new Map(); this.active = new Map(); this.raster = new Map();
    this.failed = new Map(); this.epoch = 0; this.tries = 0; this.consecutive = 0;
    this.tileJSON = null; this.tileLevel = 14; this.timer = 0; this.nextTick = Infinity;
    this.open = false; this.stationaryAt = 0; this.retryAfter = 0;
  }
  resize(width, height, pixelRatio = 1) {
    const w = Math.max(1, width), h = Math.max(1, height);
    const ratio = Math.max(1, Math.min(pixelRatio || 1, 2, Math.sqrt(4_000_000 / (w * h))));
    this.width = w; this.height = h; this.ratio = ratio;
    const px = Math.round(w * ratio), py = Math.round(h * ratio);
    if (this.canvas.width !== px) this.canvas.width = px;
    if (this.canvas.height !== py) this.canvas.height = py;
    this.stationaryAt = performance.now() + 140;
  }
  setTexture(image) {
    if (!this.ctx || !image || this.source === image) return;
    const actualW = image.naturalWidth || image.width, actualH = image.naturalHeight || image.height;
    if (!(actualW && actualH)) return;
    this.source = image;
    const texture = this.canvas.ownerDocument.createElement('canvas');
    texture.width = Math.min(4096, actualW); texture.height = Math.min(4096, actualW);
    const reproject = texture.getContext('2d', { alpha: false });
    reproject.imageSmoothingEnabled = true;
    // Row strips cap one-time projection overhead; RGB stays true to the NASA texture.
    for (let y = 0; y < texture.height; y += 2) {
      const y2 = Math.min(y + 2, texture.height);
      const north = flatGeographic(0, y / texture.height).lat;
      const south = flatGeographic(0, y2 / texture.height).lat;
      const sy = (90 - north) * actualH / 180;
      reproject.drawImage(image, 0, sy, actualW, (north - south) * actualH / 180, 0, y, texture.width, y2 - y);
    }
    this.texture = texture; this.draw();
  }
  setLocale(locale) { this.locale = locale || 'en'; }
  setView({lat = this.lat, lon = this.lon, zoom = this.zoom}) {
    if (![lat, lon, zoom].every(Number.isFinite)) return this.view();
    const next = flatMercator(lat, lon);
    const nextZoom = fmBound(zoom, FLAT_MIN_ZOOM, FLAT_MAX_ZOOM);
    if (Math.abs(next.x - this.center.x) > 1e-12 || Math.abs(next.y - this.center.y) > 1e-12 ||
        Math.abs(nextZoom - this.zoom) > 1e-12) this.stationaryAt = performance.now() + 160;
    this.center = next; this.zoom = nextZoom;
    Object.assign(this, flatGeographic(next.x, next.y));
    return this.view();
  }
  view() { return { lat: this.lat, lon: this.lon, zoom: this.zoom }; }
  project(lat, lon) {
    const p = flatMercator(lat, lon), size = flatWorldSize(this.zoom);
    return { x: this.width / 2 + (fmWrap(p.x - this.center.x + .5) - .5) * size,
      y: this.height / 2 + (p.y - this.center.y) * size };
  }
  unproject(x, y) {
    const size = flatWorldSize(this.zoom);
    return flatGeographic(this.center.x + (x - this.width / 2) / size, this.center.y + (y - this.height / 2) / size);
  }
  panBy(dx, dy) {
    const size = flatWorldSize(this.zoom);
    return this.setView({ ...flatGeographic(this.center.x - dx / size, this.center.y - dy / size), zoom: this.zoom });
  }
  zoomAt(zoom, x = this.width / 2, y = this.height / 2) {
    const before = flatWorldSize(this.zoom), next = fmBound(zoom, FLAT_MIN_ZOOM, FLAT_MAX_ZOOM);
    const delta = 1 / before - 1 / flatWorldSize(next);
    return this.setView({ ...flatGeographic(this.center.x + (x - this.width / 2) * delta,
      this.center.y + (y - this.height / 2) * delta), zoom: next });
  }
  setOnline(enabled) {
    const online = !!enabled;
    if (online === this.online) return;
    this.online = online;
    this.epoch++;
    for (const control of this.active.values()) control.abort();
    this.active.clear(); this.cache.clear(); this.raster.clear(); this.failed.clear();
    clearTimeout(this.timer); this.timer = 0; this.nextTick = Infinity;
    this.tileJSON = null; this.open = false; this.retryAfter = 0; this.tries = 0; this.consecutive = 0;
    if (online) this.stationaryAt = performance.now() + 160;
    this.report(online ? 'loading' : 'offline');
    this.draw();
  }
  report(status) {
    if (this.status !== status) { this.status = status; this.onStatus(status); }
  }
  destroy() { this.setOnline(false); this.texture = null; this.source = null; }
  getViewport() {
    const size = flatWorldSize(this.zoom);
    return { size, ox: this.width / 2 - this.center.x * size, oy: this.height / 2 - this.center.y * size };
  }
  paintOffline({ size, ox, oy }) {
    const ctx = this.ctx;
    ctx.fillStyle = '#0a1525';
    ctx.fillRect(0, 0, this.width, this.height);
    if (!this.texture) return;
    const s = this.texture.width, tileY = Math.max(0, oy), bottom = Math.min(this.height, oy + size);
    if (bottom <= tileY) return;
    for (let k = Math.floor(-ox / size); k < (this.width - ox) / size; k++) {
      const tileLeft = ox + k * size, left = Math.max(0, tileLeft), right = Math.min(this.width, tileLeft + size);
      if (right > left) ctx.drawImage(this.texture, (left - tileLeft) * s / size, (tileY - oy) * s / size,
        (right - left) * s / size, (bottom - tileY) * s / size, left, tileY, right - left, bottom - tileY);
    }
  }
  streetTiles({ size, ox, oy }) {
    // At large screens lower the request level until the entire visible rectangle costs at most 32 tiles.
    let z = Math.min(this.tileLevel, Math.floor(this.zoom + .25));
    let n, width, xmin, xmax, ymin, ymax;
    for (;;) {
      n = 2 ** z; width = size / n;
      xmin = Math.floor(-ox / width); xmax = Math.floor((this.width - ox - 1e-6) / width);
      ymin = Math.max(0, Math.floor(-oy / width)); ymax = Math.min(n - 1, Math.floor((this.height - oy - 1e-6) / width));
      if (!z || (xmax - xmin + 1) * Math.max(0, ymax - ymin + 1) <= 32) break;
      z--;
    }
    const entries = [];
    for (let x = xmin; x <= xmax; x++) {
      for (let y = ymin; y <= ymax; y++) {
        const xx = ((x % n) + n) % n, left = ox + x * width, top = oy + y * width;
        entries.push({ id: z + '/' + xx + '/' + y, left, top, size: width,
          priority: (left + width / 2 - this.width / 2) ** 2 + (top + width / 2 - this.height / 2) ** 2 });
      }
    }
    return entries.sort((a, b) => a.priority - b.priority);
  }
  wake(delay) {
    const next = performance.now() + delay;
    if (this.nextTick <= next) return;
    clearTimeout(this.timer); this.nextTick = next;
    this.timer = setTimeout(() => { this.nextTick = Infinity; this.draw(); }, Math.max(0, delay));
  }
  requests(entries) {
    if (this.open) return;
    const now = performance.now(), allowed = Math.min(128, fmCacheLimit * 2);
    const desired = new Set(entries.map(e => e.id));
    for (const [id, control] of this.active) if (id !== 'tilejson' && !desired.has(id)) control.abort();
    if (now < Math.max(this.stationaryAt, this.retryAfter)) {
      this.wake(Math.max(this.stationaryAt, this.retryAfter) - now);
      return;
    }
    if (!this.tileJSON) {
      if (!this.active.has('tilejson')) this.request('tilejson', FLAT_STREET_ORIGIN + '/planet');
      return;
    }
    for (const id of desired) {
      if (this.active.size >= fmActiveLimit || this.tries >= allowed) break;
      if (this.cache.has(id) || this.failed.has(id) || this.active.has(id)) continue;
      this.request(id, this.tileJSON.replace('{z}/{x}/{y}', id));
    }
  }
  async request(id, url) {
    const epoch = this.epoch, control = new AbortController();
    const timeout = setTimeout(() => control.abort('timeout'), 7000);
    this.active.set(id, control);
    if (id !== 'tilejson') this.tries++;
    try {
      const response = await fetch(url, {
        signal: control.signal, mode: 'cors', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer'
      });
      if (response.status === 429 || response.status === 503) {
        this.retryAfter = performance.now() + Math.max(2000, Math.min(30_000, (Number(response.headers.get('Retry-After')) || 5) * 1000));
      }
      if (!response.ok) throw Error('street map request failed');
      const data = await fmLimited(response, id === 'tilejson' ? 96_000 : fmMaxBytes);
      if (epoch !== this.epoch || control.signal.aborted) return;
      if (id === 'tilejson') {
        const info = JSON.parse(fmText.decode(data)), template = info.tiles?.[0];
        if (!/^https:\/\/tiles\.openfreemap\.org\/planet\/[a-zA-Z0-9_\-]+\/\{z\}\/\{x\}\/\{y\}\.pbf$/.test(template)) {
          throw Error('invalid street map tile URL');
        }
        this.tileJSON = template;
        this.tileLevel = Number.isSafeInteger(info.maxzoom) ? fmBound(info.maxzoom, 0, 14) : 14;
      } else {
        const layers = decodeFlatVectorTile(data);
        this.cache.set(id, layers);
        while (this.cache.size > fmCacheLimit) {
          const stale = this.cache.keys().next().value;
          this.cache.delete(stale); this.raster.delete(stale);
        }
      }
      this.consecutive = 0;
    } catch {
      if (epoch !== this.epoch || (control.signal.aborted && control.signal.reason !== 'timeout')) return;
      this.failed.set(id, true);
      if (++this.consecutive >= 4 || id === 'tilejson') this.open = true;
    } finally {
      clearTimeout(timeout);
      if (this.active.get(id) === control) this.active.delete(id);
      if (this.online && this.epoch === epoch) this.wake(35);
    }
  }
  draw() {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.setTransform(this.canvas.width / this.width, 0, 0, this.canvas.height / this.height, 0, 0);
    const viewport = this.getViewport();
    this.paintOffline(viewport);
    if (!this.online) { this.canvas.setAttribute('data-street-tiles','0'); this.canvas.setAttribute('data-street-placeholders','0'); return; }
    const entries = this.streetTiles(viewport);
    const drawn = entries.filter(e => this.cache.has(e.id));
    let covered=0;
    // Reuse any already-drawn parent tile as a temporary placeholder while the
    // requested zoom arrives. No extra fetch and no sharp level flashes.
    for(const e of entries) {
      if(this.cache.has(e.id)) continue;
      const [z,x,y]=e.id.split('/').map(Number);
      for(let step=1;step<=2&&step<=z;step++) {
        const n=2**step,id=(z-step)+'/'+Math.floor(x/n)+'/'+Math.floor(y/n);
        const prior=this.raster.get(id)?.canvas;
        if(!prior) continue;
        const sq=prior.width/n;
        ctx.drawImage(prior,(x%n)*sq,(y%n)*sq,sq,sq,e.left-.28,e.top-.28,e.size+.56,e.size+.56);
        covered++;break;
      }
    }
    this.canvas.setAttribute('data-street-tiles',String(drawn.length));
    this.canvas.setAttribute('data-street-placeholders',String(covered));
    for (const e of drawn) {
      const layers = this.cache.get(e.id);
      this.cache.delete(e.id); this.cache.set(e.id, layers); // Keep visible tiles in the bounded cache.
      const bucket = Math.floor(this.zoom);
      let raster = this.raster.get(e.id);
      if (e.size <= 530) {
        if (raster?.bucket !== bucket) {
          const canvas = this.canvas.ownerDocument.createElement('canvas');
          canvas.width = canvas.height = 512;
          // Bake only vector geometry. Keep labels native and overlay sharp vectors at high overzoom.
          this.paintTile({ left: 0, top: 0, size: 512 }, layers, canvas.getContext('2d'), bucket, 512 / (flatWorldSize(bucket) / 2 ** Number(e.id.split('/', 1)[0])));
          raster = { bucket, canvas };
        } else this.raster.delete(e.id);
        this.raster.set(e.id, raster);
        while (this.raster.size > 24) this.raster.delete(this.raster.keys().next().value);
        ctx.drawImage(raster.canvas, e.left - .28, e.top - .28, e.size + .56, e.size + .56);
      } else this.paintTile(e, layers);
    }
    this.paintLabels(drawn);
    this.requests(entries);
    if (drawn.length || covered) this.report(drawn.length === entries.length ? 'online' : 'partial');
    else if (!entries.length || this.open || (!this.active.size &&
      (entries.every(e => this.failed.has(e.id)) || this.tries >= fmCacheLimit * 2))) this.report('unavailable');
    else this.report('loading');
  }
  paintTile({ left, top, size }, layers, ctx = this.ctx, zoom = this.zoom, strokeScale = 1) {
    ctx.save();
    ctx.beginPath(); ctx.rect(Math.floor(left), Math.floor(top), Math.ceil(left + size) - Math.floor(left),
      Math.ceil(top + size) - Math.floor(top)); ctx.clip();
    ctx.translate(left, top);
    ctx.fillStyle = '#20283a'; ctx.fillRect(-1, -1, size + 2, size + 2);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const fill = (layer, color) => {
      ctx.fillStyle = color;
      for (const f of layers[layer] || []) {
        if (f.type !== 3) continue;
        ctx.beginPath(); fmStroke(ctx, f, size); ctx.fill('evenodd');
      }
    };
    fill('landcover', '#25372f'); fill('landuse', '#2b3146'); fill('park', '#293c34');
    fill('water', '#101f34'); fill('building', '#45445b');
    for (const layer of ['waterway', 'boundary', 'aeroway', 'transportation']) {
      if (layer === 'boundary') ctx.setLineDash([3 * strokeScale, 3 * strokeScale]);
      for (const f of layers[layer] || []) {
        if (layer === 'transportation') {
          const road = Object.hasOwn(fmRoadStyles,f.attrs.class) ? fmRoadStyles[f.attrs.class] : ['#726c80', .8];
          ctx.strokeStyle = road[0]; ctx.lineWidth = road[1] * strokeScale * fmBound(1 + (zoom - 11) * .14, .55, 2.1);
          if ((f.attrs.class === 'path' || f.attrs.class === 'track') && zoom < 11) continue;
          if (zoom < 10 && ['minor', 'service'].includes(f.attrs.class)) continue;
        } else {
          ctx.strokeStyle = layer === 'waterway' ? '#3f586e' : layer === 'boundary' ? '#5e687a' : '#82768d';
          ctx.lineWidth = strokeScale * (layer === 'waterway' ? 1.2 : .85);
          if (layer === 'boundary' && zoom < 9 && Number(f.attrs.admin_level) > 4) continue;
        }
        ctx.beginPath(); fmStroke(ctx, f, size); ctx.stroke();
      }
      if (layer === 'boundary') ctx.setLineDash([]);
    }
    ctx.restore();
  }
  paintLabels(entries) {
    const ctx = this.ctx, labels = [], picked = [], local = this.locale.toLowerCase();
    const requestLocale = local === 'zh-tw' ? 'zh-Hant' : local.startsWith('zh') ? 'zh' : local.split('-')[0];
    for (const e of entries) {
      const layers = this.cache.get(e.id);
      for (const layer of ['place', 'water_name', 'transportation_name']) {
        if (layer === 'transportation_name' && this.zoom < 13) continue;
        for (const f of layers[layer] || []) {
          const label = f.attrs['name:' + requestLocale] || f.attrs.name || f.attrs['name:en'];
          if (!label || typeof label !== 'string') continue;
          const priority = layer === 'place' ? (Number(f.attrs.rank) || 10) : (layer === 'water_name' ? 22 : 35);
          const pt = fmLabelAnchor(f, e);
          if (!pt || pt.x < 0 || pt.x > this.width || pt.y < 0 || pt.y > this.height) continue;
          labels.push({ ...pt, label, priority });
        }
      }
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    for (const l of labels.sort((a, b) => a.priority - b.priority).slice(0, 850)) {
      const major = l.priority < 13;
      ctx.font = (major ? '600 13px ' : '11px ') + 'system-ui, sans-serif';
      const width = Math.min(180, ctx.measureText(l.label).width), half = width / 2 + 5;
      if (l.x - half < 4 || l.x + half > this.width - 4 || l.y < 10 || l.y > this.height - 10) continue;
      if (picked.some(a => (Math.abs(a.x - l.x) < a.half + half && Math.abs(a.y - l.y) < 18) ||
        (a.label === l.label && (a.x - l.x) ** 2 + (a.y - l.y) ** 2 < 115 ** 2))) continue;
      picked.push({ x: l.x, y: l.y, half, label: l.label });
      ctx.lineWidth = 3.5; ctx.strokeStyle = '#151c2b';
      ctx.fillStyle = l.priority < 22 ? '#eff3fb' : l.priority === 22 ? '#a8c6e3' : '#d9c5ac';
      ctx.strokeText(l.label, l.x, l.y, width);
      ctx.fillText(l.label, l.x, l.y, width);
      if (picked.length >= 110) break;
    }
  }
}
