import { packagedAsset } from './local-start.mjs';
/** Flat, wrapping Web Mercator stage. NASA Blue Marble and scale-based OpenFreeMap vectors. */
import { listPlaces } from './place-data.mjs';
import { placeName } from './place-finder.mjs';
import { DETAIL_COLS, DETAIL_ROWS, DETAIL_SIZE, DETAIL_PAD } from './globe-detail.mjs';
import { StreetDecodeQueue } from './street-decode.mjs';
import { paintStreetTile } from './street-paint.mjs';
import { fmMaxBytes } from './street-vector.mjs';
export { decodeFlatVectorTile } from './street-vector.mjs';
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
const fmCacheLimit = 56;
const fmRasterLimit = 40; // greater than the visible set cap of 32; never churn the same viewport
const fmActiveLimit = 4;
const fmEarlyLimit = 18;
const fmMinMotionGap = 160;
const fmStreetFadeMs = 165;
const fmStreetPendingOpacity = .84;
const fmText = new TextDecoder();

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
  constructor(canvas, { onStatus = () => {}, onPaint = () => this.draw() } = {}) {
    this.canvas = canvas; this.ctx = canvas?.getContext?.('2d', { alpha: false }) ?? null;
    this.onStatus = onStatus; this.onPaint=onPaint; this.status = 'offline';
    this.lat = 0; this.lon = 0; this.zoom = 0; this.width = 1; this.height = 1; this.ratio = 1;
    this.center = flatMercator(0, 0); this.locale = 'en'; this.texture = null;
    this.labelWidths=new Map();this.decoder=new StreetDecodeQueue();
    this.online=false;this.cache=new Map();this.active=new Map();this.raster=new Map();
    this.pendingRaster=new Map();this.rasterUnsupported=false;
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
        const packed=await packagedAsset('flat-texture');
        flat.src=packed?'data:image/webp;base64,'+packed.content.textContent.trim():'./assets/flat-blue-marble.webp';
        await flat.decode();
        if(token!==this.textureToken||flat.width!==2048||flat.height!==2048)return;
        this.texture=flat;
        if(typeof createImageBitmap==='function'){
          try{
            const source=await createImageBitmap(flat);
            if(token!==this.textureToken){source.close();return;}
            // Hand the worker decoded image pixels, not URLs or map data.
            const warmed=typeof OffscreenCanvas==='function'&&typeof Worker==='function'?
              await this.decoder.warmTexture(source,new AbortController().signal):{bitmap:source};
            if(token!==this.textureToken){
              warmed.bitmap.close();for(const c of warmed.cells||[])c.image.close();return;
            }
            this.texture=warmed.bitmap;
            this.textureCells=warmed.cells?.length===64?warmed.cells:null;
            this.canvas.setAttribute('data-flat-warm','pixels');
          }catch{/* The independent source image remains available. */}
        }
        this.canvas.setAttribute('data-flat-overview','ready');
        if(!this.suspended)this.onPaint();
      } catch { /* The original NASA image remains an independent fallback. */ }
    })();
  }
  reserveSurface(width,height,pixelRatio){
    if(!this.ctx||!this.suspended||!(width>0&&height>0))return;
    const mark=width+':'+height+':'+pixelRatio;
    if(this.reserveKey===mark)return;
    this.reserveKey=mark;
    this.resize(width,height,pixelRatio);
    // Force allocation of the local canvas backing, not a render or fetch of
    // any off-screen tiles. Switching reuses the same resolution.
    this.ctx.fillRect(0,0,1,1);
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
    return this.setProjected(next.x,next.y,nextZoom);
  }
  setProjected(x,y,zoom){
    const next={x:fmWrap(x),y:fmBound(y,0,1)};
    if(Math.abs(next.x-this.center.x)>1e-12||Math.abs(next.y-this.center.y)>1e-12||
       Math.abs(zoom-this.zoom)>1e-12) this.stationaryAt=performance.now()+160;
    this.center=next;this.zoom=zoom;
    Object.assign(this,flatGeographic(next.x,next.y));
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
    return this.setProjected(this.center.x-dx/size,this.center.y-dy/size,this.zoom);
  }
  zoomAt(zoom, x = this.width / 2, y = this.height / 2) {
    const before = flatWorldSize(this.zoom), next = fmBound(zoom, FLAT_MIN_ZOOM, FLAT_MAX_ZOOM);
    const delta = 1 / before - 1 / flatWorldSize(next);
    return this.setProjected(this.center.x+(x-this.width/2)*delta,this.center.y+(y-this.height/2)*delta,next);
  }
  setOnline(enabled) {
    const online = !!enabled;
    if (online === this.online) return;
    this.online = online;
    if(!online){this.stopRaster();this.decoder.dispose();}
    this.streetsSealed=false;this.streetsFadeAt=null;
    this.epoch++;
    this.stopRequests();
    this.cache.clear(); this.clearRaster(); this.failed.clear();
    this.earlyReady.clear();this.earlyTries=0;this.earlyNext=0;this.firstEarlyVisible=0;
    this.tileJSON = null; this.open = false; this.retryAfter = 0; this.tries = 0; this.consecutive = 0;
    this.canvas?.setAttribute('data-street-metadata',online?'idle':'off');
    if (online) {
      this.stationaryAt = performance.now() + 160;
      this.prepareStreets();
      const epoch=this.epoch;
      const warmDecoder=()=>{if(this.online&&this.epoch===epoch)this.decoder.start();};
      if(typeof requestIdleCallback==='function')requestIdleCallback(warmDecoder,{timeout:1200});
      else setTimeout(warmDecoder,260);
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
    if(this.suspended){this.stopRequests(true);this.stopRaster();this.localWanted.clear();}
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
    if(this.textureCells&&this.paintViewportCells(size,ox,oy))return;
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
  paintViewportCells(size,ox,oy){
    const part=size/8,ctx=this.ctx;
    const x0=Math.floor(-ox/part),x1=Math.ceil((this.width-ox)/part);
    const y0=Math.max(0,Math.floor(-oy/part)),y1=Math.min(8,Math.ceil((this.height-oy)/part));
    if((x1-x0)*Math.max(0,y1-y0)>16)return false;
    // Work in CSS pixels; padded crop coordinates preserve sampling at
    // internal tile boundaries, including wrapped parts of the viewport.
    const source=256/part;
    for(let row=y0;row<y1;row++){
      const top=oy+row*part,t=Math.max(0,top),b=Math.min(this.height,top+part);
      for(let col=x0;col<x1;col++){
        const left=ox+col*part,l=Math.max(0,left),r=Math.min(this.width,left+part);
        const cell=this.textureCells[row*8+((col%8)+8)%8];
        if(r>l&&b>t)ctx.drawImage(cell.image,cell.dx+(l-left)*source,
          cell.dy+(t-top)*source,(r-l)*source,(b-t)*source,l,t,r-l,b-t);
      }
    }
    return true;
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
        choices.push({id,x0,x1,left,top,bottom,width,tileTop:a,tileHeight:b-a,priority});
      }
    }
    return choices.sort((a,b)=>a.priority-b.priority).slice(0,10);
  }
  drawHighLocal(viewport, streetBlend) {
    // The same offline NASA detail set used by the globe, not street tiles.
    if(this.zoom<5.35||streetBlend===1&&this.status==='online'){
      this.localWanted.clear();this.canvas.setAttribute('data-flat-detail','0');return;
    }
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
      const sy=(t.top-t.tileTop)*image.height/t.tileHeight,
        sh=(t.bottom-t.top)*image.height/t.tileHeight;
      this.ctx.drawImage(image,sx,sy,sw,sh,t.x0,t.top,t.x1-t.x0+.27,t.bottom-t.top+.27);
    }
    this.canvas.setAttribute('data-flat-detail',String(rendered));
    this.loadHighLocal();
  }
  projectLocalArt(image,id) {
    const north=90-180*Math.floor(id/DETAIL_COLS)/DETAIL_ROWS,south=north-180/DETAIL_ROWS;
    const top=flatMercator(north,0).y,bottom=flatMercator(south,0).y,span=bottom-top;
    const height=Math.max(1,Math.min(2160,Math.round(DETAIL_SIZE*DETAIL_COLS*span)));
    const rendered=this.canvas.ownerDocument.createElement('canvas');
    rendered.width=image.width;rendered.height=height;
    const ctx=rendered.getContext('2d');
    const source=y=>DETAIL_PAD+(north-flatGeographic(0,top+span*y/height).lat)*DETAIL_SIZE/(180/DETAIL_ROWS);
    for(let a=0;a<height;a+=18){
      const b=Math.min(height,a+18),src=source(a),next=source(b);
      if(next>src)ctx.drawImage(image,0,src,image.width,next-src,0,a,image.width,b-a);
    }
    return rendered;
  }
  loadHighLocal() {
    if(this.suspended)return;
    const delay=this.stationaryAt-performance.now();
    if(delay>0){this.wake(delay);return;}
    for(const id of this.localWanted){
      if(this.localPending.size>=2)break;
      if(this.localDetail.has(id)||this.localPending.has(id)||this.localFailed.has(id))continue;
      this.localPending.add(id);
      void (async()=>{
        try{
          const art=new Image(),blob=await packagedAsset('detail-tile-'+id);art.decoding='async';art.fetchPriority='low';
          art.src=blob?'data:image/webp;base64,'+blob.content.textContent.trim():'./assets/detail/'+String(id).padStart(3,'0')+'.webp';
          await art.decode();
          if(art.width!==DETAIL_SIZE+2*DETAIL_PAD||art.height!==art.width)throw Error('Unexpected detail tile size');
          // Wait out a new gesture before doing the one-time projection. This
          // work is never repeated per zoom frame; the old cached art stays sharp.
          while(!this.suspended&&this.localWanted.has(id)&&performance.now()<this.stationaryAt) {
            await new Promise(resolve=>setTimeout(resolve,Math.max(16,this.stationaryAt-performance.now())));
          }
          if(this.localWanted.has(id)&&!this.suspended){
            this.localDetail.set(id,this.projectLocalArt(art,id));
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
    this.timer = setTimeout(() => { this.nextTick = Infinity; this.onPaint(); }, Math.max(0, delay));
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
        const tileZoom=Number(id.split('/',1)[0]), bucket=Math.floor(this.zoom);
        const ratio=512/(flatWorldSize(bucket)/2**tileZoom);
        const canBake=Math.abs(tileZoom-this.zoom)<1.3;
        const {layers,bitmap}=await this.decoder.decode(data,control.signal,canBake?{bucket,ratio}:undefined);
        if(epoch!==this.epoch||control.signal.aborted){bitmap?.close();return;}
        if(bitmap)this.keepRaster(id,{bucket,canvas:bitmap});
        this.canvas?.setAttribute('data-street-decoder',this.decoder.worker?'worker':'local');
        this.cache.set(id, layers);
        if(early)this.earlyReady.add(id);
        while (this.cache.size > fmCacheLimit) {
          const stale = this.cache.keys().next().value;
          this.cache.delete(stale); this.forgetRaster(stale);this.earlyReady.delete(stale);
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
  draw(firstProjection=false) {
    const ctx = this.ctx;
    if (!ctx||this.suspended) return;
    ctx.setTransform(this.canvas.width / this.width, 0, 0, this.canvas.height / this.height, 0, 0);
    const viewport = this.getViewport();
    const metersPerPixel=flatMetersPerPixel(this.zoom,this.lat);
    const streetBlend=this.online?streetScaleBlend(metersPerPixel):0;
    if(firstProjection&&!this.cache.size){
      // Give the new camera a complete, accurately projected satellite
      // frame first. Font glyphs and the detail overlay are not needed for
      // that frame and can be painted on the following display refresh.
      this.paintOffline(viewport);
      this.canvas.setAttribute('data-basemap','satellite');
      if(streetBlend){this.streetVisible=true;this.requests(this.streetTiles(viewport));this.report('loading');}
      this.wake(0);
      return;
    }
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
    const bucket=Math.floor(this.zoom),moving=performance.now()<this.stationaryAt;
    const workerRaster=!!this.decoder.worker&&!this.rasterUnsupported && typeof OffscreenCanvas==='function';
    const drawn=entries.filter(e=>{
      const layers=this.cache.get(e.id);
      if(!layers)return false;
      if(workerRaster&&e.size<=530){
        const existing=this.raster.get(e.id);
        if(existing?.bucket!==bucket)this.buildRaster(e.id,layers,bucket);
        // The satellite view remains visible until there are actual pixels,
        // and a previous zoom raster is better than blocking a wheel event.
        return !!existing;
      }
      return true;
    });
    const available=new Set(drawn.map(e=>e.id));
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
      if(available.has(e.id)) continue;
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
      let raster = this.raster.get(e.id);
      // While zooming, retain any genuinely similar rendered tile. At rest
      // re-render its exact style, or sharp vectors when above the raster range.
      if(raster&&e.size<=1024&&(raster.bucket===bucket||moving||workerRaster)&&
         (e.size<=530||moving)) {
        this.raster.delete(e.id);this.raster.set(e.id,raster);
        ctx.drawImage(raster.canvas,e.left-.28,e.top-.28,e.size+.56,e.size+.56);
        continue;
      }
      if(e.size<=530) {
        const canvas=this.canvas.ownerDocument.createElement('canvas');
        canvas.width=canvas.height=512;
        paintStreetTile({left:0,top:0,size:512},layers,canvas.getContext('2d'),bucket,
          512/(flatWorldSize(bucket)/2**Number(e.id.split('/',1)[0])));
        raster={bucket,canvas};
        this.keepRaster(e.id,raster);
        ctx.drawImage(canvas,e.left-.28,e.top-.28,e.size+.56,e.size+.56);
      } else paintStreetTile(e,layers,ctx,this.zoom);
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
  forgetRaster(id){
    this.raster.get(id)?.canvas?.close?.();
    this.raster.delete(id);
  }
  clearRaster(){
    for(const id of this.raster.keys())this.forgetRaster(id);
  }
  keepRaster(id,raster){
    this.forgetRaster(id);this.raster.set(id,raster);
    while(this.raster.size>fmRasterLimit)this.forgetRaster(this.raster.keys().next().value);
  }
  stopRaster(){
    for(const controller of this.pendingRaster.values())controller.abort();
    this.pendingRaster.clear();
  }
  buildRaster(id,layers,bucket){
    // At most two visible style conversions; no speculative map fetch.
    if(this.pendingRaster.size>=2||this.pendingRaster.has(id))return;
    const control=new AbortController();
    this.pendingRaster.set(id,control);
    const ratio=512/(flatWorldSize(bucket)/2**Number(id.split('/',1)[0]));
    void this.decoder.bake(layers,{bucket,ratio},control.signal).then(bitmap=>{
      if(control.signal.aborted||this.cache.get(id)!==layers){bitmap.close();return;}
      this.keepRaster(id,{bucket,canvas:bitmap});
    }).catch(error=>{
      if(!control.signal.aborted&&!this.decoder.unavailable)this.rasterUnsupported=true;
    }).finally(()=>{
      if(this.pendingRaster.get(id)===control)this.pendingRaster.delete(id);
      if(!control.signal.aborted&&!this.suspended)this.onPaint();
    });
  }
  paintOfflinePlaces(){
    const ctx=this.ctx,maxRank=this.zoom<2.1?0:this.zoom<3.5?2:this.zoom<5.1?4:10;
    const picks=[],limit=this.zoom<4?35:55;
    ctx.font=(this.zoom<4?'600 12px':'640 13px')+' system-ui,sans-serif';
    ctx.textBaseline='middle';ctx.textAlign='center';
    for(const city of listPlaces()) {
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
