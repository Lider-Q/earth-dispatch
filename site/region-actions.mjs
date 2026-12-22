import { packagedAsset } from './local-start.mjs';
import { t } from './i18n.mjs';
import { PACK_MAX_BYTES,PACK_MAX_FILE,makeEarthPack,parseRegionBounds,readEarthPack,regionCenter } from './region-pack.mjs';

export function installRegionActions(doc,atlas) {
  const el=id=>doc.querySelector('#'+id);
  const status=el('region-status'), download=el('region-save');
  const inputPack=el('region-open'), inputJpeg=el('region-image');
  let current=null,busy=false,tone='';
  const show=key=>{
    tone=key;
    status.textContent=key?t(key):'';
  };
  const restoreControls=()=>{
    busy=false;
    el('region-make').disabled=false; inputPack.disabled=false; el('region-demo').disabled=false;
  };
  async function use(text) {
    if(!atlas.pixels.gpu?.width)throw new Error('Hardware rendering unavailable');
    const pack=await readEarthPack(text);
    await atlas.pixels.gpu.ultra.loadPack(pack);
    current=text;download.disabled=false;
    el('region-active-name').textContent=pack.label;
    atlas.focusOffline(...regionCenter(pack.bounds));
  }
  async function run(action) {
    if(busy)return;
    if(!atlas.pixels.gpu?.width){show('区域包需要硬件加速');return;}
    busy=true; inputPack.disabled=true; el('region-make').disabled=true; el('region-demo').disabled=true;
    show('正在检查区域包');
    try {await action();show('区域包可离线使用');}
    catch {show('区域包未打开');}
    finally {restoreControls();}
  }
  function copy(text,name) {
    const link=doc.createElement('a'),url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
    link.href=url; link.download=name;
    link.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
  inputPack.addEventListener('change',ev=>{
    const file=ev.target.files?.[0]; inputPack.value='';
    if(!file)return;
    void run(async()=>{
      if(file.size>PACK_MAX_FILE)throw new Error('File too large');
      await use(await file.text());
    });
  });
  el('region-demo').addEventListener('click',()=>{
    void run(async()=>{
      const embedded=await packagedAsset('regional-example-pack',doc);
      let text;
      if(embedded)text=embedded.content.textContent.trim();
      else {
        const response=await fetch('./assets/regional/taihu-sentinel.earth-region.json');
        if(!response.ok)throw new Error('Example pack unavailable');
        text=await response.text();
      }
      await use(text);
    });
  });
  el('region-make').addEventListener('click',()=>{
    void run(async()=>{
      const file=inputJpeg.files?.[0];
      if(!el('region-rights').checked||!file||file.size>PACK_MAX_BYTES)throw new Error('Missing authorized image');
      const bounds=parseRegionBounds(el('region-bbox').value);
      const meta={source:'user-authorized',label:el('region-name').value,
        imageryDate:el('region-date').value,attribution:el('region-attribution').value,license:el('region-license').value};
      const bytes=new Uint8Array(await file.arrayBuffer());
      await use(JSON.stringify(await makeEarthPack(bounds,bytes,meta)));
    });
  });
  download.addEventListener('click',()=>{if(current)copy(current,'earth-dispatch-area.earth-region.json');});
  return {
    localize() {if(tone)show(tone);}
  };
}
