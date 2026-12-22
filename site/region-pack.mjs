export const PACK_MAX_BYTES=3_000_000, PACK_MAX_FILE=4_100_000, PACK_EDGE=2048;
const PACK_FORMAT='earth-dispatch-region-v1';
const sources=['user-authorized','copernicus-sentinel-original'];
export function validateRegionBox(bounds) {
  if(!Array.isArray(bounds)||bounds.length!==4||!bounds.every(Number.isFinite))throw new Error('Invalid region');
  const [w,s,e,n]=bounds;
  if(w < -180 || e > 180 || s < -84 || n > 84 || e-w < .02 || n-s < .02 || e-w > 3 || n-s > 3)
    throw new Error('Invalid region extent');
  return bounds.slice();
}
export function regionCenter(b) {return [(b[0]+b[2])/2,(b[1]+b[3])/2]}
export function parseRegionBounds(raw) {
  const parts=raw.trim().split(/[，,]/u).map(v=>v.trim());
  if(parts.length!==4||parts.some(x=>!/^[-+]?\d{1,3}(?:\.\d{1,7})?$/.test(x)))throw new Error('Invalid boundary format');
  return validateRegionBox(parts.map(Number));
}
function metadata(meta) {
  if(!meta||!sources.includes(meta.source))throw new Error('Unsupported pack source');
  const obj={source:meta.source};
  for(const [key,limit] of [['label',76],['attribution',240],['imageryDate',36],['license',130]]) {
    const text=meta[key];
    if(typeof text!=='string'||!text.trim()||text.length>limit||
           /[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/u.test(text))throw new Error('Invalid attribution or date');
    obj[key]=text.trim();
  }
  return obj;
}
export function jpegDimensions(bytes) {
  if(bytes.length<12||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)throw new Error('Not a JPEG');
  let i=2;
  while(i+8<bytes.length) {
    if(bytes[i++]!==255)break;
    while(bytes[i]===255)i++;
    const tag=bytes[i++], length=bytes[i]*256+bytes[i+1];
    if(tag===218||length<2||i+length>bytes.length)break;
    if([192,193,194].includes(tag)&&length>=8) {
      const width=bytes[i+5]*256+bytes[i+6], height=bytes[i+3]*256+bytes[i+4];
      if(width<256||height<256||width>PACK_EDGE||height>PACK_EDGE)throw new Error('Resolution exceeds pack limit');
      return [width,height];
    }
    i+=length;
  }
  throw new Error('No supported JPEG dimensions');
}
async function fingerprint(header,bytes) {
  const prefix=new TextEncoder().encode(JSON.stringify(header)+'\n');
  const material=new Uint8Array(prefix.length+bytes.length);
  material.set(prefix);material.set(bytes,prefix.length);
  return [...new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',material))]
    .map(b=>b.toString(16).padStart(2,'0')).join('');
}
function base64Region(bytes) {
  const fragments=[];
  for(let i=0;i<bytes.length;i+=16384)fragments.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
  return btoa(fragments.join(''));
}
function headerFor(bounds,width,height,meta) {
  return {format:PACK_FORMAT,crs:'EPSG:4326',bounds:validateRegionBox(bounds),width,height,imageType:'image/jpeg',...metadata(meta)};
}
export async function makeEarthPack(bounds,bytes,meta) {
  if(bytes.length>PACK_MAX_BYTES)throw new Error('Large region JPEG');
  const [width,height]=jpegDimensions(bytes);
  const header=headerFor(bounds,width,height,meta);
  return {...header,sha256:await fingerprint(header,bytes),imageBase64:base64Region(bytes)};
}
export async function readEarthPack(text) {
  if(typeof text!=='string'||text.length>PACK_MAX_FILE)throw new Error('Region pack too large');
  const obj=JSON.parse(text);
  const allowed=new Set(['format','crs','bounds','width','height','imageType','source','label','attribution','imageryDate','license','sha256','imageBase64']);
  if(!obj || Array.isArray(obj)||Object.keys(obj).length!==allowed.size||Object.keys(obj).some(k=>!allowed.has(k))||obj.format!==PACK_FORMAT||obj.crs!=='EPSG:4326'||obj.imageType!=='image/jpeg'||
      typeof obj.imageBase64!=='string'||obj.imageBase64.length>Math.ceil(PACK_MAX_BYTES/3)*4||
      obj.imageBase64.length%4!==0||!/^[a-z0-9+/]+={0,2}$/i.test(obj.imageBase64)||!(/^[a-f0-9]{64}$/.test(obj.sha256)))
    throw new Error('Unsupported region pack');
  const bytes=Uint8Array.from(atob(obj.imageBase64),c=>c.charCodeAt(0));
  if(bytes.length>PACK_MAX_BYTES)throw new Error('Region image exceeds pack limit');
  const [width,height]=jpegDimensions(bytes);
  const header=headerFor(obj.bounds,width,height,obj);
  if(width!==obj.width||height!==obj.height||await fingerprint(header,bytes)!==obj.sha256)throw new Error('Damaged region pack');
  return {...header,bytes};
}
