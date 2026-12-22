import { decodeFlatVectorTile } from './street-vector.mjs';

export class StreetDecodeQueue {
  constructor() { this.jobs=new Map();this.sequence=0; }
  start() {
    if(this.worker||this.unavailable||typeof Worker==='undefined')return this.worker;
    try {
      const built=document.getElementById('street-decoder-source');
      if(built)this.url=URL.createObjectURL(new Blob([atob(built.content.textContent.trim())],{type:'text/javascript'}));
      this.worker=new Worker(this.url||new URL('./street-worker.mjs',location.href),{type:built?'classic':'module',name:'earth-street-decoder'});
      this.worker.addEventListener('message',event=>{
        const {id,parsed,invalid,bitmap,cells}=event.data,job=this.jobs.get(id);
        if(!job){bitmap?.close();for(const cell of cells||[])cell.image.close();return;}
        if(invalid)job.reject(Error('invalid street geometry'));else job.resolve({layers:parsed,bitmap,cells});
        this.cleanup(id);
      });
      this.worker.addEventListener('error',()=>{
        this.unavailable=true;
        this.dispose();
      });
    } catch {this.unavailable=true;this.dispose();}
    return this.worker;
  }
  cleanup(id) {
    const job=this.jobs.get(id);
    if(job){job.signal.removeEventListener('abort',job.abort);this.jobs.delete(id);}
  }
  dispose() {
    this.worker?.terminate();this.worker=null;
    if(this.url)URL.revokeObjectURL(this.url);
    this.url=null;
    for(const [id,job] of this.jobs){job.reject(Error('street decoder stopped'));this.cleanup(id);}
  }
  async decode(data,signal,bake) {
    if(signal.aborted)throw Error('street request canceled');
    // Tiny responses are already fast; reserve off-thread work for blobs that
    // compete with input. The worker receives bytes, never URLs or credentials.
    const worker=data.length>=12_000?this.start():null;
    if(!worker)return {layers:decodeFlatVectorTile(data)};
    try {
      const buffer=data.slice();
      return await this.submit({bytes:buffer,bake},[buffer.buffer],signal);
    } catch(error) {
      if(signal.aborted||!this.unavailable)throw error;
      return {layers:decodeFlatVectorTile(data)};
    }
  }
  submit(fields,transfer,signal) {
    if(!this.worker||signal.aborted)return Promise.reject(Error('street request canceled'));
    return new Promise((resolve,reject)=>{
      const id=++this.sequence;
      const abort=()=>{this.cleanup(id);reject(Error('street request canceled'));};
      this.jobs.set(id,{resolve,reject,abort,signal});
      signal.addEventListener('abort',abort,{once:true});
      try{this.worker.postMessage({id,...fields},transfer);}
      catch(error){this.cleanup(id);reject(error);}
    });
  }
  warmTexture(source,signal){
    if(!this.start()||signal.aborted){source.close();return Promise.reject(Error('Map texture worker unavailable'));}
    return this.submit({source},[source],signal).then(({bitmap,cells})=>{
      if(!bitmap)throw Error('Missing map texture');
      return {bitmap,cells};
    });
  }
  async bake(layers,bake,signal){
    const result=await this.submit({layers,bake},[],signal);
    if(!result.bitmap)throw Error('offscreen street raster unavailable');
    return result.bitmap;
  }

}
