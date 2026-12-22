import { packagedAsset } from './local-start.mjs';
// EOX 2016 Sentinel-2 (CC BY 4.0), WGS84, WMTS matrix 9; see docs/DATA.md.
export const ULTRA_MAX=110, ULTRA_WEB_START=78, ULTRA_LOCAL_START=32;
export const ULTRA_COLS=1024, ULTRA_ROWS=512, ULTRA_SLOTS=40;
export const WUXI_BOX=[119.5,30.7,121.4,32.4];
export const WUXI_CENTER=[120.33,31.52];
const EOX='https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless/default/WGS84/9/';
const WEB_BUDGET=75, CADENCE=340;
export function inRegion(box,lon,lat,pad=0) {
  const [w,s,e,n]=box;
  return lon>=w-pad&&lon<=e+pad&&lat>=s-pad&&lat<=n+pad;
}
export const nearWuxi=(lon,lat,pad=0)=>inRegion(WUXI_BOX,lon,lat,pad);
export function ultraTile(lon,lat) {
  const x=Math.floor((((lon+180)%360+360)%360)*ULTRA_COLS/360);
  const y=Math.min(ULTRA_ROWS-1,Math.max(0,Math.floor((90-lat)*ULTRA_ROWS/180)));
  return y*ULTRA_COLS+x;
}
export function ultraTileURL(id) {
  if (!Number.isInteger(id)||id<0||id>=ULTRA_COLS*ULTRA_ROWS) throw new RangeError('WMTS tile range');
  return EOX+Math.floor(id/ULTRA_COLS)+'/'+id%ULTRA_COLS+'.jpg';
}
export function ultraVisible(width,height,cx,cy,r,lon,lat,region=WUXI_BOX) {
  const rad=Math.PI/180,m=lat*rad;
  const s=Math.sin(m),c=Math.cos(m),visible=new Map();
  const record=(sx,sy)=>{
    const x=(sx-cx)/r,y=(cy-sy)/r,d=x*x+y*y;
    if(d>=1)return;
    const z=Math.sqrt(1-d), lon0=lon+Math.atan2(x,z*c-y*s)/rad;
    const lat0=Math.asin(Math.max(-1,Math.min(1,y*c+z*s)))/rad;
    if(region&&inRegion(region,lon0,lat0))return; // Regional image takes precedence.
    const id=ultraTile(lon0,lat0);
    visible.set(id,Math.min(visible.get(id)??Infinity,d));
  };
  for(let row=0;row<=18;row++)for(let col=0;col<=24;col++)record(col*width/24,row*height/18);
  return [...visible.keys()].sort((a,b)=>visible.get(a)-visible.get(b)||a-b).slice(0,ULTRA_SLOTS);
}

export class GlobeUltra {
  constructor(gl,repaint) {
    this.gl=gl;this.repaint=repaint;this.allowed=false;this.wanted=[];
    this.pending=new Map();this.failed=new Set();this.slots=new Array(ULTRA_SLOTS).fill(null);
    this.local='idle';this.regionBox=WUXI_BOX;this.custom=null;this.regionEpoch=0;this.sent=0;this.webAllocated=false;this.timer=0;this.retryAfter=0;this.failureRun=0;
    gl.activeTexture(gl.TEXTURE3);
    this.regionTexture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.regionTexture);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY,gl.createTexture());
    gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,gl.RGBA8,1,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
    const empty=new Uint8Array(ULTRA_COLS*ULTRA_ROWS).fill(255);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.R8UI,ULTRA_COLS,ULTRA_ROWS,0,gl.RED_INTEGER,gl.UNSIGNED_BYTE,empty);
    gl.activeTexture(gl.TEXTURE0);
  }
  async loadLocal() {
    if(this.local!=='idle')return;
    this.local='loading';
    const epoch=++this.regionEpoch;
    const {gl}=this;
    try {
      const image=new Image();
      image.decoding='async';
      const offline=await packagedAsset('regional-wuxi');
      image.src=offline?'data:image/jpeg;base64,'+offline.content.textContent.trim():'./assets/regional/wuxi-s2-2016.jpg';
      await image.decode();
      if(epoch!==this.regionEpoch)return;
      if(image.width!==2048 || image.height!==1792 || gl.isContextLost())throw new Error('Invalid regional image');
      gl.activeTexture(gl.TEXTURE3);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
      gl.activeTexture(gl.TEXTURE0);
      if(gl.getError()!==gl.NO_ERROR)throw new Error('Upload failed');
      this.local='ready';
    } catch {if(epoch===this.regionEpoch)this.local='failed'}
    this.repaint();
  }
  useBuiltinRegion() {
    if(!this.custom)return;
    this.custom=null;this.regionBox=WUXI_BOX;this.regionEpoch++;this.local='idle';
  }
  async loadPack(pack) {
    const {gl}=this, epoch=++this.regionEpoch;
    if(this.local==='loading')this.local='idle';
    const image=await createImageBitmap(new Blob([pack.bytes],{type:'image/jpeg'}));
    let texture=null;
    try {
      if(epoch!==this.regionEpoch||gl.isContextLost()||image.width!==pack.width||image.height!==pack.height)
        throw new Error('Region image could not be opened');
      texture=gl.createTexture();
      gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
      if(gl.getError()!==gl.NO_ERROR)throw new Error('Region upload failed');
      gl.deleteTexture(this.regionTexture);this.regionTexture=texture;texture=null;
      this.custom=pack;this.regionBox=pack.bounds;this.local='ready';
    } finally {
      if(texture){gl.deleteTexture(texture);gl.bindTexture(gl.TEXTURE_2D,this.regionTexture);}
      gl.activeTexture(gl.TEXTURE0);image.close();
    }
  }
  enable(flag) {
    this.allowed=Boolean(flag);
    if(!this.allowed)this.clear();
    else {this.failureRun=0;this.failed.clear();}

  }
  clear() {
    this.wanted=[];
    if(this.timer)clearTimeout(this.timer);
    this.timer=0;
    for(const controller of this.pending.values())controller.abort();
  }
  view(width,height,cx,cy,r,lon,lat,zoom,moving) {
    const angularReach=Math.asin(Math.min(1,Math.hypot(Math.max(cx,width-cx),Math.max(cy,height-cy))/r))*180/Math.PI;
    const [w,s,e,n]=this.regionBox;
    const lngReach=angularReach/Math.max(.25,Math.cos(lat*Math.PI/180));
    const localInView=zoom>=ULTRA_LOCAL_START&&lon>=w-lngReach&&lon<=e+lngReach&&lat>=s-angularReach&&lat<=n+angularReach;

    if(localInView)void this.loadLocal();
    const active=this.allowed&&zoom>=ULTRA_WEB_START;
    if(!active || moving) {
      if(this.wanted.length || this.pending.size)this.clear();
    } else {
      const wanted=ultraVisible(width,height,cx,cy,r,lon,lat,this.local==='ready'?this.regionBox:null);
      if (wanted.join()!==this.wanted.join()) {
        this.wanted=wanted;
        for(const [id,controller] of this.pending)if(!wanted.includes(id))controller.abort();
      }
      this.queue();
    }
    let visible=0;
    if(active) visible=this.wanted.filter(id=>this.slots.includes(id)).length;
    const webReady=active&&this.slots.some(id=>id!==null);
    return {local:localInView&&this.local==='ready',web:webReady,visible,
      state:localInView&&this.local==='ready'&&inRegion(this.regionBox,lon,lat)?(this.custom?'region-pack':'regional')
        :active&&visible>0?(visible===this.wanted.length?'online':'online-partial')
        :localInView&&this.local==='loading'?'loading'
        :active&&this.failureRun>=4?'offline-fallback'
        :active&&this.wanted.length&&this.wanted.every(id=>this.failed.has(id)||this.slots.includes(id))?'offline-fallback'
        :active&&this.sent>=WEB_BUDGET?'budget'
        :active?'loading'
        :zoom>11?'offline-fallback':'base'};
  }
  queue() {
    if(this.timer||!this.allowed||this.pending.size>=2||this.sent>=WEB_BUDGET||this.failureRun>=4||this.gl.isContextLost())return;
    if(!this.wanted.some(id=>!this.pending.has(id)&&!this.failed.has(id)&&!this.slots.includes(id)))return;
    this.timer=setTimeout(()=>{
      this.timer=0;
      const id=this.wanted.find(id=>!this.pending.has(id)&&!this.failed.has(id)&&!this.slots.includes(id));
      if(id===undefined||!this.allowed||this.sent>=WEB_BUDGET)return;
      const controller=new AbortController();
      this.pending.set(id,controller);this.sent++;
      void this.fetchTile(id,controller);
      this.queue();
    },Math.max(CADENCE,this.retryAfter-Date.now()));
  }
  async fetchTile(id,controller) {
    const {gl}=this;
    const timeout=setTimeout(()=>controller.abort('timeout'),6500);
    try {
      const result=await fetch(ultraTileURL(id),{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
      if(result.status===429||result.status===503)this.retryAfter=Date.now()+15000;
      if(!result.ok||!result.headers.get('content-type')?.includes('image/jpeg'))throw new Error('Unavailable');
      const blob=await result.blob();
      if(blob.size>300000)throw new Error('Oversized WMTS image');
      const image=await createImageBitmap(blob);
      try {
        if(!this.wanted.includes(id)||!this.allowed||gl.isContextLost())return;
        if(image.width!==256||image.height!==256)throw new Error('Invalid WMTS dimensions');
        let slot=this.slots.indexOf(null);
        if(slot<0)slot=this.slots.findIndex(old=>!this.wanted.includes(old));
        if(slot<0)return;
        gl.activeTexture(gl.TEXTURE4);
        if(!this.webAllocated) {
          gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,gl.RGBA8,256,256,ULTRA_SLOTS,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
          if(gl.getError()!==gl.NO_ERROR)throw new Error('Atlas unavailable');
          this.webAllocated=true;
        }
        const old=this.slots[slot];
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,slot,256,256,1,gl.RGBA,gl.UNSIGNED_BYTE,image);
        if(gl.getError()!==gl.NO_ERROR)throw new Error('Tile upload failed');
        gl.activeTexture(gl.TEXTURE5);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
        const set=(page,value)=>gl.texSubImage2D(gl.TEXTURE_2D,0,page%ULTRA_COLS,Math.floor(page/ULTRA_COLS),1,1,
          gl.RED_INTEGER,gl.UNSIGNED_BYTE,new Uint8Array([value]));
        if(old!==null)set(old,255);
        set(id,slot);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);
        this.slots[slot]=id;
        this.failureRun=0;
      } finally {image.close();}
    } catch {
      if(!controller.signal.aborted||controller.signal.reason==='timeout'){this.failed.add(id);this.failureRun++;}
    } finally {
      gl.activeTexture(gl.TEXTURE0);
      clearTimeout(timeout);this.pending.delete(id);this.repaint();this.queue();
    }
  }
}
