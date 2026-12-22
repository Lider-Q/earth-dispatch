
// Optional Windows/Chromium development benchmark; not an app dependency.
const {chromium}=require(process.env.EARTH_PLAYWRIGHT||'playwright-core');
const path=require('node:path'),assert=require('node:assert/strict'),fs=require('node:fs'),{pathToFileURL}=require('node:url');
const args=process.argv.slice(2), narrow=args.includes('--narrow'), noNet=args.includes('--offline'), fixture=!noNet&&!args.includes('--live'), cadence=args.includes('--cadence');
const exe=process.env.EARTH_BROWSER||'C:/Program Files/Google/Chrome/Application/chrome.exe', tag=process.env.EARTH_RUN||'before';
const root=path.resolve(__dirname,'..');
const repeats=Math.max(1,Math.min(5,Number(process.env.EARTH_REPEATS)||1)), dir=path.resolve(root,'.release','performance');
fs.mkdirSync(dir,{recursive:true});
const entrance=folder=>pathToFileURL(path.resolve(folder,noNet?'Preview.html':'Open-Online.html')).href;
const q=(a,p)=>{a=[...a].sort((a,b)=>a-b);return a.length?+a[Math.ceil(a.length*p)-1].toFixed(2):null;};
const stats=a=>({count:a.length,p50:q(a,.5),p95:q(a,.95),over50:a.filter(n=>n>50).length,max:q(a,1)});
const f=v=>Buffer.from(v);
const vint=n=>{let b=[];n=n>>>0;while(n>127){b.push(n&127|128);n>>>=7;}b.push(n);return f(b);};
const bytes=(field,data)=>Buffer.concat([vint((field<<3)|2),vint(data.length),data]);
const val=(field,n)=>Buffer.concat([vint(field<<3),vint(n)]);
const zip=n=>((n<<1)^(n>>31))>>>0;
function denseTile(){
  const features=[];
  for(let i=0;i<320;i++){
    const g=[9,zip((i*173)%3700),zip((i*97)%3700),28*8+2];
    for(let j=0;j<28;j++)g.push(zip(5+(j*31+i)%32),zip(((j*73+i*41)%45)-18));
    const item=Buffer.concat([bytes(2,f([0,i%3])),val(3,2),bytes(4,Buffer.concat(g.map(vint)))]);
    features.push(bytes(2,item));
  }
  const layer=Buffer.concat([bytes(1,f('transportation')),...features,bytes(3,f('class')),
    ...['primary','secondary','residential'].map(s=>bytes(4,bytes(1,f(s)))),val(5,4096),val(15,2)]);
  return bytes(3,layer);
}
const details=async p=>p.evaluate(()=>{
 const d=document,w=d.querySelector('#map-window'),c=d.querySelector('#map-camera'),hit=d.querySelector('#map-hit'),f=d.querySelector('#flat-pixels');
 return {view:w.dataset.view,scale:+d.querySelector('#map-scale').dataset.scaleMeters,z:+c.dataset.mapZoom,z3:+c.dataset.zoom,
 cx:+hit.getAttribute('cx'),cy:+hit.getAttribute('cy'),online:f.dataset.streetTiles||0,mode:f.dataset.basemap,
 renderer:d.querySelector('#globe-pixels').dataset.renderer};
});
async function run(b,file){
 const p=await b.newPage({viewport:narrow?{width:390,height:844}:{width:1707,height:960},deviceScaleFactor:narrow?2:1.5,isMobile:narrow,hasTouch:narrow});
 const error=[],network=[];
 p.on('pageerror',e=>error.push(e.message));p.on('request',r=>{if(r.url().startsWith('https:'))network.push(r.url());});
 if(fixture){
  const vector=denseTile(),origin='https://tiles.openfreemap.org';
  await p.route(origin+'/**',async r=>{
    if(r.request().url().endsWith('/planet'))return r.fulfill({status:200,json:{tiles:[origin+'/planet/fixtures/{z}/{x}/{y}.pbf'],maxzoom:14}});
    await new Promise(s=>setTimeout(s,65));
    await r.fulfill({status:200,contentType:'application/x-protobuf',body:vector}).catch(()=>{});
  });
 }
 await p.addInitScript(()=>{
  const P=performance, base={raf:[],visual:[],latency:[],inputQueue:[],gestures:[],long:[],longFrame:[],startup:{},tag:'boot'}, traces=window.__PERF=base;
  let priorGlobal=0,latestInput=null,lastSig='',camera=null;
  for(const type of ['pointermove','wheel'])document.addEventListener(type,e=>{
    if(e.target.closest?.('#world-map')){
      latestInput={t:e.timeStamp,tag:base.tag};
      const delivered=P.now();
      base.inputQueue.push([base.tag,Math.max(0,delivered-e.timeStamp)]);
      if(type==='wheel'||e.currentTarget.querySelector('#world-map')?.classList.contains('dragging'))
        base.gestures.push([base.tag,e.timeStamp,delivered,type]);
    }
  },{capture:true,passive:true});
  try{new PerformanceObserver(list=>{for(const e of list.getEntries())base.long.push([e.startTime,e.duration]);}).observe({type:'longtask',buffered:true});}catch{}
  try{
   new PerformanceObserver(list=>{for(const e of list.getEntries())
     base.longFrame.push([base.tag,e.startTime,e.duration,e.blockingDuration,e.renderStart,e.styleAndLayoutStart]);
   }).observe({type:'long-animation-frame',buffered:true});
  }catch{}
  try{new PerformanceObserver(list=>{for(const e of list.getEntries())base.startup[e.name]=e.startTime;}).observe({type:'paint',buffered:true});}catch{}
  try{
    new PerformanceObserver(list=>{
      for(const e of list.getEntries())if(e.identifier==='earth-first-frame'&&e.renderTime)
        base.startup.firstRealGlobe=e.renderTime;
    }).observe({type:'element',buffered:true});
  }catch{}
  function ready(){
   const w=document.querySelector('#world-map'),c=document.querySelector('#map-camera');
   if(!w||!c)return;
   if(!camera){
    camera=c;
    new MutationObserver(()=>{
      if(latestInput&&P.now()-latestInput.t<300){
       const l=latestInput;latestInput=null;requestAnimationFrame(()=>base.latency.push([l.tag,P.now()-l.t]));
      }
    }).observe(c,{attributes:true,attributeFilter:['data-center','data-map-zoom','data-zoom']});
   }
   if(w.dataset.terrain==='ready'&&base.startup.terrain===undefined)base.startup.terrain=P.now();
   if(base.startup.input===undefined&&w.getAttribute('tabindex')==='0')base.startup.input=P.now();
  }
  base.set=tag=>{base.tag=tag;lastSig='';};
  requestAnimationFrame(function tick(t){
    ready();if(priorGlobal)base.raf.push([base.tag,t-priorGlobal]);priorGlobal=t;
    const w=document.querySelector('#map-window'),f=document.querySelector('#flat-pixels');
    const sig=camera?.dataset.center+';'+camera?.dataset.zoom+';'+w?.dataset.view+';'+f?.dataset.streetTiles;
    if(sig!==lastSig){lastSig=sig;base.visual.push([base.tag,t]);}
    requestAnimationFrame(tick);
  });
 });
 const mark=s=>p.evaluate(s=>__PERF.set(s),s), box=()=>p.locator('#world-map').boundingBox();
 const wait=n=>p.waitForTimeout(n);
 const start=Date.now();
 try{
  await p.goto(file,{waitUntil:'domcontentloaded'});
  await p.waitForFunction(()=>document.querySelector('#world-map').dataset.terrain==='ready');
  const readyWall=Date.now()-start;
  const u=await p.evaluate(()=>({userAgent:navigator.userAgent,dpr:devicePixelRatio,viewport:[innerWidth,innerHeight]}));
  await mark('spin');await wait(1500);
  let rect=await box(), state=await details(p),x=Math.round(rect.x+state.cx),y=Math.round(rect.y+state.cy);
  await mark('globeDrag');await p.mouse.move(x,y);await p.mouse.down();
  for(let i=1;i<=64;i++){await p.mouse.move(x+Math.sin(i/15)*130,y+Math.sin(i/11)*46);await wait(12);}
  await p.mouse.up();await wait(70);
  await mark('forward');const oldMode=state.view;
  await p.mouse.move(x+22,y+10);
  for(let i=0;i<44;i++){
   await p.mouse.wheel(0,-100);await wait(14);
   state=await details(p);
   if(state.view==='flat'&&state.scale<=100000)break;
  }
  assert.equal(oldMode,'globe');assert.equal(state.view,'flat');assert.ok(state.scale<=100000);
  const crossed=state;await mark('networkWait');
  if(!noNet)await p.waitForFunction(()=>+document.querySelector('#flat-pixels').dataset.streetTiles>0,null,{timeout:14000});
  await p.locator('#place-search').fill('Paris');await p.locator('#place-search').press('Enter');
  if(!noNet)await p.waitForFunction(()=>+document.querySelector('#flat-pixels').dataset.streetTiles>0,null,{timeout:14000});
  await wait(300);
  const worker=await p.locator('#flat-pixels').getAttribute('data-street-decoder');
  const refinement=await p.locator('#globe-pixels').getAttribute('data-refinement');
  state=await details(p);rect=await box();x=Math.round(rect.x+rect.width*.55);y=Math.round(rect.y+rect.height*.45);
  const drive=async (client,size,interval,fields)=>{
   const promises=[],t0=performance.now();
   for(let i=0;i<size;i++){
    const until=t0+i*interval-performance.now();
    if(until>0)await new Promise(resolve=>setTimeout(resolve,until));
    promises.push(client.send('Input.dispatchMouseEvent',fields(i)));
   }
   await Promise.all(promises);
  };
  const sender=cadence?await p.context().newCDPSession(p):null;
  await mark('flatPan');await p.mouse.move(x,y);await p.mouse.down();
  if(sender)await drive(sender,105,12,i=>({type:'mouseMoved',button:'left',buttons:1,x:x+Math.sin((i+1)/26)*140,y:y+Math.sin((i+1)/22)*88}));
  else for(let i=1;i<=105;i++){await p.mouse.move(x+Math.sin(i/26)*140,y+Math.sin(i/22)*88);await wait(9);}
  await p.mouse.up();await wait(150);
  await mark('flatZoom');
  if(sender){
    await p.mouse.move(x,y);
    await drive(sender,31,18,i=>({type:'mouseWheel',x,y,deltaX:0,deltaY:i<15?-96:88}));
    await sender.detach();
  } else for(let i=0;i<31;i++){await p.mouse.wheel(0,i<15?-96:88);await wait(14);}
  await wait(150);
  await mark('reverse');
  for(let i=0;i<65;i++){
   await p.mouse.wheel(0,122);await wait(14);state=await details(p);
   if(state.view==='globe')break;
  }
  assert.equal(state.view,'globe');
  for(let i=0;i<8;i++){await p.mouse.wheel(0,82);await wait(16);}
  await wait(350);await mark('done');
  const data=await p.evaluate(()=>({...__PERF,set:undefined}));
  const result={u,fixture,narrow,noNet,cadence,worker,refinement,initialRenderer:state.renderer,readyWall,startup:data.startup,long:data.long,longFrames:data.longFrame,requests:network.length,crossed,errors:error,phases:{}};
  for(const k of ['boot','spin','globeDrag','forward','networkWait','flatPan','flatZoom','reverse']){
   const v=data.visual.filter(([tag])=>tag===k).map(([,t])=>t);
   const frameGaps=v.slice(1).map((t,i)=>[v[i],t]).filter(([a,b])=>b-a>50).map(([a,b])=>{
    const gestures=data.gestures.filter(([tag,at,received])=>tag===k&&at>a&&received<b);
    return {start:+a.toFixed(1),gap:+(b-a).toFixed(1),inputs:gestures.length,
      longestRequest:gestures.length?+(b-gestures[0][1]).toFixed(1):0,
      longestDelivered:gestures.length?+(b-gestures[0][2]).toFixed(1):0};
   });
   result.phases[k]={raf:stats(data.raf.filter(([tag])=>tag===k).map(([,dt])=>dt)),
                    pictures:stats(v.slice(1).map((t,i)=>t-v[i])), slowPictures:frameGaps,
                    input:stats(data.latency.filter(([tag])=>tag===k).map(([,dt])=>dt)),
                    eventQueue:stats(data.inputQueue.filter(([tag])=>tag===k).map(([,dt])=>dt)),
                    blockedMs:+data.longFrame.filter(([tag])=>tag===k).reduce((n,x)=>n+x[3],0).toFixed(1)};
  }
  assert.deepEqual(error,[]);
  return result;
 }finally{await p.close();}
}
(async()=>{
 const b=await chromium.launch({headless:!args.includes('--visible'),executablePath:exe,args:process.platform==='win32'?['--enable-gpu','--use-angle=d3d11']:[]});
 try{
  const s=await b.newBrowserCDPSession(), {gpu}=await s.send('SystemInfo.getInfo');
  const renderer=gpu?.auxAttributes?.glRenderer;
  const groups=[{tag,folder:root,exe,renderer,runs:[]}];
  if(process.env.EARTH_BASELINE)groups.unshift({tag:tag+'-baseline',folder:process.env.EARTH_BASELINE,exe,renderer,runs:[]});
  for(let i=0;i<repeats;i++){
    const order=i%2?[...groups].reverse():groups;
    for(const group of order){const runData=await run(b,entrance(group.folder));group.runs.push(runData);console.log(JSON.stringify(runData));}
  }
  for(const result of groups){
    const {folder,...publicData}=result;
    fs.writeFileSync(path.join(dir,result.tag+'-'+(narrow?'narrow':noNet?'offline':fixture?'fixture':'live')+'.json'),JSON.stringify(publicData,null,2));
    console.log(JSON.stringify({tag:result.tag,renderer:result.renderer,total:result.runs.length}));
  }
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
