/** Flat, wrapping Web Mercator stage. NASA Blue Marble and scale-based OpenFreeMap vectors. */
import { mapPlaces } from './place-data.mjs';
import { placeName } from './place-finder.mjs';
import { DETAIL_COLS, DETAIL_ROWS, DETAIL_SIZE, DETAIL_PAD } from './globe-detail.mjs';
export const FLAT_MAX_LAT = 85.0511287798066;
export const FLAT_MIN_ZOOM = 0;
export const FLAT_MAX_ZOOM = 18;
export const FLAT_STREET_ORIGIN = 'https://tiles.openfreemap.org';
const fmBound = (n, a, b) => Math.max(a, Math.min(b, n));
const fmWrap = (n) => ((n % 1) + 1) % 1;
export const flatWorldSize = (zoom) => 256 * 2 ** zoom;
export const MAP_EARTH_RADIUS = 6378137;
export const MAP_SCALE_PIXELS = 100;
export const STREET_SCALE_METERS = 100_000;
// The shared edge of the 100 km band: a 200 km label just fits again.
export const STREET_SCALE_EDGE_MPP = 2 * STREET_SCALE_METERS / MAP_SCALE_PIXELS;
const streetPreviewSpan = 425_000;
export function flatMetersPerPixel(zoom, latitude) {
  return 2*Math.PI*MAP_EARTH_RADIUS * Math.cos(fmBound(latitude,-FLAT_MAX_LAT,FLAT_MAX_LAT)*Math.PI/180) / flatWorldSize(zoom);
}
export function mapScaleMeters(metersPerPixel) {
  const limit=metersPerPixel*MAP_SCALE_PIXELS;
  // The conventional 1–2–5 label must fit the bar, e.g. 100 km once 200 km no longer fits.
  if(!(limit>0&&Number.isFinite(limit))) return 0;
  const exponent=10**Math.floor(Math.log10(limit));
  return (limit>=5*exponent?5:limit>=2*exponent?2:1)*exponent;
}
export function streetScaleBlend(metersPerPixel) {
  const span=metersPerPixel*MAP_SCALE_PIXELS;
  if(!(span>0&&Number.isFinite(span)))return 0;
  if(mapScaleMeters(metersPerPixel)<=STREET_SCALE_METERS) return 1;
  if(span>=streetPreviewSpan)return 0;
  // The preview is part of the visible map, not a fetch for an offscreen camera.
  return .25+(fmStreetPendingOpacity-.25)*fmBound((streetPreviewSpan-span)/(streetPreviewSpan-2*STREET_SCALE_METERS),0,1);
}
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
const fmEarlyLimit = 18;
const fmMinMotionGap = 160;
const fmStreetFadeMs = 165;
const fmStreetPendingOpacity = .84;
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
  motorway:['#ffdd9a',2.55,'#d8bb83'],trunk:['#ffebbb',2.15,'#e0cda1'],primary:['#fff0c9',1.85,'#d9cba9'],
  secondary:['#fffdf5',1.7,'#d5d2c7'],tertiary:['#fffefa',1.4,'#d5d3cd'],minor:['#fff',1.05,'#d3d5d1'],
  service:['#fcfcfb',.72,'#d7d8d6'],track:['#b3b9a4',.65],path:['#afbc9e',.53], rail:['#a3a5ad',.60],
  transit:['#82899b',.64], ferry:['#5c91ae',.64]
};
function fmStroke(ctx, feature, size) {
  for (const p of feature.paths) {
    if (p.length < 4) continue;
    ctx.moveTo(p[0] * size, p[1] * size);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * size, p[i + 1] * size);
    if (feature.type === 3) ctx.closePath();
  }
}
const fmPaths = new WeakMap();
function fmPath(ctx,f) {
  if(typeof Path2D==='undefined'){ctx.beginPath();fmStroke(ctx,f,1);return null;}
  let path=fmPaths.get(f);
  if(!path){path=new Path2D();fmStroke(path,f,1);fmPaths.set(f,path);}
  return path;
}
const fmLabelPositions = new WeakMap();
function fmLabelAnchor(feature, entry) {
  let anchor=fmLabelPositions.get(feature);
  if(anchor===undefined){
    const p=feature.paths.reduce((a,v)=>v.length>(a?.length??0)?v:a,null);
    const index=p?.length?Math.floor(p.length/4)*2:0;
    const u=p?.[index],v=p?.[index+1];
    anchor=u>=0&&u<1&&v>=0&&v<1?[u,v]:null;
    fmLabelPositions.set(feature,anchor);
  }
  return anchor?{x:entry.left+entry.size*anchor[0],y:entry.top+entry.size*anchor[1]}:null;
}

export class FlatMap {
  constructor(canvas, { onStatus = () => {} } = {}) {
    this.canvas = canvas; this.ctx = canvas?.getContext?.('2d', { alpha: false }) ?? null;
    this.onStatus = onStatus; this.status = 'offline';
    this.lat = 0; this.lon = 0; this.zoom = 0; this.width = 1; this.height = 1; this.ratio = 1;
    this.center = flatMercator(0, 0); this.locale = 'en'; this.texture = null;
    this.labelWidths=new Map();
    this.online = false; this.cache = new Map(); this.active = new Map(); this.raster = new Map();
    this.failed = new Map(); this.epoch = 0; this.tries = 0; this.consecutive = 0;
    this.tileJSON = null; this.tileLevel = 14;
    this.networkAvailable=globalThis.navigator?.onLine!==false;
    this.reduceMotion=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    this.streetsSealed=false;this.streetsFadeAt=null; this.timer = 0; this.nextTick = Infinity;
    this.open = false; this.stationaryAt = 0; this.retryAfter = 0;
    this.suspended=false;this.earlyTries=0;this.earlyNext=0;this.earlyActive=new Set();
    this.earlyReady=new Set();this.firstEarlyVisible=0;this.textureToken=0;
    this.localDetail=new Map();this.localWanted=new Set();this.localPending=new Set();this.localFailed=new Set();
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
    this.warm();
  }
  warm() {
    if(!this.ctx||this.warmed)return;
    this.warmed=true;
    const token=++this.textureToken;
    // Decode in parallel at low priority with the globe's required JPEG.
    // There is no high-resolution reprojection/upload on the switch path.
    void (async()=>{
      try {
        const flat=new Image();flat.decoding='async';flat.fetchPriority='low';
        const packed=document.getElementById('flat-texture');
        flat.src=packed?'data:image/webp;base64,'+packed.content.textContent.trim():'./assets/flat-blue-marble.webp';
        await flat.decode();
        if(token!==this.textureToken||flat.width!==2048||flat.height!==2048)return;
        this.texture=flat;
        this.canvas.setAttribute('data-flat-overview','ready');
        if(!this.suspended)this.draw();
      } catch { /* The original NASA image remains an independent fallback. */ }
    })();
  }
  sourceY(y, sourceHeight) {
    return (.5-Math.atan(Math.sinh((.5-fmBound(y,0,1))*2*Math.PI))/Math.PI)*sourceHeight;
  }
  setLocale(locale) {
    if(this.locale!==(locale||'en'))this.labelWidths.clear();
    this.locale=locale||'en';
  }
  labelWidth(font,text) {
    const key=font+'\u0000'+text;
    let width=this.labelWidths.get(key);
    if(width===undefined){
      width=this.ctx.measureText(text).width;
      this.labelWidths.set(key,width);
      if(this.labelWidths.size>768)this.labelWidths.delete(this.labelWidths.keys().next().value);
    }
    return width;
  }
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
    this.streetsSealed=false;this.streetsFadeAt=null;
    this.epoch++;
    this.stopRequests();
    this.cache.clear(); this.raster.clear(); this.failed.clear();
    this.earlyReady.clear();this.earlyTries=0;this.earlyNext=0;this.firstEarlyVisible=0;
    this.tileJSON = null; this.open = false; this.retryAfter = 0; this.tries = 0; this.consecutive = 0;
    this.canvas?.setAttribute('data-street-metadata',online?'idle':'off');
    if (online) {
      this.stationaryAt = performance.now() + 160;
      this.prepareStreets();
    }
    this.report(online ? 'standby' : 'offline');
    this.draw();
  }
  prepareStreets() {
    if(!this.online||!this.networkAvailable||this.tileJSON||this.open||this.active.has('tilejson'))return;
    this.canvas?.setAttribute('data-street-metadata','connecting');
    // Just the provider descriptor. It contains no coordinate and returns while 3D is on screen.
    void this.request('tilejson',FLAT_STREET_ORIGIN+'/planet',false,true);
  }
  networkChanged(available) {
    if(available===this.networkAvailable)return;
    this.networkAvailable=available;
    if(!this.online)return;
    if(!available) {
      this.stopRequests();
      if(!this.tileJSON)this.canvas?.setAttribute('data-street-metadata','unavailable');
    } else {
      this.open=false;this.failed.clear();this.consecutive=0;this.retryAfter=0;
      this.prepareStreets();
    }
    this.draw();
  }
  report(status) {
    if (this.status !== status) { this.status = status; this.onStatus(status); }
  }
  stopRequests(keepMetadata=false) {
    for(const [id,control] of this.active) {
      if(keepMetadata&&id==='tilejson')continue;
      control.abort();this.active.delete(id);
    }
    this.earlyActive.clear();
    clearTimeout(this.timer);this.timer=0;this.nextTick=Infinity;
  }
  setSuspended(suspended) {
    if(Boolean(suspended)===this.suspended)return;
    this.suspended=Boolean(suspended);
    if(this.suspended){this.stopRequests(true);this.localWanted.clear();}
  }
  destroy() { this.setOnline(false); this.textureToken++;this.texture = null; this.source = null; }
  getViewport() {
    const size = flatWorldSize(this.zoom);
    return { size, ox: this.width / 2 - this.center.x * size, oy: this.height / 2 - this.center.y * size };
  }
  paintOffline({ size, ox, oy }) {
    const ctx = this.ctx;
    ctx.fillStyle = '#0a1525';
    ctx.fillRect(0, 0, this.width, this.height);
    if (!this.texture&&!this.source) return;
    const tileY = Math.max(0, oy), bottom = Math.min(this.height, oy + size);
    if (bottom <= tileY) return;
    for (let k = Math.floor(-ox / size); k < (this.width - ox) / size; k++) {
      const tileLeft = ox + k * size, left = Math.max(0, tileLeft), right = Math.min(this.width, tileLeft + size);
      if (right <= left) continue;
      if(this.texture) {
        const s=this.texture.width;
        ctx.drawImage(this.texture,(left-tileLeft)*s/size,(tileY-oy)*s/size,(right-left)*s/size,(bottom-tileY)*s/size,
          left,tileY,right-left,bottom-tileY);
      } else {
        const sw=this.source.naturalWidth||this.source.width,sh=this.source.naturalHeight||this.source.height;
        const sx=(left-tileLeft)*sw/size, span=(right-left)*sw/size;
        for(let y=tileY;y<bottom;y+=10) {
          const down=Math.min(bottom,y+10);
          const sy=this.sourceY((y-oy)/size,sh),end=this.sourceY((down-oy)/size,sh);
          ctx.drawImage(this.source,sx,sy,span,end-sy,left,y,right-left,down-y);
        }
      }
    }
  }
  highLocalEntries({size,ox,oy}) {
    const choices=[];
    const width=size/DETAIL_COLS;
    const first=Math.floor(-ox/width), last=Math.ceil((this.width-ox)/width);
    for(let row=0;row<DETAIL_ROWS;row++){
      const north=90-180*row/DETAIL_ROWS,south=north-180/DETAIL_ROWS;
      const a=oy+flatMercator(north,0).y*size,b=oy+flatMercator(south,0).y*size;
      const top=Math.max(a,0),bottom=Math.min(b,this.height);
      if(bottom<=top)continue;
      for(let col=first;col<last;col++){
        const left=ox+col*width,x0=Math.max(left,0),x1=Math.min(left+width,this.width);
        const id=row*DETAIL_COLS+((col%DETAIL_COLS)+DETAIL_COLS)%DETAIL_COLS;
        const priority=(left+width/2-this.width/2)**2+((a+b)/2-this.height/2)**2;
        choices.push({id,north,x0,x1,left,top,bottom,width,priority});
      }
    }
    return choices.sort((a,b)=>a.priority-b.priority).slice(0,10);
  }
  drawHighLocal(viewport, streetBlend) {
    // The same offline NASA detail set used by the globe, not street tiles.
    if(this.zoom<5.35||streetBlend===1&&this.status==='online'){
      this.localWanted.clear();this.canvas.setAttribute('data-flat-detail','0');return;
    }
    const {oy,size}=viewport;
    const entries=this.highLocalEntries(viewport);
    this.localWanted=new Set(entries.map(e=>e.id));
    let rendered=0;
    for(const t of entries){
      const image=this.localDetail.get(t.id);
      if(!image)continue;
      rendered++;
      this.localDetail.delete(t.id);this.localDetail.set(t.id,image);
      const sx=DETAIL_PAD+(t.x0-t.left)*DETAIL_SIZE/t.width;
      const sw=(t.x1-t.x0)*DETAIL_SIZE/t.width;
      const sy=py=>DETAIL_PAD+(t.north-flatGeographic(0,(py-oy)/size).lat)*DETAIL_SIZE/(180/DETAIL_ROWS);
      for(let y=t.top;y<t.bottom;y+=10){
        const y2=Math.min(t.bottom,y+10),start=sy(y),stop=sy(y2);
        if(stop>start)this.ctx.drawImage(image,sx,start,sw,stop-start,t.x0,y,t.x1-t.x0+.27,y2-y+.27);
      }
    }
    this.canvas.setAttribute('data-flat-detail',String(rendered));
    this.loadHighLocal();
  }
  loadHighLocal() {
    if(this.suspended)return;
    for(const id of this.localWanted){
      if(this.localPending.size>=2)break;
      if(this.localDetail.has(id)||this.localPending.has(id)||this.localFailed.has(id))continue;
      this.localPending.add(id);
      void (async()=>{
        try{
          const art=new Image(),blob=document.getElementById('detail-tile-'+id);art.decoding='async';art.fetchPriority='low';
          art.src=blob?'data:image/webp;base64,'+blob.content.textContent.trim():'./assets/detail/'+String(id).padStart(3,'0')+'.webp';
          await art.decode();
          if(art.width!==DETAIL_SIZE+2*DETAIL_PAD||art.height!==art.width)throw Error('Unexpected detail tile size');
          if(this.localWanted.has(id)&&!this.suspended){
            this.localDetail.set(id,art);
            while(this.localDetail.size>10)this.localDetail.delete(this.localDetail.keys().next().value);
          }
        }catch {this.localFailed.add(id);}
        finally{
          this.localPending.delete(id);
          if(this.localWanted.has(id)&&!this.suspended)this.wake(15);
          else this.loadHighLocal();
        }
      })();
    }
  }
  streetTiles({ size, ox, oy }) {
    // At large screens lower the request level until the entire visible rectangle costs at most 32 tiles.
    // Use one regional source level through the 100 km handoff. Reuse the
    // painted preview instead of canceling it for sharper tiles at the cutover.
    // Stay in the current, actually visible rectangle at this level.
    const regional=flatMetersPerPixel(this.zoom,this.lat)*MAP_SCALE_PIXELS>=135_000;
    const level=regional?Math.log2(flatMetersPerPixel(0,this.lat)/2400):this.zoom+.25;
    let z=fmBound(Math.floor(level),0,this.tileLevel);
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
    if (this.open||this.suspended||!this.online||!this.networkAvailable) return;
    const now = performance.now(), allowed = fmCacheLimit*2;
    const desired = new Set(entries.map(e => e.id));
    this.canvas.setAttribute('data-street-wanted',Array.from(desired).join(' '));
    for (const [id, control] of this.active) if (id !== 'tilejson' && !desired.has(id)) control.abort();
    if(!desired.size)return;
    if(now<this.retryAfter) {this.wake(this.retryAfter-now);return;}
    if (!this.tileJSON) {
      this.prepareStreets();
      return;
    }
    const moving=now<this.stationaryAt;
    if(moving)this.wake(this.stationaryAt-now);
    const earlyMoving=moving&&this.cache.size>0;
    if(earlyMoving&&(now<this.earlyNext||this.earlyActive.size||this.earlyTries>=fmEarlyLimit||
       this.active.size||this.tries>=allowed-32))return;
    // Allow one cold batch of the four nearest already-visible tiles while
    // zooming. No repeated cold batches until the view settles.
    if(moving&&!earlyMoving&&this.tries>=fmActiveLimit)return;
    for (const id of desired) {
      if (this.active.size >= fmActiveLimit || (moving&&!earlyMoving&&this.tries>=fmActiveLimit) || this.tries>=allowed) break;
      if (this.cache.has(id) || this.failed.has(id) || this.active.has(id)) continue;
      // This is early rendering of an already visible tile, never a request
      // for a hypothetical future viewport. Keep one low-priority edge flight.
      this.request(id,this.tileJSON.replace('{z}/{x}/{y}',id),earlyMoving);
      if(earlyMoving)break;
    }
  }
  async request(id, url, early=false, lowPriority=false) {
    const epoch = this.epoch, control = new AbortController();
    const timeout = setTimeout(() => control.abort('timeout'), 7000);
    this.active.set(id, control);
    if (id !== 'tilejson') this.tries++;
    if(early){this.earlyActive.add(id);this.earlyTries++;this.earlyNext=performance.now()+fmMinMotionGap;}
    if(this.canvas) this.canvas.setAttribute('data-street-early',String(this.earlyTries));
    try {
      const response = await fetch(url, {
        signal: control.signal, mode: 'cors', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        cache:'no-store',priority:early||lowPriority?'low':'high'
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
        this.canvas?.setAttribute('data-street-metadata','ready');
      } else {
        const layers = decodeFlatVectorTile(data);
        this.cache.set(id, layers);
        if(early)this.earlyReady.add(id);
        while (this.cache.size > fmCacheLimit) {
          const stale = this.cache.keys().next().value;
          this.cache.delete(stale); this.raster.delete(stale);this.earlyReady.delete(stale);
        }
      }
      if(!early)this.consecutive = 0;
    } catch {
      if (epoch !== this.epoch || (control.signal.aborted && control.signal.reason !== 'timeout')) return;
      if(!early){
        this.failed.set(id, true);
        if (++this.consecutive >= 4 || id === 'tilejson') this.open = true;
        if(id==='tilejson')this.canvas?.setAttribute('data-street-metadata','unavailable');
      }
    } finally {
      clearTimeout(timeout);
      if (this.active.get(id) === control) { this.active.delete(id);this.earlyActive.delete(id); }
      if (this.online && !this.suspended && this.epoch === epoch) this.wake(35);
    }
  }
  draw() {
    const ctx = this.ctx;
    if (!ctx||this.suspended) return;
    ctx.setTransform(this.canvas.width / this.width, 0, 0, this.canvas.height / this.height, 0, 0);
    const viewport = this.getViewport();
    const metersPerPixel=flatMetersPerPixel(this.zoom,this.lat);
    const streetBlend=this.online?streetScaleBlend(metersPerPixel):0;
    if(streetBlend<1) {this.streetsSealed=false;this.streetsFadeAt=null;}
    if (!streetBlend) {
      this.paintOffline(viewport);
      this.drawHighLocal(viewport,0);
      if(this.streetVisible)this.stopRequests(true);
      this.streetVisible=false;
      this.canvas.setAttribute('data-basemap','satellite');
      this.canvas.setAttribute('data-street-blend','0');
      this.canvas.setAttribute('data-street-wanted','');
      this.canvas.setAttribute('data-street-tiles','0');this.canvas.setAttribute('data-street-placeholders','0');
      this.paintOfflinePlaces();
      this.report(this.online?'standby':'offline');return;
    }
    this.streetVisible=true;
    this.canvas.setAttribute('data-street-blend',String(streetBlend));
    const entries = this.streetTiles(viewport);
    const drawn = entries.filter(e => this.cache.has(e.id));
    let opacity=streetBlend;
    if(streetBlend===1) {
      const time=performance.now();
      if(!this.streetsSealed&&entries.length&&drawn.length===entries.length) {
        this.streetsSealed=true;this.streetsFadeAt=this.reduceMotion?.matches?null:time;
      }
      if(!this.reduceMotion?.matches) {
        // Do not reveal a row of solid blocks across the fallback while the
        // first street viewport is incomplete. Blend it in as a single step.
        if(!this.streetsSealed)opacity=fmStreetPendingOpacity;
        else if(this.streetsFadeAt!==null) {
          const progress=fmBound((time-this.streetsFadeAt)/fmStreetFadeMs,0,1);
          opacity=fmStreetPendingOpacity+(1-fmStreetPendingOpacity)*progress;
          if(progress<1)this.wake(24);
          else this.streetsFadeAt=null;
        }
      }
    }
    // Complete opaque street geometry covers the entire plane. Drawing a
    // satellite backdrop (especially the row-warped high detail) is redundant
    // there, but remains mandatory for partial tiles and off-world margins.
    if(opacity<1||!entries.length||drawn.length!==entries.length||viewport.oy>0||viewport.oy+viewport.size<this.height) {
      this.paintOffline(viewport);
      this.drawHighLocal(viewport,0);
    } else {
      this.localWanted.clear();
      this.canvas.setAttribute('data-flat-detail','0');
    }
    ctx.save();ctx.globalAlpha=opacity;
    for(const e of drawn)if(this.earlyReady.delete(e.id))this.firstEarlyVisible++;
    this.canvas.setAttribute('data-street-early-visible',String(this.firstEarlyVisible));
    let covered=0;
    // Reuse any already-drawn parent tile as a temporary placeholder while the
    // requested zoom arrives. No extra fetch and no sharp level flashes.
    for(const e of entries) {
      if(this.cache.has(e.id)) continue;
      const [z,x,y]=e.id.split('/').map(Number);
      let filling=false;
      for(let step=1;step<=2&&step<=z;step++) {
        const n=2**step,id=(z-step)+'/'+Math.floor(x/n)+'/'+Math.floor(y/n);
        const prior=this.raster.get(id)?.canvas;
        if(!prior) continue;
        const sq=prior.width/n;
        ctx.drawImage(prior,(x%n)*sq,(y%n)*sq,sq,sq,e.left-.28,e.top-.28,e.size+.56,e.size+.56);
        covered++;filling=true;break;
      }
      // Zooming out can still reuse the already visible higher-resolution roads.
      // The background can show through wherever not even a child was cached.
      if(!filling && z<this.tileLevel)for(let dx=0;dx<2;dx++)for(let dy=0;dy<2;dy++) {
        const prior=this.raster.get((z+1)+'/'+(x*2+dx)+'/'+(y*2+dy))?.canvas;
        if(!prior) continue;
        const n=e.size/2;
        ctx.drawImage(prior,e.left+dx*n-.21,e.top+dy*n-.21,n+.42,n+.42);
        if(!filling){covered++;filling=true;}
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
    if(drawn.length) this.paintLabels(drawn);
    ctx.restore();
    if(!drawn.length&&!covered)this.paintOfflinePlaces();
    this.canvas.setAttribute('data-basemap',drawn.length||covered?(streetBlend===1?'streets':'mixed'):'satellite');
    this.requests(entries);
    if (drawn.length || covered) this.report(drawn.length === entries.length ? (streetBlend===1?'online':'preview') : 'partial');
    else if (!entries.length || this.open || !this.networkAvailable || (!this.active.size &&
      (entries.every(e => this.failed.has(e.id)) || this.tries >= fmCacheLimit * 2))) this.report('unavailable');
    else this.report('loading');
  }
  paintTile({ left, top, size }, layers, ctx = this.ctx, zoom = this.zoom, strokeScale = 1) {
    ctx.save();
    ctx.beginPath(); ctx.rect(Math.floor(left), Math.floor(top), Math.ceil(left + size) - Math.floor(left),
      Math.ceil(top + size) - Math.floor(top)); ctx.clip();
    ctx.translate(left, top);
    ctx.fillStyle = '#f2f3ed'; ctx.fillRect(-1, -1, size + 2, size + 2);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Reuse normalized native paths across pan, tile baking and vector overzoom.
    ctx.scale(size,size);
    const lineScale=strokeScale/size;
    const fill = (layer, color) => {
      ctx.fillStyle = color;
      for (const f of layers[layer] || []) {
        if (f.type !== 3) continue;
        const path=fmPath(ctx,f);if(path)ctx.fill(path,'evenodd');else ctx.fill('evenodd');
      }
    };
    fill('landcover', '#e1ebd7'); fill('landuse', '#efece7'); fill('park', '#d8e8ce');
    fill('water', '#beddec');
    if(zoom>=13) fill('building', '#e1ded6');
    for (const layer of ['waterway', 'boundary', 'aeroway']) {
      if (layer === 'boundary') ctx.setLineDash([3*lineScale,3*lineScale]);
      for (const f of layers[layer] || []) {
        ctx.strokeStyle = layer === 'waterway' ? '#a3cce0' : layer === 'boundary' ? '#b6b5b0' : '#bdc1ce';
        ctx.lineWidth = (layer === 'waterway' ? 1.15 : .8)*lineScale;
        if(layer==='boundary'&&zoom<10&&Number(f.attrs.admin_level)>4)continue;
        const path=fmPath(ctx,f);if(path)ctx.stroke(path);else ctx.stroke();
      }
      if(layer==='boundary')ctx.setLineDash([]);
    }
    const roads=layers.transportation||[];
    const rank={'ferry':0,'path':1,'track':1,'rail':2,'transit':2,'service':3,'minor':4,'tertiary':5,'secondary':6,'primary':7,'trunk':8,'motorway':9};
    const style=f=>Object.hasOwn(fmRoadStyles,f.attrs.class)?fmRoadStyles[f.attrs.class]:fmRoadStyles.minor;
    const order=f=>Object.hasOwn(rank,f.attrs.class)?rank[f.attrs.class]:4;
    const batches=Array.from({length:10},()=>[]);
    for(const r of roads) {
      const level=order(r);
      if(level<=1&&zoom<13||level===3&&zoom<14||level===4&&zoom<12||level===5&&zoom<10||
         level===6&&zoom<8||level===7&&zoom<6)continue;
      batches[level].push(r);
    }
    const drawRoad=f=>{
      const [color,width,casing]=style(f);
      const w=width*fmBound(.85+(zoom-12)*.105,.47,1.6)*lineScale;
      const path=fmPath(ctx,f),stroke=()=>path?ctx.stroke(path):ctx.stroke();
      if(casing){ctx.strokeStyle=casing;ctx.lineWidth=w+1.05*lineScale;stroke();}
      ctx.strokeStyle=color;ctx.lineWidth=w;stroke();
    };
    for(const batch of batches)for(const road of batch)drawRoad(road);
    ctx.restore();
  }
  paintOfflinePlaces(){
    const ctx=this.ctx,maxRank=this.zoom<2.1?0:this.zoom<3.5?2:this.zoom<5.1?4:10;
    const picks=[],limit=this.zoom<4?35:55;
    ctx.font=(this.zoom<4?'600 12px':'640 13px')+' system-ui,sans-serif';
    ctx.textBaseline='middle';ctx.textAlign='center';
    for(const city of mapPlaces) {
      if(city[3]>maxRank)break;
      const {x,y}=this.project(city[2],city[1]);
      if(x<25||x>this.width-25||y<33||y>this.height-20)continue;
      const name=placeName(city,this.locale),w=Math.min(125,this.labelWidth(ctx.font,name))/2+9;
      if(x-w<8||x+w>this.width-8||picks.some(row=>Math.abs(row[0]-x)<row[2]+w&&Math.abs(row[1]-y)<22))continue;
      picks.push([x,y,w]);
      ctx.fillStyle='#edf9ff';ctx.strokeStyle='#243848';ctx.lineWidth=1.4;
      ctx.beginPath();ctx.arc(x,y,2.7,0,Math.PI*2);ctx.stroke();ctx.fill();
      ctx.strokeStyle='#152e40';ctx.lineWidth=3.1;ctx.lineJoin='round';
      ctx.strokeText(name,x,y+13,125);ctx.fillText(name,x,y+13,125);
      if(picks.length>=limit)break;
    }
  }
  paintLabels(entries) {
    const ctx = this.ctx, labels = [], picked = [], local = this.locale.toLowerCase();
    const requestLocale = local === 'zh-tw' ? 'zh-Hant' : local.startsWith('zh') ? 'zh' : local.split('-')[0];
    for (const e of entries) {
      const layers = this.cache.get(e.id);
      for (const layer of ['place', 'water_name', 'transportation_name']) {
        if (layer === 'transportation_name' && this.zoom < 13.8) continue;
        if (layer === 'water_name' && this.zoom < 8) continue;
        for (const f of layers[layer] || []) {
          const label = f.attrs['name:' + requestLocale] || f.attrs.name || f.attrs['name:en'];
          if (!label || typeof label !== 'string') continue;
          if(layer==='transportation_name'&&this.zoom<14.5&&['path','service','track'].includes(f.attrs.class)) continue;
          const priority = layer === 'place' ? Math.min(20,Number(f.attrs.rank) || 10) : (layer === 'water_name' ? 23 : 35);
          const pt = fmLabelAnchor(f, e);
          if (!pt || pt.x < 0 || pt.x > this.width || pt.y < 0 || pt.y > this.height) continue;
          labels.push({ ...pt, label, priority });
        }
      }
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    for (const l of labels.sort((a, b) => a.priority - b.priority).slice(0, 850)) {
      const major = l.priority < 13;
      ctx.font = (major ? '680 13px ' : '550 11.5px ') + 'system-ui, sans-serif';
      const width = Math.min(180, this.labelWidth(ctx.font,l.label)), half = width / 2 + 5;
      if (l.x - half < 4 || l.x + half > this.width - 4 || l.y < 10 || l.y > this.height - 10) continue;
      if (picked.some(a => (Math.abs(a.x - l.x) < a.half + half && Math.abs(a.y - l.y) < 18) ||
        (a.label === l.label && (a.x - l.x) ** 2 + (a.y - l.y) ** 2 < 115 ** 2))) continue;
      picked.push({ x: l.x, y: l.y, half, label: l.label });
      ctx.lineWidth = 3; ctx.strokeStyle = '#fffff5';
      ctx.fillStyle = l.priority < 22 ? '#2a3f4b' : l.priority < 35 ? '#285774' : '#4e534f';
      ctx.strokeText(l.label, l.x, l.y, width);
      ctx.fillText(l.label, l.x, l.y, width);
      if (picked.length >= 84) break;
    }
  }
}
