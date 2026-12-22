/** Street geometry only; this worker has no fetch or storage operations. */
import { decodeFlatVectorTile } from './street-vector.mjs';
import { paintStreetTile } from './street-paint.mjs';
self.addEventListener('message',async event=>{
  const {id,bytes,bake,layers,source}=event.data;
  if(source) {
    const cells=[],transfer=[];
    let bitmap;
    try {
      // Build an actual RGB raster off-thread. HTMLImageElement.decode()
      // alone can leave a WebP YUV conversion on the first compositor commit.
      const surface=new OffscreenCanvas(source.width,source.height);
      const ctx=surface.getContext('2d',{alpha:false,willReadFrequently:true});
      if(!ctx)throw Error('Cannot warm map texture');
      ctx.drawImage(source,0,0);
      // Independent cropped pixels mean the first regional view need not
      // upload the entire globe-sized texture to the 2D compositor.
      const side=256,pad=2,n=source.width/side;
      if(n===8&&source.height===source.width){
        for(let y=0;y<n;y++)for(let x=0;x<n;x++){
          const left=Math.max(0,x*side-pad),top=Math.max(0,y*side-pad);
          const right=Math.min(source.width,(x+1)*side+pad),bottom=Math.min(source.height,(y+1)*side+pad);
          const image=await createImageBitmap(surface,left,top,right-left,bottom-top);
          cells.push({image,dx:x*side-left,dy:y*side-top});transfer.push(image);
        }
      }
      bitmap=surface.transferToImageBitmap();
      transfer.push(bitmap);
      self.postMessage({id,bitmap,cells},transfer);
    } catch {bitmap?.close();for(const cell of cells)cell.image.close();self.postMessage({id,invalid:true});}
    finally {source.close();}
    return;
  }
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
