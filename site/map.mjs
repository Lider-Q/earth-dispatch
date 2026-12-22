import { afterFirstPaint } from './local-start.mjs';
import { ULTRA_MAX, WUXI_CENTER, inRegion } from './globe-ultra.mjs';
import { DETAIL_MAX_ZOOM } from './globe-detail.mjs';
import { t, locale } from './i18n.mjs';
import { FlatMap, FLAT_MAX_LAT, FLAT_MAX_ZOOM, MAP_EARTH_RADIUS, STREET_SCALE_EDGE_MPP, flatMetersPerPixel, mapScaleMeters } from './flat-map.mjs';
import { cluster, markerPoint } from './core.mjs';
import { PlanetPixels, orbitProject, wrapLongitude } from './orbit.mjs';
import { globeHandoffScale, placeFlatHandoff, placeOrbitAnchor, projectionIn, projectionOut, screenToOrbit, zoomWheelFactor } from './gesture.mjs';
import { PlaceFinder } from './place-finder.mjs';

const NS = 'http://www.w3.org/2000/svg';
const bound = (v, start, end) => Math.min(end, Math.max(start, v));
const START = [104, 26];
function svgNode(tag, props, text = null) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(props)) node.setAttribute(name, value);
  if (text !== null) node.textContent = text;
  return node;
}

export class AtlasMap {
  constructor(onPoint, onGroup, speed = 1) {
    this.svg = document.querySelector('#world-map');
    this.bootstrap=document.querySelector('#globe-bootstrap');
    this.scrollGuard=document.querySelector('#map-scroll-guard');
    this.nativeWheel=!!(this.scrollGuard&&globalThis.CSS?.supports('overscroll-behavior-y','contain')&&
      globalThis.CSS?.supports('scrollbar-width','none'));
    if(this.nativeWheel)this.scrollGuard.setAttribute('data-native-wheel','');
    this.camera = document.querySelector('#map-camera');
    this.layer = document.querySelector('#map-markers');
    this.hit = document.querySelector('#map-hit');
    this.flatHit = document.querySelector('#flat-hit');
    this.mode = 'globe';
    this.handoffLocked=false;this.projectionRelay=null;this.returnGate=null;this.wideGlobe=false;
    this.handoffStatus=document.querySelector('#map-handoff-status');
    this.window = document.querySelector('#map-window');
    this.stage = document.querySelector('#atlas');
    this.flatGauge=document.querySelector('#map-stage-size');
    this.news = document.querySelector('#map-news-toggle');
    this.newsClose = document.querySelector('#map-news-close');
    this.newsPanel = document.querySelector('#dispatch-drawer');
    this.offlineCredit = document.querySelector('#offline-city-credit');
    this.placePin = document.querySelector('#map-place-pin');
    this.placeFinder = new PlaceFinder(row => this.focusCity(row), () => {this.activePlace=null; this.paint();});
    this.news.addEventListener('click',()=>this.showDispatches(this.stage.getAttribute('data-news-open')!=='true',true));
    this.newsClose.addEventListener('click',()=>this.showDispatches(false,true));
    this.newsPanel.addEventListener('keydown',e=>{if(e.key==='Escape'&&(this.mode==='flat'||this.wideGlobe)){
      e.preventDefault();this.showDispatches(false,true);
    }});
    document.querySelector('.skip').addEventListener('click',()=>this.showDispatches(true));
    this.switchGlobe = document.querySelector('#view-globe');
    this.switchFlat = document.querySelector('#view-flat');
    this.streetToggle = document.querySelector('#street-toggle');
    this.streetStatus = document.querySelector('#street-status');
    this.streetCredit = document.querySelector('#street-credit');
    this.flatCanvas = document.querySelector('#flat-pixels');
    this.switchGlobe.addEventListener('click', () => {
      const returning=this.mode==='flat';
      const cameFromZoom=this.window.getAttribute('data-automatic-handoff')==='true';
      this.switchView('globe');
      if(returning) {
        const threshold=globeHandoffScale(this.geometry(1)[2],Math.min(this.globeCap(),DETAIL_MAX_ZOOM));
        this.handoffLocked=cameFromZoom||this.scale>=threshold*.78;
        this.labelMap();
      }
    });
    this.switchFlat.addEventListener('click', () => {
      // A deliberate 2D choice pins this projection, even if already selected.
      this.projectionRelay=null;
      this.window.removeAttribute('data-automatic-handoff');
      this.switchView('flat');
    });
    this.streetToggle.addEventListener('click', () => this.setStreetOnline(!this.ensureFlat().online,true));
    globalThis.addEventListener?.('online',()=>this.flat?.networkChanged(true));
    globalThis.addEventListener?.('offline',()=>this.flat?.networkChanged(false));
    this.orbits = document.querySelector('#orbits');
    this.pixels = new PlanetPixels(document.querySelector('#globe-pixels'), document.querySelector('#globe-hd'), changedRenderer => {
      if(changedRenderer)this.syncUltra();
      if (this.mode === 'globe' && !this.pixels?.gpu && !this.returnGate && this.scale > 3.2) { this.syncUltra(); this.zoom(3.2); }
      else this.queuePaint();
    },()=>Boolean(this.pointer||this.pan||this.wheeling));
    this.spin = document.querySelector('#spin-toggle');
    this.readout = document.querySelector('#orbit-coords');
    this.level = document.querySelector('#orbit-level');
    this.scaleRule = document.querySelector('#map-scale');
    this.scaleLine = document.querySelector('#map-scale-line');
    this.scaleValue = document.querySelector('#map-scale-value');
    this.imagery = document.querySelector('#imagery-note');
    this.imageryCredit = document.querySelector('#sentinel-credit');
    this.packCredit = document.querySelector('#region-credit');
    this.onlineDetails = document.querySelector('#online-satellite');
    this.wuxiButton = document.querySelector('#wuxi-sample');
    this.ultraHere = document.querySelector('#zoom-ultra-here');
    this.ultraHere.addEventListener('click', () => {
      if (!this.pixels.gpu?.ultra.allowed) return;
      this.pan=null; this.handoffLocked=true; this.zoom(ULTRA_MAX);
      document.querySelector('#appearance').removeAttribute('open');
      this.svg.focus({preventScroll:true});
    });
    this.onlineDetails.addEventListener('change', () => {
      if(this.onlineDetails.checked)this.handoffLocked=true;
      this.pixels.gpu?.ultra.enable(this.onlineDetails.checked);
      this.syncUltra(); this.paint();
    });
    document.querySelector('#appearance-reset').addEventListener('click', () => {
      this.onlineDetails.checked=false;
      this.pixels.gpu?.ultra.enable(false);
      this.syncUltra(); this.paint();
    });
    this.wuxiButton.addEventListener('click', () => {
      if (!this.pixels.gpu?.width) return;
      this.pixels.gpu.ultra.useBuiltinRegion();
      this.focusOffline(...WUXI_CENTER);
    });
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
    this.speed = speed;
    this.auto = !this.reduced.matches && speed > 0;
    this.intro = true; this.phase = 0;
    this.callout=null;
    this.width=800;this.height=550;this.mapRect=null;this.sizePrimed=false;
    const forgetRects=()=>{this.mapRect=null;this.flatRect=null;};
    globalThis.addEventListener?.('scroll',event=>{if(event.target!==this.scrollGuard)forgetRects();},{capture:true,passive:true});
    globalThis.addEventListener?.('resize',forgetRects,{passive:true});
    this.scale = 1; [this.lon, this.lat] = START;
    this.pan = null; this.pointer = null; this.contacts = new Map(); this.id = null;
    this.events = []; this.nodes = [];
    this.onPoint = onPoint; this.onGroup = onGroup;
    document.querySelector('#zoom-in').addEventListener('click', () => this.zoom(this.scale * (this.mode === 'flat' ? 2 : 1.45), undefined, false, undefined, true));
    document.querySelector('#zoom-out').addEventListener('click', () => this.zoom(this.scale / (this.mode === 'flat' ? 2 : 1.45),undefined,false,undefined,true));
    document.querySelector('#zoom-reset').addEventListener('click', () => this.reset());

    this.reduced.addEventListener?.('change', e => this.setSpin(!e.matches));
    this.svg.addEventListener('pointerdown', e => this.start(e));
    this.svg.addEventListener('pointermove', e => this.move(e));
    this.svg.addEventListener('pointerup', e => this.stop(e));
    this.svg.addEventListener('pointercancel', e => this.stop(e));
    this.svg.addEventListener('wheel', e => this.wheel(e), { passive: this.nativeWheel });
    this.svg.addEventListener('dblclick',e=>{
      if(this.mode!=='flat'||e.target.closest?.('.marker')||performance.now()-(this.lastTouchZoom??-1000)<450)return;
      e.preventDefault();
      this.zoom(this.scale*(e.shiftKey ? .5 : 2),this.local(e),false,undefined,true);
    });
    this.svg.addEventListener('lostpointercapture', e => this.stop(e));
    // Ignore the synthetic click after a drag or a two-finger pinch.
    this.svg.addEventListener('click', e => {
      if (this.ignoreClick && e.detail) { e.stopPropagation(); e.preventDefault(); }
    }, true);
    this.svg.addEventListener('keydown', e => {
      if (e.target !== this.svg) return;
      const steps = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] };
      if (Object.hasOwn(steps, e.key)) {
        e.preventDefault(); this.stopGlide();this.setSpin(false); this.pan = null;
        if(this.mode === 'flat') {
          const [dx,dy]=steps[e.key]; this.takeFlatView(this.flat.panBy(dx*-5,dy*6));
        } else {
          this.lon = wrapLongitude(this.lon + steps[e.key][0] / this.scale);
          this.lat = bound(this.lat + steps[e.key][1] / this.scale, -90, 90);
        }
        this.paint();
      } else if (e.key === '+' || e.key === '-') {
        e.preventDefault(); const gain=this.mode === 'flat' ? 2 : 1.45; this.zoom(this.scale * (e.key === '+' ? gain : 1 / gain),undefined,false,undefined,true);
      } else if (e.key === 'Home') { e.preventDefault(); this.reset(); }
    });
    // Expose a focusable control only once every first-gesture handler is wired.
    this.svg.setAttribute('tabindex','0');
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(entries => {
        for(const entry of entries){
          if(entry.target===this.flatGauge){
            this.flatRect=this.flatGauge.getBoundingClientRect();
            this.reserveFlatCanvas();continue;
          }
          const {width,height}=entry.contentRect;
          if(width>0&&height>0&&(Math.abs(width-this.width)>.15||Math.abs(height-this.height)>.15)){
            this.width=width;this.height=height;this.mapRect=null;this.sizePrimed=true;
            if(this.initialScene)this.sky(this.mode==='globe');else this.hitViewport();

            if(this.mode==='flat')this.fitFlat();
            this.queuePaint();
          }
        }
      });
      this.observer.observe(this.svg);
      if(this.flatGauge)this.observer.observe(this.flatGauge);
    }
    const prepareHit=()=>{this.primeSize();this.hitViewport();};
    if(typeof requestAnimationFrame==='function')requestAnimationFrame(prepareHit);
    else prepareHit();
    afterFirstPaint(()=>{
      this.initialScene=true;
      this.primeSize();this.sky(this.mode==='globe');
      if(!this.streetConfigured)this.setStreetOnline(this.initialStreetSetting());
      this.paint();this.setSpin(this.auto);this.labelMap();
    });
  }
  primeSize(){
    if(this.sizePrimed)return;
    const box=this.svg.getBoundingClientRect?.();
    if(box?.width>0&&box.height>0){
      this.width=box.width;this.height=box.height;this.mapRect=box;this.sizePrimed=true;
    }
  }
  hitViewport(){
    this.svg.setAttribute('viewBox','0 0 '+this.width+' '+this.height);
    if(this.mode==='globe'){
      const [cx,cy,r]=this.geometry();
      this.hit.setAttribute('cx',cx);this.hit.setAttribute('cy',cy);this.hit.setAttribute('r',r);
    }
  }
  async renderLand() {
    this.ensureFlat().warm();
    await this.pixels.load();
    this.svg.setAttribute('data-terrain', 'ready');
    this.syncUltra();
    // Share the already-decoded texture. Warm projection off the switch path.
    if(this.pixels.decoded)this.ensureFlat().setTexture(this.pixels.decoded);
    if(this.pendingView) this.switchView(this.pendingView);
    else this.paint();
    if(this.bootstrap)this.bootstrap.hidden=true;
  }
  terrainFailed() {
    if(this.bootstrap)this.bootstrap.hidden=true;
    this.noTerrain=true;
    if(this.pendingView)this.switchView(this.pendingView);
  }
  reserveFlatCanvas(){
    if(this.flatReserveTask||this.mode!=='globe')return;
    const idle=()=>{
      this.flatReserveTask=0;
      if(this.mode!=='globe')return;
      if(this.pointer||this.wheeling||this.pan){this.reserveFlatCanvas();return;}
      const target=this.flatRect??this.flatGauge?.getBoundingClientRect?.();
      this.flat?.reserveSurface(target?.width,target?.height,globalThis.devicePixelRatio);
    };
    this.flatReserveTask=typeof requestIdleCallback==='function'?
      requestIdleCallback(idle,{timeout:500}):setTimeout(idle,170);
  }
  ensureFlat() {
    if(!this.flat) {
      this.flat=new FlatMap(this.flatCanvas,{onStatus:state=>this.streetStyle(state),onPaint:()=>this.queuePaint()});
      this.flat.setSuspended(this.mode!=='flat');
    }
    return this.flat;
  }
  streetPreference() {
    // The ordinary downloadable file and the explicit online shortcut are
    // independent. Turning on the shortcut never changes a fresh offline tab.
    if(location.protocol==='file:') {
      const online=new URLSearchParams(location.search).get('streets')==='online';
      return {area:'sessionStorage',key:'earth-dispatch.streets.'+(online?'online':'offline'),online};
    }
    return {area:'localStorage',key:'earth-dispatch.online-streets',online:location.protocol==='http:'||location.protocol==='https:'};
  }
  initialStreetSetting() {
    const {area,key,online}=this.streetPreference();
    try {
      const saved=globalThis[area]?.getItem(key);
      if(saved==='on'||saved==='off')return saved==='on';
    } catch { /* Some browsers deny storage in a local file context. */ }
    return online;
  }
  setStreetOnline(enabled, remember=false) {
    this.streetConfigured=true;
    if(remember)try {
      const {area,key}=this.streetPreference();
      globalThis[area]?.setItem(key,enabled?'on':'off');
    } catch { /* The setting remains active for the current tab. */ }
    const flat=this.ensureFlat();
    flat.setOnline(enabled);
    this.streetToggle.setAttribute('aria-pressed',String(flat.online));
  }
  focusOffline(lon,lat) {
    this.handoffLocked=true;this.returnGate=null;
    if(this.mode !== 'globe') this.switchView('globe');
    this.onlineDetails.checked=false;this.pixels.gpu?.ultra.enable(false);
    this.syncUltra();this.setSpin(false);this.pan=null;this.lon=lon;this.lat=lat;this.scale=ULTRA_MAX;
    document.querySelector('#appearance').removeAttribute('open');
    this.svg.focus({preventScroll:true});this.drawPoints();
  }
  syncUltra() {
    const can=Boolean(this.pixels.gpu?.width);
    for(const control of [this.onlineDetails,this.wuxiButton]) {
      if (can) control.removeAttribute('disabled');
      else control.setAttribute('disabled','');
    }
    this.onlineDetails.checked=can && this.pixels.gpu.ultra.allowed;
    this.ultraHere.disabled=!this.onlineDetails.checked;
  }
  sky(starsVisible=true) {
    const { width, height } = this, [cx, cy, r] = this.geometry(1);
    this.svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    if(!starsVisible)return;
    const key=width+':'+height;
    if(this.skyKey===key)return;
    this.skyKey=key;
    document.querySelector('#night-sky').setAttribute('viewBox', '0 0 ' + width + ' ' + height);
    const stars = [], buckets=Array.from({length:8},()=>[]);
    let rng = 127481;
    const random = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return rng / 4294967296; };
    for (let i = 0; i < Math.min(290, Math.round(width * height / 1500)); i++) {
      const x = random() * width, y = random() * height;
      // Canvas already masks the sky; omit stars behind the normal-size planet.
      if ((x-cx)**2 + (y-cy)**2 < (r * 1.06)**2) continue;
      const s = random();
      const u=x.toFixed(2),v=y.toFixed(2),starR=(.27+s*.97).toFixed(2);
      const diameter=(2*Number(starR)).toFixed(2);
      const path='M'+u+' '+v+'m-'+starR+' 0a'+starR+' '+starR+' 0 1 0 '+diameter+' 0a'+starR+' '+starR+' 0 1 0 -'+diameter+' 0';
      buckets[s>.86?6+i%2:Math.min(5,Math.floor(s*7))].push(path);
    }
    for(let i=0;i<buckets.length;i++)if(buckets[i].length)
      stars.push(svgNode('path',{d:buckets[i].join(''),opacity:i>=6?.54:.17+i*.067,
        class:i>=6?'warm-star'+(i===7?' star-delay':''):'star'}));
    for (const [rx, ry, name] of [[1.28,.37,'path-orbit'],[1.39,.44,'path-orbit path-dashed']]) {
      stars.push(svgNode('ellipse', {cx,cy,rx:r*rx,ry:r*ry,transform:'rotate(-22 '+cx+' '+cy+')',class:name}));
    }
    this.orbits.replaceChildren(...stars);
  }
  flatStart() {
    return Math.max(0, Math.log2(Math.max(this.width * 1.26, this.height * 1.10) / 256));
  }
  flatZoom() { return this.flatStart() + Math.log2(this.scale); }
  fitFlat() {
    this.flat.resize(this.width,this.height,globalThis.devicePixelRatio);
    this.flatHit.setAttribute('width',this.width);
    this.flatHit.setAttribute('height',this.height);
    this.takeFlatView(this.flat.setView({lon:this.lon,lat:this.lat,zoom:this.flatZoom()}));
  }
  takeFlatView(view) {
    this.lon=view.lon;this.lat=view.lat;this.scale=2**(view.zoom-this.flatStart());
  }
  clearHandoff() {
    this.handoffAnimations?.forEach(a=>a.cancel());this.handoffAnimations=null;this.handoffHurry=false;
    this.window.removeAttribute('data-handoff');
    this.window.removeAttribute('data-handoff-layer');
  }
  fadeProjection(fromRect,newRect,fromView='globe') {
    const layers=(fromView==='flat'?[this.flatCanvas]:[this.pixels.canvas,this.pixels.gpu?.canvas])
      .filter(el=>el&&(fromView==='flat'||!el.hidden)&&el.animate);
    if(this.reduced.matches||!layers.length||!this.window.style||!fromRect||!newRect)return;
    this.window.style.setProperty('--handoff-x',(fromRect.left-newRect.left)+'px');
    this.window.style.setProperty('--handoff-y',(fromRect.top-newRect.top)+'px');
    this.window.style.setProperty('--handoff-width',fromRect.width+'px');
    this.window.style.setProperty('--handoff-height',fromRect.height+'px');
    this.window.setAttribute('data-handoff','true');
    this.window.setAttribute('data-handoff-layer',fromView);
    const animations=layers.map(layer=>layer.animate([{opacity:1},{opacity:0}],{duration:150,easing:'ease-out',fill:'forwards'}));
    this.handoffAnimations=animations;
    void Promise.allSettled(animations.map(a=>a.finished)).then(()=>{
      if(this.handoffAnimations===animations)this.clearHandoff();
    });
  }
  switchView(mode,seam=null) {
    if(mode===this.mode) {this.pendingView=null;this.window.removeAttribute('aria-busy');return;}
    // Keep the last renderer visible until there is imagery for the next one.
    if(this.pixels.ctx&&!this.pixels.decoded&&!this.noTerrain) {
      this.pendingView=mode;this.window.setAttribute('aria-busy','true');return;
    }
    // Read the final viewport before writing view classes. A hidden gauge
    // shares the map layout's CSS rules, avoiding a forced full layout right
    // after changing the workspace at speed.
    const targetRect=seam&&(mode==='globe'||this.wideGlobe?seam.from:(this.flatRect??this.flatGauge?.getBoundingClientRect?.()));
    this.pendingView=null;this.window.removeAttribute('aria-busy');
    this.clearHandoff();
    const touch=seam&&this.contacts.size===2?[...this.contacts].map(([id,[x,y]])=>[
      id,[seam.from.left+x*seam.from.width/this.width,seam.from.top+y*seam.from.height/this.height]
    ]):null;
    this.setSpin(false);this.pan=null;this.stopGlide();
    if(!touch){this.contacts.clear();this.pointer=null;this.pinch=null;this.svg.classList.remove('dragging');}
    const reverse=mode==='globe'&&Boolean(seam);
    this.handoffStatus.hidden=!seam;
    this.wideGlobe=reverse;
    this.returnGate=reverse?{edge:seam.edge}:null;
    this.projectionRelay=mode==='flat'&&seam?{edge:seam.edge,streetReached:false}:null;
    let restoreMapZoom=null;
    if(mode === 'flat') {
      if(this.flatReturn && Math.abs(this.scale-this.flatReturn.bridge)<1e-6) restoreMapZoom=this.flatReturn.zoom;
      // Keep the same session and camera when the selected street layer becomes visible.
      this.ensureFlat().setTexture(this.pixels.decoded);
      this.pixels.gpu?.ultra.clear();
      this.pixels.gpu?.detail.pause();
      this.scale=Math.max(1,this.scale);
    } else {
      const flatZoom=this.flat?.zoom;
      this.flat?.setSuspended(true);
      this.scale=bound(this.scale,1,this.globeCap(false));
      this.flatReturn=!reverse&&Number.isFinite(flatZoom)?{zoom:flatZoom,bridge:this.scale}:null;
    }
    this.mode=mode;
    const planar=mode==='flat';
    this.window.setAttribute('data-view',mode);
    this.stage.setAttribute('data-map-experience',mode);
    if(reverse)this.stage.setAttribute('data-wide-globe','');
    else this.stage.removeAttribute('data-wide-globe');
    this.news.hidden=!planar&&!reverse;this.newsClose.hidden=!planar&&!reverse;
    this.showDispatches(false);
    this.placeFinder.setVisible(planar);
    this.switchGlobe.setAttribute('aria-pressed',String(!planar));
    this.switchFlat.setAttribute('aria-pressed',String(planar));
    this.flatCanvas.hidden=!planar;
    this.scaleRule.hidden=false;
    if(planar) {if(!touch)this.hit.setAttribute('hidden','');this.flatHit.removeAttribute('hidden');}
    else {this.hit.removeAttribute('hidden');if(!touch)this.flatHit.setAttribute('hidden','');}
    // Coalesce the CSS stage resize with the renderer hand-off rather than
    // presenting one frame at the old stage dimensions and one at the new.
    const rect=targetRect?.width?targetRect:this.svg.getBoundingClientRect?.();
    this.mapRect=rect?.width?rect:null;
    if(rect?.width>0&&rect.height>0){this.width=rect.width;this.height=rect.height;}
    if(touch&&rect) {
      this.contacts=new Map(touch.map(([id,[x,y]])=>[id,[x-rect.left,y-rect.top]]));
      this.pinch=this.touchPair();
    }
    this.sky(!planar);
    if(planar) {
      if(restoreMapZoom!==null)this.scale=2**(Math.max(restoreMapZoom,this.flatStart())-this.flatStart());
      this.fitFlat();
      if(seam&&rect){
        this.takeFlatView(this.flat.setView(placeFlatHandoff(seam.geo,seam.x-rect.left,seam.y-rect.top,
          this.width,this.height,seam.radius,this.flatStart(),FLAT_MAX_ZOOM)));
        this.fadeProjection(seam.from,rect);
        this.window.setAttribute('data-automatic-handoff','true');
        this.announceProjection('近距离自动切换到二维地图');
      } else this.window.removeAttribute('data-automatic-handoff');
      this.flat.setSuspended(false);
      this.streetToggle.setAttribute('aria-pressed',String(this.flat.online));
    }
    if(!planar) {
      this.window.removeAttribute('data-automatic-handoff');
      if(reverse&&rect) {
        this.scale=Math.max(1,MAP_EARTH_RADIUS/(seam.ground*this.geometry(1)[2]));
        const x=(seam.x-rect.left)*this.width/rect.width,y=(seam.y-rect.top)*this.height/rect.height;
        [this.lon,this.lat]=placeOrbitAnchor(seam.geo,x,y,this.geometry(),this.lat);
        this.handoffLocked=false;
        this.fadeProjection(seam.from,rect,'flat');
        this.announceProjection('远距离自动切回三维地球');
      }
    }
    this.labelMap();
    if(seam){
      this.firstFlatFrame=planar;
      this.markerDirty=true;
      this.queuePaint(false,true);
      this.featherClusters();
    }
    else this.drawPoints();
  }
  announceProjection(key) {
    this.handoffStatus.textContent=t(key);
    clearTimeout(this.handoffNotice);
    this.handoffNotice=setTimeout(()=>{this.handoffStatus.hidden=true;},2000);
  }
  showDispatches(open,focus=false) {
    if(this.mode!=='flat'&&!this.wideGlobe) return;
    this.stage.setAttribute('data-news-open',String(open));
    this.news.setAttribute('aria-expanded',String(open));
    if(focus) (open?this.newsClose:this.news).focus({preventScroll:true});
  }
  focusCity(row) {
    if(this.mode!=='flat')return;
    this.stopGlide();this.pan=null;
    this.activePlace=row;
    this.takeFlatView(this.flat.setView({lon:row[1],lat:row[2],zoom:Math.max(10.75,Math.min(13,this.flat.zoom))}));
    this.showDispatches(false);
    this.svg.focus({preventScroll:true});
    this.drawPoints();
  }
  streetStyle(state) {
    const key={offline:'街道图关闭提示',standby:'放大到100公里街道图',preview:'街道图预览',loading:'正在加载街道图',partial:'街道图加载部分',online:'街道图已就绪',unavailable:'街道地图暂不可用'}[state];
    this.streetCredit.hidden=this.mode!=='flat'||!['online','partial','preview'].includes(state);
    this.offlineCredit.hidden=this.mode!=='flat'||!this.streetCredit.hidden;
    this.streetStatus.setAttribute('data-street',state);
    this.streetStatus.textContent=t(key);
  }
  labelMap() {
    const planar=this.mode==='flat';
    this.svg.setAttribute('aria-label',t(planar?'交互式二维地图，方向键平移':'交互式三维地球，方向键旋转'));
    if(planar) { this.flat.setLocale(locale); this.scaleKey=null; }
    this.streetStyle(this.flat?.status ?? 'offline');
    this.placeFinder.localize();
    const hint=document.querySelector('#map-hint');
    if(!hint.classList.contains?.('unavailable')) {
      const key=planar?'二维地图操作提示':this.handoffLocked?'地球滚轮操作提示':'滚轮拉近自动进入二维地图';
      hint.setAttribute('data-t',key);hint.textContent=t(key);
    }
  }
  globeCap(preserve=true) {
    const a=this.pixels.gpu;
    return a?.width ? (a.ultra.allowed || inRegion(a.ultra.regionBox,this.lon,this.lat,.18) ||
      (preserve && this.mode==='globe' && this.scale>DETAIL_MAX_ZOOM) ? ULTRA_MAX : DETAIL_MAX_ZOOM) : 3.2;
  }
  drawScale() {
    const metersPerPixel=this.mode==='flat'?flatMetersPerPixel(this.flat.zoom,this.lat):MAP_EARTH_RADIUS/this.geometry()[2];
    const meters=mapScaleMeters(metersPerPixel);
    if(!meters)return;
    const x=(108-meters/metersPerPixel).toFixed(1);
    if(this.scalePathKey!==x) {this.scalePathKey=x;this.scaleLine.setAttribute('d','M'+x+' 14v5H108v-5');}
    const key=meters+':'+locale;
    if(this.scaleKey===key)return;
    this.scaleKey=key;
    this.scaleRule.setAttribute('data-scale-meters',String(meters));
    if(this.scaleLocale!==locale){
      this.scaleLocale=locale;
      this.scaleFrames=['meter','kilometer'].map(unit=>new Intl.NumberFormat(locale,
        {style:'unit',unit,unitDisplay:'short',maximumFractionDigits:1}));
    }
    this.scaleValue.textContent=meters>=1000?this.scaleFrames[1].format(meters/1000):this.scaleFrames[0].format(meters);
  }
  geometry(zoom = this.scale) {
    const small = this.width < 525;
    return [this.width * .50, this.height * (small ? .477 : .462), Math.min(this.width * (small ? .406 : .407), this.height * .395) * zoom];
  }
  setSpin(on) {
    on = Boolean(on && this.mode === 'globe' && this.speed > 0 && !this.reduced.matches);
    const was=this.auto;this.auto=on;
    if (!on) this.intro = false;
    if(this.spinIconOn!==on) {
      this.spinIconOn=on;
      this.spin.setAttribute('aria-pressed',String(on));
      const icon = svgNode('svg', {viewBox:'0 0 24 24', 'aria-hidden':'true'});
    icon.append(svgNode('path', {d: on ? 'M8 6v12m8-12v12' : 'M7 5v14l12-7Z'}));
      this.spin.replaceChildren(icon);
    }
    this.labelSpin();
    if (on) this.pan = null;
    this.schedule();
    if(was&&!on&&!this.pan&&!this.pointer&&!this.wheeling)this.queuePaint();
  }
  labelSpin() {
    this.spin.setAttribute('title', t(this.reduced.matches ? '根据系统已减少动态效果' : this.auto ? '暂停旋转' : '恢复旋转'));
    if (this.reduced.matches) this.spin.setAttribute('aria-disabled','true');
    else this.spin.removeAttribute('aria-disabled');
  }
  setRotationSpeed(speed, play = true) {
    this.speed = speed;
    // A speed change doesn't cancel a pan already in progress.
    if (play && !this.pan) this.setSpin(speed > 0);
    else if (!speed) this.setSpin(false);
  }
  schedule() {
    if (!this.raf && (this.auto || this.pan) && typeof requestAnimationFrame !== 'undefined') {
      this.raf = requestAnimationFrame(t => this.frame(t));
    }
  }
  frame(t) {
    this.raf = 0;
    const gpuReady = Boolean(this.pixels?.gpu?.width);
    // The GPU path chooses the animation rate from measured CPU submission,
    // while keeping the software guard for large pixel buffers.
    const gap=gpuReady?(this.slowFrames>2?11.5:0):(this.pan?23:39);
    if(t-(this.last??0)<gap){this.schedule();return;}
    const started=performance.now();
    const dt = Math.min(t - (this.last ?? t), 75);
    this.last = t;
    if (this.pan) {
      this.pan.start ??= t;
      const f = bound((t - this.pan.start) / 530, 0, 1);
      const k = 1 - (1-f)**3;
      this.lon = wrapLongitude(this.pan.lon + this.pan.dlon * k);
      this.lat = this.pan.lat + this.pan.dlat * k;
      if (f === 1) this.pan = null;
      this.paint();
    } else if (this.auto && !this.pointer && !document.hidden && !this.layer.contains(document.activeElement)
               && !this.hover) {
      // A slow east-west sweep keeps the opening dispatch in view. Manual play
      // switches to a full rotation, and explicit selections pause it.
      if (this.intro) {
        this.phase += dt * .000035 * this.speed;
        this.lon = wrapLongitude(START[0] + 32 * Math.sin(this.phase));
      } else this.lon = wrapLongitude(this.lon + .0014 * dt * this.speed);
      this.paint();
    }
    if(gpuReady)this.slowFrames=(performance.now()-started>7)?Math.min(6,(this.slowFrames??0)+1):Math.max(0,(this.slowFrames??0)-1);
    this.schedule();
  }
  local(e) {
    this.primeSize();
    const box=this.mapRect??(this.mapRect=this.svg.getBoundingClientRect());
    return [(e.clientX-box.left) * this.width / box.width, (e.clientY-box.top) * this.height / box.height];
  }
  allowPointer(x, y) {
    return this.mode==='flat' || Boolean(screenToOrbit(x, y, this.geometry(), this.lon, this.lat));
  }
  wheel(e) {
    // Preserve native page zoom and horizontal gestures. The map must be under
    // the pointer; neither a click nor DOM focus is required.
    if (e.ctrlKey || e.metaKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const [x, y] = this.local(e);
    if (!this.allowPointer(x,y)) return;
    if(!this.nativeWheel)e.preventDefault();
    const factor=zoomWheelFactor(e.deltaY,e.deltaMode,this.height);
    this.zoom(this.scale * (this.mode==='flat'?factor**1.55:factor), [x,y], true);
  }
  touchPair() {
    const [[ax,ay],[bx,by]]=[...this.contacts.values()];
    return [(ax+bx)/2,(ay+by)/2,Math.max(18,Math.hypot(ax-bx,ay-by))];
  }
  start(e) {
    const [x,y]=this.local(e);
    if (e.button !== 0 || (e.target.closest?.('.marker') && e.pointerType !== 'touch') ||
        (!this.pointer && !this.allowPointer(x,y)) || this.contacts.size >= 2) return;
    if (!this.contacts.size) {this.ignoreClick=false;this.stopGlide();}
    this.setSpin(false); this.pan = null;
    this.contacts.set(e.pointerId,[x,y]);
    if(this.contacts.size === 1) {
      this.pointer = {x,y,id:e.pointerId,downX:x,downY:y,t:performance.now(),vx:0,vy:0,canTap:!e.target.closest?.('.marker')};
    } else {
      this.ignoreClick=true;this.lastTap=null;
      this.pinch = this.touchPair();
    }
    // Release only the active pointer; each finger can be lifted independently.
    // The first finger on a marker keeps native tap behavior until it drags.
    if (!e.target.closest?.('.marker')) this.svg.setPointerCapture(e.pointerId);
    this.svg.classList.add('dragging');
  }
  move(e) {
    if (!this.contacts.has(e.pointerId)) return;
    const [x,y]=this.local(e);
    this.contacts.set(e.pointerId,[x,y]);
    if (this.pinch && this.contacts.size === 2) {
      const [px, py, distance] = this.touchPair(), [qx, qy, before] = this.pinch;
      if(this.mode==='flat') {
        this.takeFlatView(this.flat.panBy(px-qx,py-qy));
        this.zoom(this.scale * distance / before,[px,py],false,undefined,true);
      } else {
        const geo=screenToOrbit(qx,qy,this.geometry(),this.lon,this.lat);
        this.zoom(this.scale * distance / before, [px,py], false, geo, true);
      }
      if(this.contacts.size===2)this.pinch=this.touchPair();
      return;
    }
    if (this.pointer?.id !== e.pointerId) return;
    const dx=x-this.pointer.x,dy=y-this.pointer.y;
    if(this.mode==='flat') {
      const now=performance.now(),dt=Math.max(6,now-this.pointer.t);
      this.pointer.vx=.44*this.pointer.vx+.56*bound(dx/dt,-2.5,2.5);
      this.pointer.vy=.44*this.pointer.vy+.56*bound(dy/dt,-2.5,2.5);
      this.pointer.t=now;
      this.takeFlatView(this.flat.panBy(dx,dy));
    } else {
      const [, , r] = this.geometry(), step = 54 / r;
      this.lon = wrapLongitude(this.lon - dx * step);
      this.lat = bound(this.lat + dy * step, -90, 90);
    }
    if (Math.hypot(x-this.pointer.downX,y-this.pointer.downY)>6) {this.ignoreClick=true;this.lastTap=null;}
    this.pointer.x=x;this.pointer.y=y;
    this.queuePaint(false,true);
  }
  stop(e) {
    if (!this.contacts.delete(e.pointerId)) return;
    this.pinch=null;
    if (this.contacts.size) {
      const [[id,[x,y]]] = this.contacts;
      this.pointer={id,x,y,downX:x,downY:y,t:performance.now(),vx:0,vy:0,canTap:false};
      return;
    }
    const previous=this.pointer;
    const now=performance.now();
    this.pointer=null;
    this.svg.classList.remove('dragging');
    if(this.mode==='flat')this.hit.setAttribute('hidden','');else this.flatHit.setAttribute('hidden','');
    if(this.mode==='flat'&&previous&&e.type==='pointerup') {
      if(e.pointerType==='touch'&&previous.canTap&&!this.ignoreClick&&now-previous.t<350) {
        const {x,y}=previous;
        if(this.lastTap&&now-this.lastTap.t<330&&Math.hypot(x-this.lastTap.x,y-this.lastTap.y)<28) {
          this.lastTap=null;this.lastTouchZoom=now;this.zoom(this.scale*2,[x,y]);
        } else this.lastTap={x,y,t:now};
      } else if(this.ignoreClick&&!this.reduced.matches&&now-previous.t<70) {
        this.beginGlide(previous.vx??0,previous.vy??0);
      }
    }
    this.queuePaint(this.markerDirty);
    const stamp=this.clickStamp=Date.now();
    setTimeout(() => { if(stamp===this.clickStamp) this.ignoreClick=false; },350);
  }
  stopGlide(){
    if(this.glideRAF)cancelAnimationFrame(this.glideRAF);
    this.glideRAF=0;
  }
  beginGlide(vx,vy){
    if(typeof requestAnimationFrame==='undefined'||Math.hypot(vx,vy)<.12)return;
    let last=performance.now();const end=last+410;
    const tick=now=>{
      if(now>=end||this.pointer||this.mode!=='flat'||this.reduced.matches){this.glideRAF=0;return;}
      const dt=Math.min(36,now-last);last=now;
      const decay=Math.exp(-dt/103);vx*=decay;vy*=decay;
      this.takeFlatView(this.flat.panBy(vx*dt,vy*dt));this.paint();
      this.glideRAF=Math.hypot(vx,vy)>.025?requestAnimationFrame(tick):0;
    };
    this.glideRAF=requestAnimationFrame(tick);
  }
  queuePaint(recluster=false, interactive=false) {
    this.recluster||=recluster;
    if(typeof requestAnimationFrame==='undefined'){
      if(this.recluster){this.recluster=false;this.drawPoints();} else this.paint();
      return;
    }
    if(!this.queuedPaint)this.queuedPaint=requestAnimationFrame(()=>this.flushPaint(false));
    // A Chromium compositor can let a canceled native wheel scroll wait
    // several refreshes before its next animation callback. An actual input
    // gets one short deadline; idle paints remain fully frame-aligned.
    if(interactive&&!this.paintDeadline)
      this.paintDeadline=setTimeout(()=>this.flushPaint(true),10);
  }
  flushPaint(deadline) {
    if(!this.queuedPaint)return;
    if(deadline)cancelAnimationFrame(this.queuedPaint);
    this.queuedPaint=0;
    if(this.paintDeadline)clearTimeout(this.paintDeadline);
    this.paintDeadline=0;
    if(this.recluster){this.recluster=false;this.drawPoints();} else this.paint();
  }
  zoom(scale, anchor, wheel=false, observed, gesture=false) {
    this.primeSize();this.stopGlide();
    if(this.handoffAnimations&&!this.handoffHurry){
      this.handoffHurry=true;
      for(const animation of this.handoffAnimations)animation.updatePlaybackRate?.(3);
    }
    const baseRadius=this.geometry(1)[2],cap=this.mode==='globe'?this.globeCap():0;
    const edge=this.returnGate?.edge;
    // Retain visual magnification when this handoff on a small display occurs
    // above its ordinary rendering limit. No extra imagery is fetched.
    const gateScale=edge?MAP_EARTH_RADIUS/(edge*baseRadius):0;
    const maximum=this.mode==='flat'?2**(FLAT_MAX_ZOOM-this.flatStart()):Math.max(cap,gateScale*1.00001);
    const before=this.scale,next=bound(scale,1,maximum);
    if(wheel) this.wheeling=true;
    this.pan=null;
    if(this.auto) this.setSpin(false);
    if(this.mode==='flat') {
      const focus=anchor??[this.width/2,this.height/2], start=this.flat.unproject(...focus);
      const oldGround=flatMetersPerPixel(this.flat.zoom,this.lat), relay=this.projectionRelay;
      this.takeFlatView(this.flat.zoomAt(this.flatStart()+Math.log2(next),...focus));
      const ground=flatMetersPerPixel(this.flat.zoom,this.lat);
      if(relay) {
        if(this.flat.online&&(projectionIn(oldGround,STREET_SCALE_EDGE_MPP)||projectionIn(ground,STREET_SCALE_EDGE_MPP)))relay.streetReached=true;
        const boundary=this.flat.online&&relay.streetReached?STREET_SCALE_EDGE_MPP:relay.edge;
        if((wheel||gesture)&&next<before&&projectionOut(ground,boundary)&&this.pixels.decoded) {
          const from=this.mapRect??this.svg.getBoundingClientRect();
          this.switchView('globe',{geo:[start.lon,start.lat],from,ground,edge:boundary,
            x:from.left+focus[0]*from.width/this.width,y:from.top+focus[1]*from.height/this.height});
          if(wheel)this.endWheel();
          return;
        }
      }
    } else {
      const oldGeometry=this.geometry();
      const focus=anchor??oldGeometry.slice(0,2);
      const geo=observed??screenToOrbit(...focus,oldGeometry,this.lon,this.lat);
      const threshold=edge?gateScale:globeHandoffScale(baseRadius,Math.min(cap,DETAIL_MAX_ZOOM));
      const candidateBase=edge?Math.min(scale,gateScale*2):next;
      const ground=MAP_EARTH_RADIUS/(baseRadius*Math.max(1,candidateBase));
      if(next<before&&next<threshold*.78)this.handoffLocked=false;
      // Raw user zoom builds a single camera hand-off. Housekeeping, features
      // and explicit 110× commands never trigger a projection change.
      if((wheel||gesture)&&(edge?scale>before:next>before)&&!this.handoffLocked&&(edge?projectionIn(ground,edge):next>=threshold)&&geo&&
         Math.abs(geo[1])<FLAT_MAX_LAT-.35&&this.pixels.decoded) {
        const from=this.mapRect??this.svg.getBoundingClientRect();
        this.switchView('flat',{
          geo,from,radius:baseRadius*candidateBase,edge:edge??MAP_EARTH_RADIUS/(baseRadius*threshold),
          x:from.left+focus[0]*from.width/this.width,
          y:from.top+focus[1]*from.height/this.height,
        });
        if(wheel)this.endWheel();
        return;
      }
      this.scale=next;
      if(anchor&&geo&&(before!==next||observed)) [this.lon,this.lat]=placeOrbitAnchor(geo,...anchor,this.geometry(),this.lat);
    }
    const clusterBand=this.markerBand();
    const changed=clusterBand!==this.clusterBand;
    if(wheel)this.endWheel();
    if((wheel||this.pinch)&&changed){
      this.markerDirty=true;
      this.featherClusters();
      this.queuePaint(false,true);
    } else this.queuePaint(changed,wheel||gesture);

  }
  featherClusters(){
    // Render the incoming camera first. Keep projecting the current markers
    // and rebuild their bins only after a short stretch of continuous input.
    if(this.clusterTimer)return;
    this.clusterTimer=setTimeout(()=>{
      this.clusterTimer=0;
      if(!this.markerDirty)return;
      const current=this.markerBand(),old=this.clusterBand||1;
      if((this.wheeling||this.pinch)&&Math.max(current/old,old/current)<2){
        this.featherClusters();return;
      }
      this.queuePaint(true);
    },125);
  }
  endWheel() {
    clearTimeout(this.wheelEnd);
    this.wheelEnd=setTimeout(()=>{
      this.wheeling=false;
      this.queuePaint(this.markerDirty);
    },120);
  }
  reset() {
    this.handoffLocked=false;this.returnGate=null;this.projectionRelay=null;
    this.stopGlide();this.activePlace=null;this.placeFinder.clearPosition();
    this.pan = null;
    this.scale = 1; [this.lon, this.lat] = START;
    if(this.mode==='flat') this.takeFlatView(this.flat.setView({lon:this.lon,lat:this.lat,zoom:this.flatStart()}));
    this.phase = 0; this.intro = true;
    this.setSpin(!this.reduced.matches);
    this.drawPoints();
  }
  reveal(event) {
    if (!event || !markerPoint(event)) return;
    this.focusGeo(event.location.lon, event.location.lat);
  }
  focusGeo(lon, lat) {
    this.stopGlide();this.setSpin(false);
    if(this.mode==='flat') {
      this.pan=null;this.activePlace=null;this.placeFinder.clearPosition();
      this.takeFlatView(this.flat.setView({lon,lat,zoom:this.flatZoom()}));
      this.paint();return;
    }
    if (this.reduced.matches || typeof requestAnimationFrame === 'undefined') {
      this.pan = null; this.lon = lon; this.lat = lat; this.paint();
      return;
    }
    this.pan = { lon: this.lon, lat: this.lat, dlon: wrapLongitude(lon - this.lon), dlat: lat - this.lat };
    this.schedule();
  }
  setEvents(events, activeId) { this.events = events; this.id = activeId; this.drawPoints(); }
  paint() {
    const [cx, cy, r] = this.geometry();
    const planar=this.mode==='flat';
    this.drawScale();
    if(planar) {
      const first=this.firstFlatFrame;this.firstFlatFrame=false;
      this.flat.draw(first);
      if(this.lastMapZoom!==this.flat.zoom){
        this.lastMapZoom=this.flat.zoom;this.camera.setAttribute('data-map-zoom',String(this.flat.zoom));
      }
    } else {
      const hitGeometry=cx+':'+cy+':'+r;
      if(this.hitGeometry!==hitGeometry) {
        this.hitGeometry=hitGeometry;
        for(const [key,value] of Object.entries({cx,cy,r})) this.hit.setAttribute(key,value);
      }
      if(this.lastMapZoom!==undefined){this.lastMapZoom=undefined;this.camera.removeAttribute('data-map-zoom');}
      this.pixels.draw(this.width, this.height, cx, cy, r, this.lon, this.lat, Boolean(this.auto || this.pan || this.pointer || this.wheeling), this.scale, Boolean(this.pan||this.pointer||this.wheeling));
    }
    if(this.lastScale!==this.scale){this.lastScale=this.scale;this.camera.setAttribute('data-zoom',String(this.scale));}
    const center=this.lon.toFixed(7)+','+this.lat.toFixed(7);
    if(this.lastCenter!==center){this.lastCenter=center;this.camera.setAttribute('data-center',center);}
    const zoomText=planar?'z'+this.flat.zoom.toFixed(1):Number(this.scale.toFixed(1))+'×';
    if(this.level.textContent!==zoomText)this.level.textContent=zoomText;
    const ultra=this.pixels.gpu?.canvas?.getAttribute('data-ultra-state');
    const title={regional:'无锡离线高清','region-pack':'本地区域包',online:'在线卫星影像','online-partial':'在线影像部分覆盖',loading:'加载高清影像',budget:'本次在线配额已用完','offline-fallback':'此处使用基础底图'}[ultra];
    const hd=this.pixels.gpu?.canvas;
    let sourceLabel=title?t(title):'';
    if(ultra==='online-partial')sourceLabel+=' · '+hd.getAttribute('data-ultra-visible')+'/'+hd.getAttribute('data-ultra-wanted');
    if(this.imagery.textContent!==sourceLabel)this.imagery.textContent=sourceLabel;
    this.imageryCredit.hidden=this.pixels.gpu?.canvas?.getAttribute('data-eox-credited')!=='true';
    const packet=this.pixels.gpu?.ultra.custom;
    this.packCredit.hidden=this.pixels.gpu?.canvas?.getAttribute('data-pack-credited')!=='true';
    if(packet&&!this.packCredit.hidden){
      const credit=packet.attribution+' · '+packet.imageryDate+' · '+packet.license;
      if(this.packCredit.textContent!==credit)this.packCredit.textContent=credit;
    }

    const coords = Math.round(Math.abs(this.lat)) + '°' + (this.lat < 0 ? 'S' : 'N') + ' · ' +
      Math.round(Math.abs(this.lon)) + '°' + (this.lon < 0 ? 'W' : 'E');
    if (this.readout.textContent !== coords) this.readout.textContent = coords;
    for (const row of this.nodes) {
      let X,Y,z=1;
      if(planar) { ({x:X,y:Y}=this.flat.project(bound(row.lat,-FLAT_MAX_LAT,FLAT_MAX_LAT),row.lon)); }
      else {
        const [x,y,depth]=orbitProject(row.lon,row.lat,this.lon,this.lat);
        X=cx+x*r;Y=cy-y*r;z=depth;
      }
      const visible = z > .075 && X >= 12 && X <= this.width - 12 && Y >= 10 && Y <= this.height - 10;
      if(row.shown!==visible){
        row.shown=visible;
        row.node.setAttribute('visibility',visible?'visible':'hidden');
        row.node.setAttribute('tabindex',visible?'0':'-1');
      }
      if (visible) {
        const pos=X.toFixed(2)+' '+Y.toFixed(2);
        if(row.pos!==pos){row.pos=pos;row.node.setAttribute('transform','translate('+pos+')');}
        if (row.tip) {
          const w = row.tipWidth, left = X > this.width * .57;
          const end = left ? -26 : 26, tx = left ? -26-w : 26;
          const ty = Y < 68 ? 32 : -32;
          const allow = X + tx >= 4 && X + tx + w < this.width - 4 && Y+ty < this.height*.84;
          if(row.tipOpen!==allow){row.tipOpen=allow;row.tip.setAttribute('visibility',allow?'visible':'hidden');}
          const layout=tx+':'+ty;
          if(row.tipLayout!==layout){
            row.tipLayout=layout;
            row.line.setAttribute('d','M'+(left?-9:9)+' '+(ty>0?8:-8)+' L'+end+' '+ty);
            row.box.setAttribute('x',tx);row.box.setAttribute('y',ty-15);
            row.label.setAttribute('x',tx+w/2);row.label.setAttribute('y',ty+5);
          }
        }
      } else if(row.tip&&row.tipOpen!==false){row.tipOpen=false;row.tip.setAttribute('visibility','hidden');}
    }
    const city=planar&&this.activePlace ? this.flat.project(this.activePlace[2],this.activePlace[1]) : null;
    const show=Boolean(city&&city.x>=0&&city.x<=this.width&&city.y>=0&&city.y<=this.height);
    if(this.pinVisible!==show){this.pinVisible=show;this.placePin.setAttribute('visibility',show?'visible':'hidden');}
    if(show)this.placePin.setAttribute('transform','translate('+city.x+' '+city.y+')');
  }
  markerBand() {
    return this.mode==='flat' ? 2**(Math.floor(Math.log2(this.scale)*3)/3) : Math.min(10, Math.floor(this.scale*3)/3);
  }
  drawPoints() {
    this.markerDirty=false;
    const focus = this.layer.contains(document.activeElement) ? document.activeElement?.getAttribute('data-focus-id') : null;
    this.clusterBand=this.markerBand();
    const groups = cluster(this.events, this.clusterBand * 1.04, this.mode==='flat' ? Infinity : 10);
    const fragment = document.createDocumentFragment();
    const nodes = [];
    for (const group of groups) {
      const multi = group.items.length > 1;
      const single = group.items[0];
      const active = group.items.some(item => item.id === this.id);
      const focusId = multi ? 'group-' + single.id : single.id;
      const lon = group.x * .36 - 180, lat = 90 - group.y * .36;
      const marker = svgNode('g', {
        class: 'marker ' + (multi ? 'multi' : single.category) + (active ? ' is-selected' : ''),
        tabindex: -1, role: 'button', 'data-focus-id': focusId,
        'aria-label': multi ? t('展开') + ' · ' + t('邻近事件') + ' · ' + group.items.length : single.title,
      });
      marker.append(svgNode('title', {}, multi ? group.items.map(e => e.title).slice(0, 4).join(' / ') : single.title));
      marker.append(svgNode('circle', { r: 16, fill: 'transparent' }));
      marker.append(svgNode('circle', { r: active ? 12 : 8, class: 'marker-halo' }));
      if (multi) {
        marker.append(svgNode('circle', { r: 11, class: 'cluster-ring' }));
        marker.append(svgNode('text', { x: 0, y: 0, class: 'cluster-text' }, String(group.items.length)));
      } else {
        marker.append(svgNode('circle', { r: active ? 5.6 : 4.5, class: 'marker-dot' }));
      }
      if (active) marker.append(svgNode('circle', { r: multi ? 15 : 12, class: 'marker-ring' }));
      const activate = () => {
        this.setSpin(false);
        if (multi) { this.zoom(this.scale * 1.38); this.focusGeo(lon, lat); this.onGroup(group.items); }
        else this.onPoint(single.id);
      };
      marker.addEventListener('pointerenter', () => { this.hover = true; });
      marker.addEventListener('pointerleave', () => { this.hover = false; });
      marker.addEventListener('click', activate);
      marker.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
      });
      const row = { node:marker, lon, lat, active };
      if (active) {
        const curr = group.items.find(i => i.id === this.id) || single;
        const raw = String(curr.location.label || '').split(' · ').at(-1);
        const place = raw.replace(/^.+? of /i, '').trim();
        const glyphs = typeof Intl.Segmenter === 'function'
          ? [...new Intl.Segmenter().segment(place)].map(g => g.segment) : [...place];
        if(!this.callout){
          this.callout=document.createElement('canvas').getContext?.('2d')??null;
          if(this.callout)this.callout.font='600 14px "Microsoft YaHei",sans-serif';
        }
        // Measure shaped text, not bytes or code points: Arabic and Indic labels
        // often contain many characters but need very little horizontal space.
        const measure = text => this.callout?.measureText?.(text).width ??
          Array.from(text).reduce((w,c) => w + (c.codePointAt(0) < 128 ? 9 : 14.8), 0);
        let name = place;
        if (measure(place) > 136) {
          let end = Math.min(32, glyphs.length);
          do { name = glyphs.slice(0, --end).join('').trim() + '…'; } while (end > 1 && measure(name) > 136);
        }
        if (name) {
          row.tipWidth = Math.max(63, Math.ceil(measure(name)) + 26);
          row.tip = svgNode('g', {class:'map-callout','aria-hidden':'true'});
          row.line = svgNode('path', {});
          row.box = svgNode('rect', {width:row.tipWidth,height:30,rx:9});
          row.label = svgNode('text', {'text-anchor':'middle'}, name);
          row.tip.append(row.line,row.box,row.label);
          marker.append(row.tip);
        }
      }
      nodes.push(row);
    }
    nodes.sort((a, b) => Number(a.active) - Number(b.active));
    for (const row of nodes) fragment.append(row.node);
    this.layer.replaceChildren(fragment); this.nodes = nodes;
    this.hover = false; this.paint();
    if (focus) {
      const replacement = Array.from(this.layer.children).find(node => node.getAttribute('data-focus-id') === focus && node.getAttribute('visibility') === 'visible');
      if (replacement) replacement.focus({ preventScroll: true });
    }
  }
}
