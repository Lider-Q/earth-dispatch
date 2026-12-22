/** Street geometry only; this worker has no fetch or storage operations. */
import { decodeFlatVectorTile } from './street-vector.mjs';
self.addEventListener('message',event=>{
  const {id,bytes}=event.data;
  try {
    const parsed=decodeFlatVectorTile(bytes),transfers=[];
    for(const layer of Object.values(parsed))for(const feature of layer) {
      feature.paths=feature.paths.map(path=>{
        const coordinates=new Float64Array(path);
        transfers.push(coordinates.buffer);
        return coordinates;
      });
    }
    self.postMessage({id,parsed},transfers);
  } catch {
    self.postMessage({id,invalid:true});
  }
});
