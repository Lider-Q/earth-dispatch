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
        const {id,parsed,invalid}=event.data,job=this.jobs.get(id);
        if(!job)return;
        if(invalid)job.reject(Error('invalid street geometry'));else job.resolve(parsed);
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
  async decode(data,signal) {
    if(signal.aborted)throw Error('street request canceled');
    // Tiny responses are already fast; reserve off-thread work for blobs that
    // compete with input. The worker receives bytes, never URLs or credentials.
    const worker=data.length>=12_000?this.start():null;
    if(!worker)return decodeFlatVectorTile(data);
    try {
      return await new Promise((resolve,reject)=>{
        const id=++this.sequence;
        const abort=()=>{this.cleanup(id);reject(Error('street request canceled'));};
        this.jobs.set(id,{resolve,reject,abort,signal});
        signal.addEventListener('abort',abort,{once:true});
        const buffer=data.slice();
        try{worker.postMessage({id,bytes:buffer},[buffer.buffer]);}
        catch(e){this.cleanup(id);reject(e);}
      });
    } catch(error) {
      if(signal.aborted||!this.unavailable)throw error;
      return decodeFlatVectorTile(data);
    }
  }
}
