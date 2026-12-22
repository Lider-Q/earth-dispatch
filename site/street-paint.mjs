/** Provider geometry rasterization, shared by main-thread fallback and the worker. */
const fpBound = (n,a,b) => Math.max(a,Math.min(b,n));
const fmRoadStyles = {
  motorway:['#ffdd9a',2.55,'#d8bb83'],trunk:['#ffebbb',2.15,'#e0cda1'],primary:['#fff0c9',1.85,'#d9cba9'],
  secondary:['#fffdf5',1.7,'#d5d2c7'],tertiary:['#fffefa',1.4,'#d5d3cd'],minor:['#fff',1.05,'#d3d5d1'],
  service:['#fcfcfb',.72,'#d7d8d6'],track:['#b3b9a4',.65],path:['#afbc9e',.53], rail:['#a3a5ad',.60],
  transit:['#82899b',.64], ferry:['#5c91ae',.64]
};
function fmStroke(ctx, feature, size) {
  for (const p of feature.paths) {
    if (p.length < 4) continue;
    ctx.moveTo(p[0] * size, p[1] * size);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * size, p[i + 1] * size);
    if (feature.type === 3) ctx.closePath();
  }
}
const fmPaths = new WeakMap();
function fmPath(ctx,f) {
  if(typeof Path2D==='undefined'){ctx.beginPath();fmStroke(ctx,f,1);return null;}
  let path=fmPaths.get(f);
  if(!path){path=new Path2D();fmStroke(path,f,1);fmPaths.set(f,path);}
  return path;
}
export function paintStreetTile({ left, top, size }, layers, ctx, zoom, strokeScale = 1) {
    ctx.save();
    ctx.beginPath(); ctx.rect(Math.floor(left), Math.floor(top), Math.ceil(left + size) - Math.floor(left),
      Math.ceil(top + size) - Math.floor(top)); ctx.clip();
    ctx.translate(left, top);
    ctx.fillStyle = '#f2f3ed'; ctx.fillRect(-1, -1, size + 2, size + 2);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Reuse normalized native paths across pan, tile baking and vector overzoom.
    ctx.scale(size,size);
    const lineScale=strokeScale/size;
    const fill = (layer, color) => {
      ctx.fillStyle = color;
      for (const f of layers[layer] || []) {
        if (f.type !== 3) continue;
        const path=fmPath(ctx,f);if(path)ctx.fill(path,'evenodd');else ctx.fill('evenodd');
      }
    };
    fill('landcover', '#e1ebd7'); fill('landuse', '#efece7'); fill('park', '#d8e8ce');
    fill('water', '#beddec');
    if(zoom>=13) fill('building', '#e1ded6');
    for (const layer of ['waterway', 'boundary', 'aeroway']) {
      if (layer === 'boundary') ctx.setLineDash([3*lineScale,3*lineScale]);
      for (const f of layers[layer] || []) {
        ctx.strokeStyle = layer === 'waterway' ? '#a3cce0' : layer === 'boundary' ? '#b6b5b0' : '#bdc1ce';
        ctx.lineWidth = (layer === 'waterway' ? 1.15 : .8)*lineScale;
        if(layer==='boundary'&&zoom<10&&Number(f.attrs.admin_level)>4)continue;
        const path=fmPath(ctx,f);if(path)ctx.stroke(path);else ctx.stroke();
      }
      if(layer==='boundary')ctx.setLineDash([]);
    }
    const roads=layers.transportation||[];
    const rank={'ferry':0,'path':1,'track':1,'rail':2,'transit':2,'service':3,'minor':4,'tertiary':5,'secondary':6,'primary':7,'trunk':8,'motorway':9};
    const style=f=>Object.hasOwn(fmRoadStyles,f.attrs.class)?fmRoadStyles[f.attrs.class]:fmRoadStyles.minor;
    const order=f=>Object.hasOwn(rank,f.attrs.class)?rank[f.attrs.class]:4;
    const batches=Array.from({length:10},()=>[]);
    for(const r of roads) {
      const level=order(r);
      if(level<=1&&zoom<13||level===3&&zoom<14||level===4&&zoom<12||level===5&&zoom<10||
         level===6&&zoom<8||level===7&&zoom<6)continue;
      batches[level].push(r);
    }
    const drawRoad=f=>{
      const [color,width,casing]=style(f);
      const w=width*fpBound(.85+(zoom-12)*.105,.47,1.6)*lineScale;
      const path=fmPath(ctx,f),stroke=()=>path?ctx.stroke(path):ctx.stroke();
      if(casing){ctx.strokeStyle=casing;ctx.lineWidth=w+1.05*lineScale;stroke();}
      ctx.strokeStyle=color;ctx.lineWidth=w;stroke();
    };
    for(const batch of batches)for(const road of batch)drawRoad(road);
    ctx.restore();
  }
