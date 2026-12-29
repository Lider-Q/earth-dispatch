import assert from 'node:assert/strict';
import test from 'node:test';
import { cluster, csvText, geoJsonText, dateBasis, filterEvents, markerPoint, project, safeLink, sanitizeSnapshot, sourceHealth } from '../site/core.mjs';

const origin = '2026-12-21T12:00:00Z';
const ref = Date.parse(origin);
const row = { id: 'a', title: '近海观测', summary: '', category: 'quake',
              occurred_at: '2026-12-21T11:00:00Z', published_at: origin,
              location: { precision: 'point', lon: 0, lat: 0, label: '城市 A' },
              reports: [{ source: 'Test', url: 'https://example.com' }] };
test('projections and out-of-bounds rejection', () => {
  assert.deepEqual(project(0, 0), [500, 250]); assert.equal(project(181, 0), null);
  assert.equal(project('0', 0), null);
  assert.equal(markerPoint({ location: { ...row.location, precision: 'country' } }), null);
});
test('time precedence uses occurrence, unknown not conflated with entered data', () => {
  assert.equal(dateBasis(row).label, '发生');
  assert.equal(dateBasis({ ...row, occurred_at: null }).label, '发布');
  assert.equal(dateBasis({}).ms, null);
});
test('filter composes date window, theme and normalized search', () => {
  assert.equal(filterEvents([row], { reference: ref, hours: 24, category: 'quake', search: '城市 a' }).length, 1);
  assert.equal(filterEvents([row], { reference: ref, hours: 24, category: 'science' }).length, 0);
  assert.equal(filterEvents([{ ...row, occurred_at: '2026-12-20T11:59Z' }], { reference: ref, hours: 24 }).length, 0);
});
test('grouping enlarges vicinity at world zoom and only plots coordinates', () => {
  const peer = { ...row, id: 'b', location: { ...row.location, lat: -4 } };
  assert.equal(cluster([row, peer], 1)[0].items.length, 2);
  assert.equal(cluster([row, peer], 8).length, 2);
  assert.equal(cluster([{ ...row, location: { precision: 'country' } }]).length, 0);
});
test('data cannot pass active URLs or malformed coordinates through', () => {
  assert.equal(safeLink('javascript:alert(1)'), null);
  assert.equal(safeLink('https://user@ex.com'), null);
  const parsed = sanitizeSnapshot({ schema_version: 1, generated_at: origin, events: [row, row, { ...row, id: 'c', location: { ...row.location, lat: 100 } }], sources: [] });
  assert.equal(parsed.events.length, 2);
  assert.equal(parsed.events[1].location.precision, 'unknown');
});
test('refresh and failure are evaluated from latest successful check', () => {
  assert.equal(sourceHealth({ last_success_at: origin, stale_after_minutes: 20 }, ref + 21*60000).label, '数据已过期');
  assert.equal(sourceHealth({ status: 'error', last_success_at: origin }, ref).bad, true);
  assert.equal(sourceHealth({ last_success_at: origin }, ref + 1000).bad, false);
});
test('CSV avoids execution of formula-shaped headlines', () => {
  const csv = csvText([{ ...row, title: '=test' }]);
  assert.ok(csv.includes('"\'=test"'));
  assert.ok(csv.startsWith('\uFEFF'));
});

import { orbitProject, orbitUnproject, wrapLongitude } from '../site/orbit.mjs';
test('globe surface and markers use inverse transforms even close to the date line and poles', () => {
  const close = (x, y) => assert.ok(Math.abs(x-y) < 1e-8, String(x) + ' vs ' + String(y));
  for (const [lon, lat, cameraLon, cameraLat] of [
    [143.62, 36.5, 104, 26], [179, -42, -179, -45], [-155, 85, 160, 70], [12, -88, 110, -76],
  ]) {
    const [x, y, z] = orbitProject(lon, lat, cameraLon, cameraLat);
    close(x*x+y*y+z*z, 1);
    assert.ok(z > 0);
    const [a, b] = orbitUnproject(x, y, z, cameraLon, cameraLat);
    close(wrapLongitude(a-lon), 0); close(b, lat);
  }
});
test('front hemisphere, horizon and antipode produce distinct depths', () => {
  assert.ok(orbitProject(104, 26, 104, 26)[2] > .999999);
  assert.ok(Math.abs(orbitProject(90, 0, 0, 0)[2]) < 1e-8);
  assert.ok(orbitProject(-76, -26, 104, 26)[2] < -.999999);
  assert.equal(wrapLongitude(-358), 2);
});

test('EONET observation uses a separate date basis and does not map an area', () => {
  const observation = { ...row, id: 'eonet:EONET_5', category: 'nature', occurred_at: null,
    published_at: null, observed_at: '2026-12-19T00:00:00Z',
    location: { precision: 'area', label: '范围 · 不标点', lon: 100, lat: 30 } };
  assert.equal(dateBasis(observation).label, '来源观测');
  assert.equal(dateBasis(observation).dateOnly, true);
  assert.equal(markerPoint(observation), null);
  const parsed = sanitizeSnapshot({ schema_version: 1, generated_at: origin, events: [observation], sources: [] });
  assert.equal(parsed.events[0].location.precision, 'area');
  assert.match(csvText(parsed.events), /"2026-12-19"/);
  assert.doesNotMatch(csvText(parsed.events), /2026-12-19T00:00:00Z/);
});

import { demoText } from '../site/demo-text.mjs';
import { languages, messages, useLanguage, translateSnapshot, observationDate } from '../site/i18n.mjs';
import { readFile } from 'node:fs/promises';
test('all copy and every synthetic story are present in 11 locales, with UTC observation dates', async () => {
  const input = JSON.parse(await readFile(new URL('../site/data/demo.json',import.meta.url)));
  const original = structuredClone(input);
  assert.equal(languages.length,11);
  for (const [key, text] of Object.entries(messages)) {
    assert.equal(text.length,languages.length,key);
    assert.ok(text.every(x=>x.trim()),key);
  }
  for (const lng of languages) {
    useLanguage(lng);
    for (const e of translateSnapshot(input).events) {
      const copy = demoText[e.id][lng];
      assert.ok(copy.every(x=>x.trim()));
      assert.deepEqual([e.title,e.location.label,e.summary],copy);
    }
    assert.equal(observationDate('2026-12-19T00:01:00Z'),observationDate('2026-12-19T23:59:59Z'));
  }
  assert.deepEqual(input, original);
  useLanguage('bad');
  assert.match(csvText(translateSnapshot(input).events), /"Event","Category"/);
});

import { appearanceKey, readAppearance, contrastRatio, palettes, themeColors } from '../site/appearance.mjs';
import { AtlasMap } from '../site/map.mjs';

test('appearance settings handle malformed storage and guard contrast across palettes and extreme colors', () => {
  const storage = value => ({getItem: key => {assert.equal(key,appearanceKey);return value;}});
  assert.deepEqual(readAppearance(storage('{broken')), {speed:1,theme:'midnight',accent:'#a0d4ff',backdrop:'#10213a'});
  assert.equal(readAppearance(storage('{"theme":"__proto__","speed":"2"}')).speed,1);
  assert.equal(readAppearance(storage('{"theme":"custom","accent":"url(x)","backdrop":"#ffffff"}')).theme,'midnight');
  assert.deepEqual(readAppearance(storage('{"theme":"custom","accent":"#123456","backdrop":"#ffffff","speed":0}')),
    {speed:0,theme:'custom',accent:'#123456',backdrop:'#ffffff'});
  const primaries = ['#000000','#ffffff','#ff0000','#00ff00','#0000ff','#ffff00','#00ffff','#ff00ff'];
  const all = [...Object.values(palettes).map(([,a,b]) => [a,b]),...primaries.flatMap(a => primaries.map(b => [a,b]))];
  for (const [a,b] of all) {
    const c = themeColors(a,b);
    for (const surface of [c.base,c.backdrop,c.card,c.select]) {
      assert.ok(contrastRatio(c.accent,surface) >= 4.5);
      assert.ok(contrastRatio('#a5b7d1',surface) >= 4.5);
    }
  }
});

test('automatic orbit scales with speed without changing pan interpolation; reduced motion wins', () => {
  const oldDoc = globalThis.document;
  globalThis.document = {hidden:false};
  try {
    const make = speed => {
      const map = Object.assign(Object.create(AtlasMap.prototype), {
        speed, auto:Boolean(speed), intro:false, lon:30, lat:0,last:200,
        layer:{contains:()=>false}, reduced:{matches:false}, paint(){}, schedule(){},
        spin:{setAttribute(){},removeAttribute(){},replaceChildren(){}},
      });
      map.frame(250);
      return map;
    };
    const one = make(1), four = make(4), zero = make(0);
    assert.ok(Math.abs((four.lon-30)/(one.lon-30)-4) < 1e-8);
    assert.equal(zero.lon,30);
    for (const map of [one, four, zero]) {
      map.pan = {start:250,lon:30,lat:2,dlon:40,dlat:10};
      map.frame(515);
      assert.equal(map.lon,65);
      assert.equal(map.lat,10.75);
    }
    globalThis.document.createElementNS = () => ({setAttribute(){},append(){}});
    one.reduced.matches = true;
    one.setSpin(true);
    assert.equal(one.auto,false);
  } finally { globalThis.document = oldDoc; }
});

import { rasterRatio } from '../site/globe-gl.mjs';
test('globe raster honors native DPR with GPU and balances CPU motion versus still sharpness', () => {
  assert.equal(rasterRatio(1037,827,1.5,true,true),1.5);
  assert.equal(rasterRatio(1037,827,1.5,false,false),1.5);
  assert.ok(rasterRatio(1037,827,1.5,false,true)<1);
  const ratio=rasterRatio(3900,2100,3,true,false);
  assert.ok(3900*2100*ratio*ratio<=4800000.001);
});

import { globeTile, visibleGlobeTiles, DETAIL_SLOTS } from '../site/globe-detail.mjs';
test('detail grid covers adjacent North/South and East/West tiles, including the wrapped antimeridian', () => {
  assert.equal(globeTile(179.99,0.001),99);
  assert.equal(globeTile(-179.99,0.001),80);
  assert.equal(globeTile(180,0.001),80);
  assert.equal(globeTile(-179.99,-0.001),100);
  const seen=visibleGlobeTiles(1100,850,550,395,4200,179.999,0);
  for (const id of [80,99,100,119]) assert.ok(seen.includes(id),String(seen));
  const eastWest=visibleGlobeTiles(1100,850,550,395,3600,108,36);
  for (const id of [55,56,75,76]) assert.ok(eastWest.includes(id),String(eastWest));
  assert.ok(visibleGlobeTiles(1100,850,550,395,4200,0,90).length<=DETAIL_SLOTS);
});
import { ULTRA_COLS,ULTRA_ROWS,ULTRA_SLOTS,WUXI_CENTER,nearWuxi,ultraTile,ultraTileURL,ultraVisible } from '../site/globe-ultra.mjs';
test('Sentinel-2 matrix 9 is geographic, handles date line and poles, and never uses other vintage endpoints', () => {
  assert.equal(ultraTile(-180,90),0);
  assert.equal(ultraTile(180,90),0);
  assert.equal(ultraTile(179.99,-90),ULTRA_COLS*ULTRA_ROWS-1);
  const wuxi=ultraTile(...WUXI_CENTER);
  assert.ok(nearWuxi(...WUXI_CENTER));
  assert.equal(ultraTileURL(wuxi),'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless/default/WGS84/9/166/854.jpg');
  assert.throws(()=>ultraTileURL(ULTRA_COLS*ULTRA_ROWS),RangeError);
  assert.throws(()=>ultraTileURL(-1),RangeError);
  const wrapping=ultraVisible(1040,850,520,410,36000,179.99,0);
  assert.ok(wrapping.some(x=>x%ULTRA_COLS<4)&&wrapping.some(x=>x%ULTRA_COLS>ULTRA_COLS-4));
  assert.ok(wrapping.length<=ULTRA_SLOTS);
  assert.ok(ultraVisible(800,662,400,331,42000,...WUXI_CENTER).length<12);
});

import { jpegDimensions, makeEarthPack, parseRegionBounds, readEarthPack, regionCenter } from '../site/region-pack.mjs';
import { readFile as readPackFile } from 'node:fs/promises';
test('offline region pack retains real Copernicus imagery metadata and rejects tampered bounds or bytes', async () => {
  const text=await readPackFile(new URL('../site/assets/regional/taihu-sentinel.earth-region.json',import.meta.url),'utf8');
  const sample=await readEarthPack(text);
  assert.deepEqual(jpegDimensions(sample.bytes),[1536,1536]);
  assert.deepEqual(sample.bounds,[120.02,30.74,120.8,31.46]);
  assert.match(sample.attribution,/Copernicus Sentinel data 2025/);
  assert.equal(sample.imageryDate,'2025-09-16');
  const bboxCorruption=JSON.parse(text);bboxCorruption.bounds[0]+=.02;
  await assert.rejects(readEarthPack(JSON.stringify(bboxCorruption)),/Damaged/);
  const digestCorruption=JSON.parse(text);digestCorruption.sha256='0'.repeat(64);
  await assert.rejects(readEarthPack(JSON.stringify(digestCorruption)),/Damaged/);
  const dimensionCorruption=JSON.parse(text);dimensionCorruption.width=2049;
  await assert.rejects(readEarthPack(JSON.stringify(dimensionCorruption)),/Damaged/);
  const custom=await makeEarthPack(sample.bounds,sample.bytes,{source:'user-authorized',label:'User picture',imageryDate:sample.imageryDate,
      attribution:sample.attribution,license:sample.license});
  assert.equal((await readEarthPack(JSON.stringify(custom))).label,'User picture');
  assert.ok(Math.abs(regionCenter(sample.bounds)[0]-120.41)<1e-9);
});
test('offline import accepts only small coordinate extents and bounded JPEG headers',()=>{
  assert.deepEqual(parseRegionBounds('120.02，30.74，120.80，31.46'),[120.02,30.74,120.8,31.46]);
  assert.throws(()=>parseRegionBounds('179,1,-179,2'),/extent/);
  assert.throws(()=>parseRegionBounds('0,0,360,180'),/extent/);
  assert.throws(()=>parseRegionBounds('8e1,3,81,4'),/format/);
  assert.throws(()=>jpegDimensions(new Uint8Array(999)),/JPEG/);
});

import { placeOrbitAnchor, screenToOrbit, zoomWheelFactor } from '../site/gesture.mjs';
import { orbitProject as projectAnchor } from '../site/orbit.mjs';

test('the first wheel scales according to pixel, line, and page deltas with a cap', () => {
  assert.ok(zoomWheelFactor(-120,0,500)>1);
  assert.equal(zoomWheelFactor(1,1,500),zoomWheelFactor(16,0,500));
  assert.equal(zoomWheelFactor(999,0,500),zoomWheelFactor(1,2,800));
  assert.equal(zoomWheelFactor(0,0,500),1);
  assert.ok(zoomWheelFactor(100,0,500)<1);
});
test('anchored zoom keeps an interior geographic point fixed, including over the date line', () => {
  for(const [lon,lat] of [[104,26],[179,38],[-179,-52],[10,82],[0,-81]]) {
    for(const [x,y] of [[470,250],[316,204],[529,338]]) {
      const before=[410,250,250], after=[410,250,320];
      const geo=screenToOrbit(x,y,before,lon,lat);
      const [a,b]=placeOrbitAnchor(geo,x,y,after,lat);
      const [u,v,w]=projectAnchor(...geo,a,b);
      assert.ok(w>0);
      assert.ok(Math.hypot(after[0]+u*after[2]-x,after[1]-v*after[2]-y)<0.001);
    }
  }
  assert.equal(screenToOrbit(0,0,[420,250,250],0,0),null);
});

import { decodeFlatVectorTile, FlatMap, flatGeographic, flatMercator, FLAT_MAX_LAT } from '../site/flat-map.mjs';

test('flat projection preserves north, wraps the date line and enforces the Mercator poles', () => {
  for (const [lat,lon] of [[0,0],[37,123],[84,-172],[-32,22]]) {
    const p=flatMercator(lat,lon), q=flatGeographic(p.x,p.y);
    assert.ok(Math.abs(q.lat-lat)<1e-9 && Math.abs(q.lon-lon)<1e-9);
  }
  assert.equal(flatMercator(0,180).x,flatMercator(0,-180).x);
  assert.ok(Math.abs(flatGeographic(.5,0).lat-FLAT_MAX_LAT)<1e-9);
  assert.ok(flatMercator(30,0).y<flatMercator(-30,0).y);
});
test('flat map drag and multi-level zoom keep geographic pointer position fixed', () => {
  const m=new FlatMap({}), camera={lat:48.8,lon:179.8,zoom:11};
  m.resize(1024,650,2);
  m.setView(camera);
  const q=m.unproject(741,194);
  m.zoomAt(14.8,741,194);
  const a=m.project(q.lat,q.lon);
  assert.ok(Math.hypot(a.x-741,a.y-194)<1e-5);
  const p=m.unproject(37,62);
  m.panBy(55,72);
  const b=m.project(p.lat,p.lon);
  assert.ok(Math.hypot(b.x-92,b.y-134)<1e-5);
});
test('bounded vector tile reader decodes a source place and rejects truncated encoding', () => {
  const str=s=>Array.from(Buffer.from(s));
  const len=(tag,bytes)=>[tag,bytes.length,...bytes];
  const nameValue=len(10,str('Paris'));
  const point=[...len(18,[0,0]),24,1,...len(34,[9,40,20])];
  const layer=[...len(10,str('place')),...len(18,point),...len(26,str('name')),...len(34,nameValue),40,128,32,120,2];
  const fixture=Uint8Array.from(len(26,layer));
  const data=decodeFlatVectorTile(fixture);
  assert.equal(data.place[0].attrs.name,'Paris');
  assert.deepEqual(data.place[0].paths,[[20/4096,10/4096]]);
  assert.throws(()=>decodeFlatVectorTile(fixture.slice(0,-1)),/truncated/);
  assert.throws(()=>decodeFlatVectorTile(new Uint8Array(2_097_153)),/oversize/);
});

import { findPlaces, placeName } from '../site/place-finder.mjs';
import { mapPlaces } from '../site/place-data.mjs';

test('offline cities use source coordinates, support script/spelling variants and disambiguate names', () => {
  assert.equal(mapPlaces.length,1989);
  const wuxi=findPlaces('无锡','zh-CN')[0];
  assert.equal(wuxi[0],'Wuxi');assert.equal(placeName(wuxi,'zh-TW'),'無錫市');
  assert.deepEqual(wuxi.slice(1,3),[120.29804,31.58194]);
  const suzhou=findPlaces('Suzhou');
  assert.deepEqual(findPlaces('Suzhou, Anhui').map(r => r[5]), ['Anhui']);
  assert.deepEqual(findPlaces('Suzhou，Jiangsu · China').map(r => r[5]), ['Jiangsu']);
  assert.deepEqual(findPlaces('San Jose, Costa Rica').map(r => r[4]), ['Costa Rica']);
  assert.deepEqual(findPlaces('باريس، Ile-de-France').map(r => r[0]), ['Paris']);
  assert.deepEqual(findPlaces('Wuxi, France'), []);
  assert.equal(findPlaces('Washington, D.C.')[0][0], 'Washington');
  assert.ok(suzhou.some(row=>row[5]==='Jiangsu')&&suzhou.some(row=>row[5]==='Anhui'));
  assert.equal(findPlaces('París','es')[0][0],'Paris');
  assert.equal(findPlaces('باريس','ar')[0][0],'Paris');
  assert.deepEqual(findPlaces('q'),[]);
  assert.deepEqual(findPlaces('qzzyx-not-a-city'),[]);
});

test('early street rendering stays within the visible shortlist and suspension stops work', () => {
  const fields=new Map();
  const canvas={setAttribute:(key,value)=>fields.set(key,value)};
  const map=new FlatMap(canvas);
  map.online=true;
  map.tileJSON='https://tiles.openfreemap.org/planet/fixture/{z}/{x}/{y}.pbf';
  map.cache.set('10/20/30',[]);
  map.stationaryAt=performance.now()+1000;
  const got=[];
  map.request=(id,url,early)=>{got.push({id,url,early});map.earlyActive.add(id);};
  map.wake=()=>{};
  const tiles=[{id:'10/20/30'},{id:'10/20/31'},{id:'10/20/32'}];
  map.requests(tiles);
  assert.deepEqual(got,[{id:'10/20/31',url:'https://tiles.openfreemap.org/planet/fixture/10/20/31.pbf',early:true}]);
  assert.equal(fields.get('data-street-wanted'),'10/20/30 10/20/31 10/20/32');
  map.requests(tiles);
  assert.equal(got.length,1);
  map.earlyActive.clear();map.stationaryAt=0;map.requests(tiles);
  assert.deepEqual(got.slice(1).map(r=>[r.id,r.early]),[['10/20/31',false],['10/20/32',false]]);
  map.setSuspended(true);map.requests(tiles);
  assert.equal(got.length,3);
  assert.equal(map.cache.has('10/20/30'),true);
});

import { flatScaleForOrbit, globeHandoffScale, placeFlatAnchor, placeFlatHandoff, projectionIn, projectionOut } from '../site/gesture.mjs';

test('automatic globe handoff follows ground scale and accommodates narrow or software-limited views', () => {
  assert.ok(globeHandoffScale(325,11)>6 && globeHandoffScale(325,11)<6.5);
  assert.equal(globeHandoffScale(156,11),9.9);
  assert.ok(globeHandoffScale(156,3.2)<3.2);
  assert.ok(Math.abs(flatScaleForOrbit(1150,0)-flatScaleForOrbit(1150,60)-1)<1e-12);
});

test('projection handoff retains the same geographic point at the physical cursor in a resized stage', () => {
  for(const geo of [[179.985,24],[-179.991,68],[12,-74]]) {
    const x=581,y=431, width=1550,height=875,zoom=flatScaleForOrbit(2020,geo[1]);
    const map=new FlatMap({});
    map.resize(width,height,1);
    map.setView(placeFlatAnchor(geo,x,y,width,height,zoom));
    const point=map.project(geo[1],geo[0]);
    assert.ok(Math.hypot(point.x-x,point.y-y)<1e-8);
  }
});

test('flat offline detail uses the existing wrapped NASA tiles only inside the visible viewport', () => {
  const renderer=new FlatMap({});
  renderer.resize(960,650,1);
  renderer.setView({lat:32,lon:179.95,zoom:6.1});
  const entries=renderer.highLocalEntries(renderer.getViewport());
  assert.ok(entries.length<=10 && entries.length>1);
  assert.ok(entries.some(tile=>tile.id%20===0)&&entries.some(tile=>tile.id%20===19));
  assert.ok(entries.every(tile=>tile.top>=0&&tile.bottom<=650&&tile.x0>=0&&tile.x1<=960));
});

import { flatMetersPerPixel, mapScaleMeters, STREET_SCALE_EDGE_MPP, streetScaleBlend } from '../site/flat-map.mjs';

test('street handoff follows the first 100 km scale-bar label, not a fixed zoom or height', () => {
  for (const lat of [0,31.57,68,83,-45]) {
    const edge = Math.log2(flatMetersPerPixel(0,lat) / 2000);
    for (const [dz,label] of [[-.03,200000],[.03,100000],[.8,100000],[1.05,50000]]) {
      const m=flatMetersPerPixel(edge+dz,lat);
      assert.equal(mapScaleMeters(m), label);
      assert.equal(streetScaleBlend(m)===1, label<=100000);
    }
    assert.equal(streetScaleBlend(flatMetersPerPixel(edge-1.2,lat)),0);
    assert.ok(streetScaleBlend(flatMetersPerPixel(edge-.45,lat))>=.25);
  }
});

test('web bootstrap may warm metadata in globe mode but queues no hidden tile coordinates', () => {
  const map=new FlatMap({getContext:()=>null,setAttribute:()=>{}});
  map.setSuspended(true);
  const got=[];
  map.request=(id,url,early,low)=>got.push([id,url,early,low]);
  map.setOnline(true);
  map.requests([{id:'8/5/10'}]);
  assert.deepEqual(got,[['tilejson','https://tiles.openfreemap.org/planet',false,true]]);
  map.setOnline(false);
  map.prepareStreets();
  assert.equal(got.length,1);
});

test('high-latitude handoff never widens the displayed scale or moves the pointer', () => {
  const radius=1450,geo=[120,69],x=210,y=131,width=390,height=700;
  const flat=new FlatMap({getContext:()=>null,setAttribute:()=>{}});
  flat.resize(width,height);
  flat.setView(placeFlatHandoff(geo,x,y,width,height,radius,1,18));
  assert.ok(flatMetersPerPixel(flat.zoom,flat.lat)<6378137/radius*1.0002);
  const recovered=flat.unproject(x,y);
  assert.ok(Math.abs(recovered.lat-geo[1])+Math.abs(recovered.lon-geo[0])<1e-8);
});

test('the visible regional street source level stays stable through 100 km', () => {
  const flat=new FlatMap({getContext:()=>null,setAttribute:()=>{}});
  flat.resize(1300,800);
  for(const lat of [15,26,66,-50]) {
    const switchZoom=Math.log2(flatMetersPerPixel(0,lat)/2000);
    const level=(zoom)=>{
      flat.setView({lat,lon:105,zoom});
      const ids=flat.streetTiles(flat.getViewport()).map(tile=>Number(tile.id.split('/')[0]));
      return Math.max(...ids);
    };
    assert.equal(level(switchZoom-.28),level(switchZoom+.2));
    assert.ok(level(switchZoom+1.4)>level(switchZoom+.2));
  }
});

test('cold street preview starts a single bounded batch of four actual visible tiles', () => {
  const map=new FlatMap({getContext:()=>null,setAttribute:()=>{}});
  map.tileJSON='https://tiles.openfreemap.org/planet/fixture/{z}/{x}/{y}.pbf';
  map.online=true;
  map.stationaryAt=performance.now()+10000;
  const started=[];
  map.wake=()=>{};
  map.request=(id,url,early)=>{map.active.set(id,new AbortController());map.tries++;started.push([id,url,early]);};
  const wanted=Array.from({length:20},(_,i)=>({id:'6/'+i+'/28'}));
  map.requests(wanted);
  assert.deepEqual(started.map(r=>r[0]),wanted.slice(0,4).map(t=>t.id));
  assert.ok(started.every(r=>!r[2]));
  map.active.clear();
  map.requests(wanted.slice(4));
  assert.equal(started.length,4);
});

test('the street boundary is shared in both directions, apart from negligible noise', () => {
  const edge=STREET_SCALE_EDGE_MPP;
  assert.equal(mapScaleMeters(edge*.999),100000);
  assert.equal(mapScaleMeters(edge*1.001),200000);
  assert.equal(streetScaleBlend(edge*.999),1);
  for (const scale of [edge,edge*(1-1e-7),edge*(1+1e-7)]) {
    assert.ok(!projectionOut(scale,edge)&&!projectionIn(scale,edge));
  }
  assert.ok(projectionOut(edge*1.00002,edge)&&!projectionIn(edge*1.00002,edge));
  assert.ok(projectionIn(edge*.99998,edge)&&!projectionOut(edge*.99998,edge));
});

import { StreetDecodeQueue } from '../site/street-decode.mjs';

test('a large street tile transfers only bytes, and canceled worker results are ignored', async () => {
  const oldWorker=globalThis.Worker,oldDoc=globalThis.document,oldLocation=globalThis.location;
  let handle;
  class SurfaceWorker extends EventTarget {
    constructor(url,options){super();handle=this;this.url=url.href;this.options=options;}
    postMessage(message,transfer){this.message=message;this.transfer=transfer;}
    terminate(){this.stopped=true;}
  }
  globalThis.Worker=SurfaceWorker;
  globalThis.document={getElementById:()=>null};
  globalThis.location=new URL('https://example.test/earth/index.html');
  const q=new StreetDecodeQueue();
  try {
    const signal=new AbortController(),data=new Uint8Array(12_010);
    const first=q.decode(data,signal.signal,{bucket:12,ratio:2});
    assert.equal(handle.url,'https://example.test/earth/street-worker.mjs');
    assert.deepEqual(Object.keys(handle.message),['id','bytes','bake']);
    assert.deepEqual(handle.message.bake,{bucket:12,ratio:2});
    assert.equal(handle.transfer[0],handle.message.bytes.buffer);
    assert.notEqual(handle.message.bytes.buffer,data.buffer);
    const id=handle.message.id;
    signal.abort();await assert.rejects(first,/canceled/);
    assert.equal(q.jobs.size,0);
    let closed=false;
    handle.dispatchEvent(new MessageEvent('message',{data:{id,parsed:{},bitmap:{close(){closed=true;}}}}));
    assert.ok(closed);
    const second=q.decode(data,new AbortController().signal);
    handle.dispatchEvent(new MessageEvent('message',{data:{id:handle.message.id,parsed:{place:[]}}}));
    assert.deepEqual((await second).layers,{place:[]});
  } finally {
    q.dispose();
    globalThis.Worker=oldWorker;globalThis.document=oldDoc;globalThis.location=oldLocation;
  }
  assert.ok(handle.stopped);
});

test('an interactive paint has one deadline, and rAF and the deadline never present twice', () => {
  const old={requestAnimationFrame:globalThis.requestAnimationFrame,
    cancelAnimationFrame:globalThis.cancelAnimationFrame,setTimeout:globalThis.setTimeout,
    clearTimeout:globalThis.clearTimeout};
  let frame,deadline,draws=0,cancelled=0,cleared=0;
  try {
    globalThis.requestAnimationFrame=callback=>{frame=callback;return 11;};
    globalThis.cancelAnimationFrame=id=>{cancelled=id;};
    globalThis.setTimeout=(callback,delay)=>{assert.equal(delay,10);deadline=callback;return 12;};
    globalThis.clearTimeout=id=>{cleared=id;};
    const map=Object.create(AtlasMap.prototype);
    map.paint=()=>{draws++;};
    map.queuePaint();
    assert.equal(deadline,undefined);
    map.queuePaint(false,true);
    const first=deadline;
    map.queuePaint(false,true);
    assert.equal(deadline,first);
    deadline();
    frame(); // A stale callback cannot draw again.
    assert.equal(draws,1);
    assert.equal(cancelled,11);
    assert.equal(cleared,12);
    map.queuePaint(false,true);
    frame(); // When the browser frame wins, it cancels the deadline.
    deadline();
    assert.equal(draws,2);
  } finally {Object.assign(globalThis,old);}
});

test('tile-backed Mercator overview crops the actual viewport and wraps the 180-degree seam', () => {
  const map=Object.create(FlatMap.prototype),calls=[];
  map.width=512;map.height=320;
  map.ctx={drawImage:(...a)=>calls.push(a)};
  map.textureCells=Array.from({length:64},(_,i)=>({image:i,dx:i%8?2:0,dy:i>7?2:0}));
  assert.equal(map.paintViewportCells(4096,185,100),true);
  assert.deepEqual(calls.map(a=>a[0]),[7,0]);
  assert.deepEqual(calls[0].slice(5),[0,100,185,220]);
  assert.deepEqual(calls[1].slice(5),[185,100,327,220]);
  for(const a of calls)assert.equal(a[3]*2,a[7]);
  assert.equal(map.paintViewportCells(256,0,0),false);
});
test('CSV leaves malformed observation dates blank and keeps subsequent rows', () => {
  const event = { ...row, id: 'eonet:1', observed_at: 12345 };
  const csv = csvText([event, { ...event, id: 'eonet:2', observed_at: origin }]);
  assert.equal(csv.split('\r\n')[1].split('","')[6], '');
  assert.ok(csv.includes('"2026-12-21"'));
});

test('GeoJSON keeps source context and never invents coordinates for approximate locations', () => {
  const point = { ...row, location: { ...row.location, lon: -120, lat: 45 },
    reports: [{source: 'bad', url: 'javascript:void(0)'}, ...row.reports] };
  const area = { ...point, id: 'b', location: { ...point.location, precision: 'area' } };
  const result = JSON.parse(geoJsonText([point, area], 'demo'));
  assert.equal(result.type, 'FeatureCollection');
  assert.deepEqual(result.features.map(f => f.id), ['a', 'b']);
  const [a, b] = result.features;
  assert.deepEqual(a.geometry, { type: 'Point', coordinates: [-120, 45] });
  assert.equal(a.properties.url, 'https://example.com/');
  assert.equal(a.properties.mode, 'demo');
  assert.equal(b.geometry, null);
  assert.equal(b.properties.precision, 'area');
});

test('EONET search retains the correct precision label across language switches', () => {
  const labels = ['来源观测位置（约）', '范围或轨迹，不标点', '地点待确认'];
  const events = ['point', 'area', 'unknown'].map(precision => ({
    ...row, id: 'eonet:' + precision,
    location: { ...row.location, method: 'eonet', label: 'raw', precision },
  }));
  const data = sanitizeSnapshot({ schema_version: 1, generated_at: origin, events, sources: [] });
  try {
    for (const locale of languages) {
      useLanguage(locale);
      const translated = translateSnapshot(data).events;
      for (const [index, key] of labels.entries()) {
        for (const search of messages[key]) {
          const matches = filterEvents(translated, { hours: 0, search });
          assert.deepEqual(matches.map(e => e.id), [events[index].id], locale + ' ' + search);
        }
      }
    }
  } finally { useLanguage('en'); }
});

test('unexpected EONET category metadata cannot prevent the rest of a snapshot from loading', () => {
  const bad = { ...row, id: 'eonet:bad', observation_type: ['other'] };
  const data = sanitizeSnapshot({ schema_version: 1, generated_at: origin, events: [bad, row], sources: [] });
  assert.deepEqual(translateSnapshot(data).events.map(e => e.id), ['eonet:bad', row.id]);
});
