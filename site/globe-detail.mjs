import { packagedAsset } from './local-start.mjs';
// Global equidistant grid: columns start at 180°W; rows start at the north pole.
export const DETAIL_COLS=20, DETAIL_ROWS=10, DETAIL_SIZE=1080, DETAIL_PAD=8, DETAIL_SLOTS=12;
export const DETAIL_MIN_ZOOM=5.2, DETAIL_MAX_ZOOM=11;
const textureSize=DETAIL_SIZE+2*DETAIL_PAD;
const latClamp = v => Math.max(-1,Math.min(1,v));
export function globeTile(lon,lat) {
  const u=((lon+180)%360+360)%360/360;
  const v=Math.min(1 - Number.EPSILON,Math.max(0,(90-lat)/180));
  return Math.floor(u*DETAIL_COLS)+Math.floor(v*DETAIL_ROWS)*DETAIL_COLS;
}
export function visibleGlobeTiles(width,height,cx,cy,r,longitude,latitude) {
  const viewLat=latitude*Math.PI/180, c=Math.cos(viewLat),s=Math.sin(viewLat);
  const rank=new Map();
  // Dense screen samples keep the cache local even when a polar view crosses
  // many longitude bands. Always reserve the camera-center tile.
  const put=(sx,sy)=>{
    const x=(sx-cx)/r,y=(cy-sy)/r,d=x*x+y*y;
    if(d>=1)return;
    const z=Math.sqrt(1-d), lon=longitude+Math.atan2(x,z*c-y*s)*180/Math.PI;
    const lat=Math.asin(latClamp(y*c+z*s))*180/Math.PI;
    const id=globeTile(lon,lat);
    rank.set(id,Math.min(rank.get(id)??Infinity,d));
  };
  put(cx,cy);
  for (let j=0;j<=12;j++) for(let i=0;i<=16;i++) put(i*width/16,j*height/12);
  return [...rank.keys()].sort((a,b)=>rank.get(a)-rank.get(b)||a-b).slice(0,DETAIL_SLOTS);
}

export class GlobeDetailCache {
  constructor(gl, repaint) {
    this.gl=gl;this.repaint=repaint;
    this.atlas=gl.createTexture(); this.pages=gl.createTexture();
    this.slots=Array.from({length:DETAIL_SLOTS},()=>null);
    this.table=new Uint8Array(DETAIL_COLS*DETAIL_ROWS).fill(255);
    this.pending=new Set(); this.failed=new Set(); this.ready=false; this.want=[];
    const {TEXTURE_2D_ARRAY:A,TEXTURE_2D:T}=gl;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(A,this.atlas);
    for (const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(A,key,gl.LINEAR);
    for (const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(A,key,gl.CLAMP_TO_EDGE);
    // A single transparent texel until first high-zoom hover; no detail tiles
    // decode, fetch or allocate a full atlas at the initial globe view.
    gl.texImage3D(A,0,gl.RGBA8,1,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(T,this.pages);
    for (const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(T,key,gl.NEAREST);
    gl.texImage2D(T,0,gl.R8UI,DETAIL_COLS,DETAIL_ROWS,0,gl.RED_INTEGER,gl.UNSIGNED_BYTE,this.table);
    gl.activeTexture(gl.TEXTURE0);
  }
  visible(width,height,cx,cy,r,lon,lat,zoom,active=false) {
    if (zoom<DETAIL_MIN_ZOOM || this.disabled) {
      this.want=[];
      return 0;
    }
    // Do not synchronously allocate a 55 MiB atlas for a transient wheel frame.
    // Keep previously resident detail drawn, and settle the new view after input.
    this.want=visibleGlobeTiles(width,height,cx,cy,r,lon,lat);
    this.interacting=active;
    if(!active)this.pump();
    return this.want.filter(id=>this.table[id]!==255).length;
  }
  pause() { this.want=[]; }
  allocate() {
    if(this.ready) return true;
    const {gl}=this;
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,gl.RGBA8,textureSize,textureSize,DETAIL_SLOTS,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.activeTexture(gl.TEXTURE0);
    this.ready=gl.getError()===gl.NO_ERROR;
    this.disabled=!this.ready;
    return this.ready;
  }
  pump() {
    if(this.interacting||!this.want.length||this.gl.isContextLost()||!this.allocate())return;
    for (const id of this.want) {
      if(this.pending.size>=3)return;
      if(this.failed.has(id)||this.pending.has(id)||this.table[id]!==255)continue;
      this.pending.add(id);
      this.load(id).finally(()=>{this.pending.delete(id);this.pump();});
    }
  }
  async load(id) {
    const {gl}=this;
    try {
      const image=new Image();
      image.decoding='async';
      const offline=await packagedAsset('detail-tile-'+id);
      image.src=offline ? 'data:image/webp;base64,'+offline.content.textContent.trim()
                        : './assets/detail/'+String(id).padStart(3,'0')+'.webp';
      await image.decode();
      if(this.interacting||!this.want.includes(id)||gl.isContextLost())return;
      let slot=this.slots.indexOf(null);
      if(slot<0)slot=this.slots.findIndex(old=>!this.want.includes(old));
      if(slot<0 || image.width!==textureSize || image.height!==textureSize)throw new Error('Invalid detail tile');
      if(this.slots[slot]!==null)this.table[this.slots[slot]]=255;
      gl.activeTexture(gl.TEXTURE1);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,slot,textureSize,textureSize,1,gl.RGBA,gl.UNSIGNED_BYTE,image);
      if(gl.getError()!==gl.NO_ERROR) {
        this.slots[slot]=null;
        throw new Error('Detail tile upload failed');
      }
      this.slots[slot]=id;
      this.table[id]=slot;
    } catch { this.failed.add(id); }
    if(gl.isContextLost())return;
    gl.activeTexture(gl.TEXTURE2);
    gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,DETAIL_COLS,DETAIL_ROWS,gl.RED_INTEGER,gl.UNSIGNED_BYTE,this.table);
    gl.activeTexture(gl.TEXTURE0);
    this.repaint();
  }
}
