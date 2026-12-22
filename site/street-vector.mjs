/** Size-bounded MVT parser shared by the renderer and street worker. */
export const fmMaxBytes = 2 * 1024 * 1024;
const vectorText = new TextDecoder();
const fmLayers = Object.freeze({
  landcover: 0, landuse: 1, park: 2, water: 3, waterway: 4, boundary: 5,
  building: 6, aeroway: 7, transportation: 8, place: 9, water_name: 10, transportation_name: 11
});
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
    if (f === 1 && w === 2) value = vectorText.decode(reader.slice());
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
      if (f === 1 && w === 2) name = vectorText.decode(layer.slice());
      else if (f === 2 && w === 2) packed.push(layer.slice());
      else if (f === 3 && w === 2) keys.push(vectorText.decode(layer.slice()));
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
