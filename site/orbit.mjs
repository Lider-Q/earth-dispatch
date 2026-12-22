import { GlobeGL, rasterRatio } from './globe-gl.mjs';

const RAD = Math.PI / 180;
const TAU = Math.PI * 2;
const limit = (x, a, b) => Math.max(a, Math.min(b, x));
export const wrapLongitude = lon => ((lon + 180) % 360 + 360) % 360 - 180;

// East and north are the camera-plane axes; depth is positive on the facing hemisphere.
export function orbitProject(lon, lat, viewLon, viewLat) {
  const latR = lat * RAD, d = (lon - viewLon) * RAD, mid = viewLat * RAD;
  const cl = Math.cos(latR), sl = Math.sin(latR), cm = Math.cos(mid), sm = Math.sin(mid);
  return [cl * Math.sin(d), cm * sl - sm * cl * Math.cos(d), sm * sl + cm * cl * Math.cos(d)];
}
export function orbitUnproject(x, y, z, lon, lat) {
  const s = Math.sin(lat * RAD), c = Math.cos(lat * RAD);
  return [wrapLongitude(lon + Math.atan2(x, z * c - y * s) / RAD),
          Math.asin(limit(y * c + z * s, -1, 1)) / RAD];
}

export class PlanetPixels {
  constructor(canvas, hdCanvas, repaint) {
    this.canvas = canvas;
    this.ctx = canvas?.getContext?.('2d', { alpha: true }) ?? null;
    this.texture = null;
    this.rows = new Map();
    try {
      this.gpu = new GlobeGL(hdCanvas,repaint);
      hdCanvas.addEventListener('webglcontextlost', () => {
        hdCanvas.hidden = true;
        this.gpu?.ultra.enable(false);
        this.gpu = null;
        if (this.decoded) this.prepareFallback();
        repaint();
      });
    } catch { /* No hardware WebGL2: use software sampling. */ }

  }
  async load() {
    if (!this.ctx) return;
    const image = new Image();
    image.decoding = 'async';
    image.src = globalThis.__EARTH_OFFLINE_BUNDLE__?.texture || './assets/blue-marble.jpg';
    await image.decode();
    this.decoded = image;
    if (this.gpu) {
      try { this.gpu.load(image); return; }
      catch { this.gpu.canvas.hidden = true; this.gpu = null; }
    }
    this.prepareFallback();
  }
  prepareFallback() {
    if (this.texture || !this.ctx) return;
    const image = this.decoded;
    const source = document.createElement('canvas');
    source.width = Math.min(4096, image.width);
    source.height = Math.round(source.width * image.height / image.width);
    const ctx = source.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, source.width, source.height);
    this.texture = ctx.getImageData(0, 0, source.width, source.height);
  }
  draw(width, height, cx, cy, radius, lon, lat, moving = false, zoom=1) {
    if (!this.ctx) return;
    const gpu = this.gpu?.width ? this.gpu : null;
    const ratio = rasterRatio(width,height,window.devicePixelRatio,Boolean(gpu),moving);
    const haloKey = [width,height,cx,cy,radius,ratio].join(':');
    if (gpu && this.haloKey === haloKey) {
      gpu.draw(width,height,cx,cy,radius,lon,lat,ratio,zoom,moving);
      return;
    }

    const fullW = Math.max(1, Math.round(width * ratio)), fullH = Math.max(1, Math.round(height * ratio));
    if (this.canvas.width !== fullW || this.canvas.height !== fullH) {
      this.canvas.width = fullW;
      this.canvas.height = fullH;
    }
    const ctx = this.ctx;
    ctx.setTransform(fullW / width, 0, 0, fullH / height, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // The spherical horizon is painted behind the terrain so the halo also works without a GPU.
    const halo = ctx.createRadialGradient(cx, cy, Math.max(.1, radius * .92), cx, cy, radius * 1.30);
    halo.addColorStop(0, '#1787c370'); halo.addColorStop(.25, '#237ed745');
    halo.addColorStop(.48, '#2055ad1f'); halo.addColorStop(1, '#10207900');
    ctx.fillStyle = halo;
    ctx.fillRect(Math.max(0, cx - radius * 1.30), Math.max(0, cy - radius * 1.30),
      Math.min(width, radius * 2.60), Math.min(height, radius * 2.60));

    this.haloKey = gpu ? haloKey : '';
    const edge = 2.014, size = Math.min(moving ? 960 : 3400, Math.max(160, Math.round(radius * edge * ratio)));
    this.canvas.setAttribute('data-renderer', gpu ? 'webgl2' : 'canvas2d');
    this.canvas.setAttribute('data-texture-size', gpu ? gpu.width + 'x' + gpu.height :
      this.texture ? this.texture.width + 'x' + this.texture.height : 'pending');
    this.canvas.setAttribute('data-render-diameter', String(gpu ? Math.round(radius * ratio * 2) : size));
    this.canvas.setAttribute('data-render-scale', String(ratio));
    if (gpu) {
      this.rim(ctx,cx,cy,radius);
      gpu.draw(width,height,cx,cy,radius,lon,lat,ratio,zoom,moving);
      return;
    }

    const dest = radius * edge;
    const visiblePixelRadius = size / edge;
    const texture = this.texture;
    // For zoomed-in views rasterize only visible pixels, keeping CPU cost bounded.
    const startX = Math.max(0, Math.floor((dest / 2 - cx) * size / dest));
    const endX = Math.min(size, Math.ceil((width + dest / 2 - cx) * size / dest));
    const startY = Math.max(0, Math.floor((dest / 2 - cy) * size / dest));
    const endY = Math.min(size, Math.ceil((height + dest / 2 - cy) * size / dest));
    const bw = endX - startX, bh = endY - startY;
    if (bw <= 0 || bh <= 0) return;
    const key = [size, startX, startY, bw, bh].join(':');
    let frame = this.rows.get(key);
    if (!frame) {
      if (this.rows.size >= 2) this.rows.delete(this.rows.keys().next().value);
      const sheet = document.createElement('canvas');
      sheet.width = bw; sheet.height = bh;
      const paint = sheet.getContext('2d');
      const pixels = paint.createImageData(bw, bh);
      const hit = new Uint32Array(bw * bh), surface = new Float32Array(bw * bh * 7);
      let pos = 0;
      for (let j = 0; j < bh; j++) {
        const y = (size / 2 - (j + startY + .5)) / visiblePixelRadius;
        for (let i = 0; i < bw; i++) {
          const x = (i + startX + .5 - size / 2) / visiblePixelRadius;
          const d = x * x + y * y;
          if (d >= 1) continue;
          const z = Math.sqrt(1 - d);
          const sun = limit(-.53 * x + .59 * y + .65 * z, -.7, 1);
          const illum = .41 + .73 * Math.max(0, sun);
          const rim = (1-z) ** 3 * (.33 + .80 * Math.max(0, sun));
          const glint = Math.max(0, -.15 * x + .32 * y + .936 * z) ** 32 * .11;
          hit[pos] = (i + j * bw) * 4;
          const base = 7*pos++;
          surface[base] = x; surface[base+1] = y; surface[base+2] = z;
          surface[base+3] = illum; surface[base+4] = rim; surface[base+5] = glint;
          surface[base+6] = Math.min(1, (1 - Math.sqrt(d)) * visiblePixelRadius + .2) * 255;
        }
      }
      frame = { sheet, paint, pixels, hit: hit.subarray(0,pos), values: surface, texX: new Float32Array(pos), texY: new Float32Array(pos) };
      this.rows.set(key, frame);
    }
    const { sheet, paint, pixels, hit, values } = frame;
    const p = pixels.data, data = texture?.data, tw = texture?.width, th = texture?.height;
    const sn = Math.sin(lat * RAD), cn = Math.cos(lat * RAD), origin = lon / 360 + .5;
    if (data && frame.lat !== lat) {
      frame.lat = lat;
      for (let v=0, i=0; i < hit.length; i++, v+=7) {
        const x = values[v], y = values[v+1], z = values[v+2];
        frame.texX[i] = Math.atan2(x, z * cn - y * sn) / TAU;
        frame.texY[i] = (.5 - Math.asin(limit(y*cn + z*sn,-1,1)) / Math.PI) * th;
      }
    }
    for (let v = 0, i = 0; i < hit.length; i++, v += 7) {
      const light = values[v+3], rim = values[v+4], gloss = values[v+5];
      const k = hit[i];
      let red = 15, green = 62, blue = 112;
      if (data) {
        let u = origin + frame.texX[i];
        u -= Math.floor(u);
        const xx = u*tw, yy = Math.min(th-1,frame.texY[i]);
        const tx = xx|0, ty = yy|0, t = (ty*tw+tx)*4;
        red = data[t]; green = data[t+1]; blue = data[t+2];
        if (!moving) {
          const fx = xx-tx, fy = yy-ty, tx2 = tx+1 < tw ? tx+1 : 0;
          const b = (ty*tw+tx2)*4, row = ty+1 < th ? tw*4 : 0;
          const mix = (i,a) => (a*(1-fx) + data[b+i]*fx)*(1-fy) +
            (data[t+row+i]*(1-fx) + data[b+row+i]*fx)*fy;
          red=mix(0,red); green=mix(1,green); blue=mix(2,blue);
        }
      }
      const water = blue - red > 19 ? gloss : 0;
      p[k]   = red   * light + 14 * rim + 8 * water;
      p[k+1] = green * light + 97 * rim + 70 * water + 4;
      p[k+2] = blue  * light + 160 * rim + 130 * water + 10;
      p[k+3] = values[v+6];
    }
    paint.putImageData(pixels, 0, 0);
    ctx.drawImage(sheet, cx - dest / 2 + startX * dest / size, cy - dest / 2 + startY * dest / size,
      bw * dest / size, bh * dest / size);
    this.rim(ctx,cx,cy,radius);
  }
  rim(ctx,cx,cy,radius) {
    ctx.save();
    const lightRim = ctx.createLinearGradient(cx - radius*.62, cy - radius*.82, cx + radius*.42, cy + radius*.95);
    lightRim.addColorStop(0, '#dcf9ff'); lightRim.addColorStop(.42, '#63bffe'); lightRim.addColorStop(1, '#1d58a565');
    ctx.beginPath(); ctx.arc(cx, cy, radius-.5, 0, TAU);
    ctx.strokeStyle = lightRim; ctx.lineWidth=1.2; ctx.shadowColor='#208eff'; ctx.shadowBlur=10;
    ctx.stroke(); ctx.restore();
  }
}
