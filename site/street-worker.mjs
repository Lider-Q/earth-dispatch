/** Street geometry only; this worker has no fetch or storage operations. */
import { decodeFlatVectorTile } from './street-vector.mjs';
import { paintStreetTile } from './street-paint.mjs';
self.addEventListener('message',event=>{
  const {id,bytes,bake,layers}=event.data;
  try {
    const parsed=layers??decodeFlatVectorTile(bytes),transfers=[];
    if(!layers)for(const layer of Object.values(parsed))for(const feature of layer) {
      feature.paths=feature.paths.map(path=>{
        const coordinates=new Float64Array(path);
        transfers.push(coordinates.buffer);
        return coordinates;
      });
    }
    let bitmap;
    if(bake&&typeof OffscreenCanvas==='function')try{
      const tile=new OffscreenCanvas(512,512),ctx=tile.getContext('2d');
      if(ctx){
        paintStreetTile({left:0,top:0,size:512},parsed,ctx,bake.bucket,bake.ratio);
        bitmap=tile.transferToImageBitmap();
        transfers.push(bitmap);
      }
    } catch { /* The caller can still use the exact geometry. */ }
    self.postMessage({id,parsed:layers?undefined:parsed,bitmap},transfers);
  } catch {
    self.postMessage({id,invalid:true});
  }
});
