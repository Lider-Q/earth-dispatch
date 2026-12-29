/**
 * Executes the actual frontend modules with a small DOM contract adapter.
 * Tests wiring/failure states; not a substitute for rendering or a real browser.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';
import { resolveObjectURL } from 'node:buffer';

const site = new URL('../site/', import.meta.url);
const html = await fs.readFile(new URL('index.html', site), 'utf8');
const css = await fs.readFile(new URL('style.css', site), 'utf8');
const sample = JSON.parse(await fs.readFile(new URL('data/sample.json', site), 'utf8'));
const demo = JSON.parse(await fs.readFile(new URL('data/demo.json', site), 'utf8'));


const all = node => node.children.flatMap(child => [child, ...all(child)]);
const classNames = node => new Set((node.className || '').split(/\s+/u).filter(Boolean));

function matches(node, rule) {
  if (rule.startsWith('[')) return node.attrs.has(rule.slice(1,-1));
  return rule.startsWith('.') ? classNames(node).has(rule.slice(1)) :
    rule.startsWith('#') ? node.id === rule.slice(1) : node.tag === rule.toLowerCase();
}

class TestElement {
  constructor(tag, id = null) {
    this.tag = tag; this.id = id; this.marker = tag; this.attrs = new Map();
    this.className = ''; this.text = ''; this.children = []; this.handlers = new Map(); this.dataset = {};
    this.scrollTop = this.offsetTop = this.offsetHeight = 0; this.clientHeight = 300; this.value = '';
    const put = (className, forced) => {
      const values = classNames(this);
      const next = forced === undefined ? !values.has(className) : forced;
      if (next) values.add(className); else values.delete(className);
      this.className = Array.from(values).join(' ');
    };
    this.classList = { toggle: put, add: name => put(name, true), remove: name => put(name, false) };
  }
  append(...nodes) {
    for (const node of nodes) {
      if (node.tag === '#fragment') this.append(...node.children);
      else { this.children.push(node); node.parent = this; }
    }
  }
  replaceChildren(...nodes) { this.children = []; this.text = ''; this.append(...nodes); }
  get textContent() { return this.text + this.children.map(node => node.textContent).join(''); }
  set textContent(value) { this.children = []; this.text = String(value); }
  querySelector(rule) { return this.querySelectorAll(rule)[0] ?? null; }
  querySelectorAll(rule) {
    if (rule.includes(' ')) {
      const [left, right] = rule.trim().split(/\s+/u);
      return this.querySelectorAll(left).flatMap(node => node.querySelectorAll(right));
    }
    return all(this).filter(node => matches(node, rule));
  }
  setAttribute(key, val) {
    if (key === 'class') this.className = String(val);
    else if (key === 'id') this.id = String(val);
    this.attrs.set(key, String(val));
  }
  removeAttribute(key) { this.attrs.delete(key); }
  getAttribute(key) { return this.attrs.get(key) ?? null; }
  contains(node) { return this === node || all(this).includes(node); }
  addEventListener(key, fn) { const handlers = this.handlers.get(key) ?? []; handlers.push(fn); this.handlers.set(key, handlers); }
  send(key) { for (const fn of this.handlers.get(key) ?? []) fn({ target: this, currentTarget: this, key, preventDefault() {} }); }
  click() { this.send('click'); }
  focus() { globalThis.document.activeElement = this; }
  scrollIntoView() { this.scrolled = true; }
}

function fixtureDocument() {
  const body = new TestElement('body');
  const document = new TestElement('#document');
  document.body = body;
  const stack = [document];
  const voids = new Set(['meta','link','img','br','input','hr']);
  for (const match of html.matchAll(/<(\/?)([a-z][\w-]*)([^>]*)>/giu)) {
    const [, closing, original, attrs] = match;
    const tag = original.toLowerCase();
    if (closing) {
      if (stack.at(-1)?.tag === tag) stack.pop();
      continue;
    }
    const node = tag === 'body' ? body : new TestElement(tag);
    for (const m of attrs.matchAll(/([\w-]+)="([^"]*)"/gu)) node.setAttribute(m[1],m[2]);
    stack.at(-1).append(node);
    if (!voids.has(tag) && !attrs.endsWith('/')) stack.push(node);
  }
  document.getElementById = id => document.querySelector('#'+id);
  document.createElement = tag => new TestElement(tag);
  document.createElementNS = (_, tag) => new TestElement(tag);
  document.createDocumentFragment = () => new TestElement('#fragment');
  document.activeElement = body;
  document.hidden = false;
  return document;
}

function boot(requestURI, fixture, phone = false) {
  const doc = fixtureDocument();
  globalThis.document = doc;
  globalThis.location = new URL(requestURI);
  globalThis.matchMedia = () => ({ matches: phone });
  const saved = [];
  globalThis.setInterval = (fn, delay) => { saved.push({ fn, delay }); return 1; };
  globalThis.fetch = fixture;
  return { doc, saved };
}

function previewModule(preview) {
  return preview.match(/<script type="module"(?: async)?>([\s\S]*?)<\/script>/)[1];
}
const ok = body => ({ ok: true, json: async () => structuredClone(body) });
const wait = async () => { for (let i = 0; i < 3; i++) await new Promise(resolve => setImmediate(resolve)); };
const form = (doc, id, value) => { const control = doc.querySelector(id); control.value = value; control.send(id === '#search' ? 'input' : 'change'); };

test('real app wiring: demo, filter, pin, real-snapshot label, stale/failure and preserved data (DOM adapter)', async () => {
  const now = Date.now();
  const recent = new Date(now - 10 * 60000).toISOString();
  const old = new Date(now - 100 * 60000).toISOString();
  let phase = 'live';
  let finishSample;
  const { doc, saved } = boot('http://example.test/', async path => {

    if (path.endsWith('demo.json')) return ok(demo);
    if (path.endsWith('sample.json')) {
      if (phase === 'slow') return new Promise(resolve => { finishSample = () => resolve(ok(sample)); });
      return ok(sample);
    }
    if (phase === 'fail') return { ok: false };
    const live = { ...demo, mode: 'live', generated_at: recent, events: [{ ...demo.events[0], occurred_at: recent }],
      sources: [{ id: 'synthetic-replay', label: 'Synthetic replay', last_success_at: phase === 'old' ? old : recent,
                  last_checked_at: recent, stale_after_minutes: 30, retained: 1, status: 'ok' }] };
    return ok(live);
  });
  const $ = x => doc.querySelector(x);
  await import('../site/app.mjs?wiring');
  await wait();
  assert.equal($('html').getAttribute('lang'), 'en');
  assert.match($('#feature-title').textContent, /seismic waves/);
  form(doc,'#language-select','zh-CN');
  assert.match($('#mode-banner').textContent, /演示数据/);
  assert.equal(doc.querySelectorAll('#event-list .event-row').length, 11);
  assert.equal($('#world-map').getAttribute('data-terrain'), 'ready');
  const selected = doc.querySelectorAll('#map-markers .marker').find(x => x.getAttribute('data-focus-id') === 'tokyo-sensor');
  assert.equal(selected.getAttribute('visibility'), 'visible');
  assert.match($('#feature-title').textContent, /地震波/);
  assert.equal($('#spin-toggle').getAttribute('aria-pressed'), 'true');
  assert.ok(doc.querySelectorAll('#map-markers .marker').length >= 7);
  assert.equal(saved[0].delay, 60_000);

  form(doc, '#search', '马赛');
  assert.equal($('#feed-count').textContent, '1');
  doc.querySelectorAll('#map-markers .marker')[0].click();
  assert.match($('#detail-title').textContent, /接驳线路/);
  assert.equal($('#geojson-button').textContent, '导出 GeoJSON');
  assert.equal($('#geojson-button').disabled, false);
  const create = doc.createElement;
  let link;
  doc.createElement = tag => {
    const node = create(tag);
    if (tag === 'a') {
      node.click = () => { link = node; };
      node.remove = () => { doc.body.children = doc.body.children.filter(child => child !== node); };
    }
    return node;
  };
  try {
    $('#geojson-button').click();
    assert.equal(link.download, 'earth-dispatch-demo.geojson');
    const data = JSON.parse(await resolveObjectURL(link.href).text());
    assert.deepEqual(data.features.map(f => f.id), ['marseille-transit']);
  } finally {
    doc.createElement = create;
  }
  assert.match($('#detail .text-button').href, /mode=demo&event=marseille-transit/);
  $('#zoom-in').click();
  assert.equal($('#map-camera').getAttribute('data-zoom'), '1.45');
  assert.equal($('#spin-toggle').getAttribute('aria-pressed'), 'false');
  $('#zoom-reset').click();
  form(doc, '#search', '地点待确认');
  assert.equal(doc.querySelectorAll('#map-markers .marker').length, 0);
  assert.equal($('#feed-count').textContent, '1');
  // Source changes must not retain a filter that unintentionally hides another view.
  form(doc, '#search', '马赛');
  doc.querySelectorAll('#category-tabs .chip').find(node => node.dataset.cat === 'travel').click();
  form(doc, '#mode-select', 'sample');
  // The fetch promise is still pending. Never export demo rows as real observations.
  assert.equal($('#feed-count').textContent, '0');
  assert.equal(doc.querySelectorAll('#map-markers .marker').length, 0);
  assert.equal($('#feature-link').hidden, true);
  assert.equal($('#detail .text-button'), null);
  assert.equal($('#export-button').disabled, true);
  assert.equal($('#geojson-button').disabled, true);
  await wait();
  assert.equal($('#export-button').disabled, false);
  assert.equal($('#geojson-button').disabled, false);
  assert.equal($('#feed-count').textContent, '14');
  assert.equal($('#search').value, '');
  assert.match($('#mode-banner').textContent, /实源静态快照/);
  assert.match($('#detail .detail-links').textContent, /USGS/);
  doc.querySelectorAll('#category-tabs .chip').find(node => node.dataset.cat === 'nature').click();
  assert.equal($('#feed-count').textContent, '12');
  assert.match($('#detail').textContent, /最近观测日期 UTC/);
  assert.match($('#detail').textContent, /未提供，不以观测日期代替/);
  assert.match($('#detail .detail-links').textContent, /NASA EONET/);

  form(doc, '#mode-select', 'live');
  await wait();
  assert.match($('#mode-banner').textContent, /采集快照/);
  assert.equal($('#feed-count').textContent, '1');
  phase = 'old'; $('#reload-button').click(); await wait();
  assert.match($('#source-list').textContent, /数据已过期/);
  phase = 'fail'; $('#reload-button').click();
  assert.equal($('#feed-count').textContent, '1');
  assert.equal($('#geojson-button').disabled, false);
  await wait();
  assert.match($('#mode-banner').textContent, /上一次/);
  assert.equal($('#feed-count').textContent, '1');

  phase = 'slow';
  form(doc, '#mode-select', 'sample');
  await wait();
  assert.equal($('#geojson-button').disabled, true);
  form(doc, '#mode-select', 'demo');
  await wait();
  finishSample();
  await wait();
  assert.equal($('#feed-count').textContent, '11');
  assert.match($('#mode-banner').textContent, /演示数据/);
  assert.equal($('#geojson-button').disabled, false);
});

test('single-file offline app starts with no network; narrow-view action and responsive contract (not a rendered width test)', async () => {
  const preview = await fs.readFile(new URL('../Preview.html', import.meta.url), 'utf8');
  const embedded = previewModule(preview);
  const { doc } = boot('file:///tmp/demo/Preview.html?mode=demo&event=historic-post&range=0', async () => { assert.fail('offline must not contact any source'); }, true);
  new Function(embedded)();
  await wait();
  assert.match(doc.querySelector('#mode-banner').textContent, /Demo/);
  assert.match(doc.querySelector('#detail-title').textContent, /second round/);
  doc.querySelectorAll('#event-list .event-row')[0].click();
  assert.equal(doc.querySelector('#atlas').scrolled, true);
  form(doc, '#mode-select', 'sample');
  await wait();
  assert.equal(doc.querySelector('#feed-count').textContent, '14');
  assert.ok(css.includes('@media (max-width:670px)'));
  assert.ok(css.includes('.workspace{display:flex;flex-direction:column;'));
  assert.match(html, /width=device-width,initial-scale=1/u);
  delete globalThis.__EARTH_OFFLINE_BUNDLE__;
});

test('all languages preserve selection, search, sort and zoom, including Arabic direction and persistence', async () => {
  const preview = await fs.readFile(new URL('../Preview.html', import.meta.url), 'utf8');
  const start = new Function(previewModule(preview));
  const saved = new Map();
  globalThis.localStorage = { getItem:k=>saved.get(k), setItem:(k,v)=>saved.set(k,v) };
  const open = () => {
    const {doc} = boot('file:///tmp/Preview.html', async () => assert.fail('no network'));
    start(); return doc;
  };
  const doc = open();
  const $ = selector => doc.querySelector(selector);
  assert.equal($('#language-select').value, 'en');
  assert.equal($('#mode-select').getAttribute('aria-label'), 'Dataset');
  $('#zoom-in').click();
  $('#sort-button').click();
  form(doc, '#period', '168');
  form(doc, '#search', 'Marseille');
  doc.querySelectorAll('#category-tabs .chip').find(node => node.dataset.cat === 'travel').click();
  const options = doc.querySelectorAll('#language-select option');
  assert.equal(options.length, 11);
  for (const key of options.map(x=>x.getAttribute('value'))) {
    form(doc, '#language-select', key);
    assert.equal($('html').getAttribute('lang'), key);
    assert.equal($('html').getAttribute('dir'), key === 'ar' ? 'rtl' : 'ltr');
    assert.equal($('#search').value, 'Marseille');
    assert.equal($('#period').value, '168');
    assert.equal($('#sort-button').getAttribute('aria-pressed'), 'true');
    assert.equal($('#map-camera').getAttribute('data-zoom'), '1.45');
    assert.equal($('#feed-count').textContent, '1');
    assert.equal($('#event-list .current').dataset.id, 'marseille-transit');
    assert.equal($('#category-tabs .is-current').dataset.cat,'travel');
    assert.match($('#detail .text-button').href,/event=marseille-transit/);
  }
  form(doc, '#language-select', 'ar');
  assert.equal(open().querySelector('#language-select').value,'ar');
  globalThis.localStorage = { getItem:()=>{throw Error('blocked')}, setItem:()=>{throw Error('blocked')} };
  const fallback = open();
  assert.equal(fallback.querySelector('#language-select').value,'en');
  form(fallback,'#language-select','zh-TW');
  assert.equal(fallback.querySelector('h1').textContent,'地球快訊');
  delete globalThis.localStorage;
  delete globalThis.__EARTH_OFFLINE_BUNDLE__;
});

test('English archive uses source titles and no Chinese adapter labels; switching language does not modify source data', async () => {
  const {doc} = boot('http://example.test/?mode=sample', async () => ok(sample));
  await import('../site/app.mjs?archive');
  await wait();
  const $ = selector => doc.querySelector(selector);
  assert.equal($('#feed-count').textContent, '14');
  assert.doesNotMatch($('#main').textContent, /[\u4e00-\u9fff]/u);
  const target = sample.events.find(x=>x.id.startsWith('eonet:'));
  form(doc,'#search',target.title);
  for (const code of ['en','zh-CN','ar','hi','ko','ja','de','fr','es','pt','zh-TW']) {
    form(doc,'#language-select',code);
    assert.equal($('#detail-title').textContent,target.title);
    assert.equal($('#detail .detail-links').querySelector('a').href,target.reports[0].url);
  }
});

test('appearance wiring: settings are immediate, restore defaults leaves filters, choice survives reload', async () => {
  const { doc } = boot('http://example.test/', async path => ok(path.endsWith('demo.json') ? demo : sample));
  const store = new Map();
  globalThis.localStorage = {getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
  await import('../site/app.mjs?appearance-wiring');
  await wait();
  const $ = id => doc.querySelector(id);
  assert.equal($('html').getAttribute('data-theme'),'midnight');
  assert.equal($('#palette-options').children.length,8);
  assert.equal($('#rotation-speed').value,'1');
  form(doc, '#search', 'Marseille');
  $('#palette-options').children[4].click();
  assert.equal($('html').getAttribute('data-theme'),'rose');
  assert.equal($('#palette-current').textContent,'Dusty rose');
  form(doc,'#rotation-speed','4');
  assert.equal($('#spin-toggle').getAttribute('aria-pressed'),'true');
  form(doc,'#rotation-speed','0');
  assert.equal($('#spin-toggle').getAttribute('aria-pressed'),'false');
  form(doc,'#accent-color','#72009a');
  assert.equal($('html').getAttribute('data-theme'),'custom');
  assert.equal($('#palette-current').textContent,'Custom palette');
  const {doc:reloaded} = boot('http://example.test/', async path => ok(path.endsWith('demo.json') ? demo : sample));
  await import('../site/app.mjs?appearance-reload');
  await wait();
  assert.equal(reloaded.querySelector('html').getAttribute('data-theme'),'custom');
  assert.equal(reloaded.querySelector('#rotation-speed').value,'0');
  assert.equal(reloaded.querySelector('#accent-color').value,'#72009a');
  form(reloaded,'#search','Marseille');
  reloaded.querySelector('#appearance-reset').click();
  assert.equal(reloaded.querySelector('#search').value,'Marseille');
  assert.equal(reloaded.querySelector('html').getAttribute('data-theme'),'midnight');
  assert.equal(reloaded.querySelector('#rotation-speed').value,'1');
  delete globalThis.localStorage;
});

test('map modes retain selection and the downloaded file starts without street requests', async () => {
  const seen=[];
  const {doc}=boot('file:///Preview-earth.html', async url=>{seen.push(String(url)); return ok(demo);});
  globalThis.__EARTH_OFFLINE_BUNDLE__={demo,sample};
  try {
    const preview=await fs.readFile(new URL('../Preview.html', site),'utf8');
    const places=new TestElement('template','place-data-local');
    places.content={textContent:preview.match(/<template id="place-data-local">([\s\S]*?)<\/template>/)[1].replaceAll('&amp;','&')};
    doc.body.append(places);
    await import('data:text/javascript;base64,' + Buffer.from(previewModule(preview)+'\n// map modes').toString('base64'));
    await wait();
    const by=(name)=>doc.querySelector('#'+name);
    assert.equal(by('map-window').getAttribute('data-view'),'globe');
    by('view-flat').click();
    assert.equal(by('map-window').getAttribute('data-view'),'flat');
    assert.equal(by('view-flat').getAttribute('aria-pressed'),'true');
    assert.equal(by('street-status').getAttribute('data-street'),'offline');
    assert.equal(by('street-credit').hidden,true);
    assert.equal(by('atlas').getAttribute('data-news-open'),'false');
    by('map-news-toggle').click();
    assert.equal(by('atlas').getAttribute('data-news-open'),'true');
    by('map-news-close').click();
    assert.equal(by('atlas').getAttribute('data-news-open'),'false');
    by('place-search').value='无锡，Jiangsu';
    by('place-search').send('input');
    for (const handler of by('place-search').handlers.get('keydown')) {
      handler({key:'Enter', isComposing:true, preventDefault:()=>assert.fail('IME confirmation intercepted')});
    }
    assert.equal(by('place-search').value, '无锡，Jiangsu');
    by('place-results').children[0].click();
    assert.equal(by('place-search').value,'Wuxi');
    assert.match(by('map-camera').getAttribute('data-center'),/^120\.29804/);
    form(doc,'#language-select','ar');
    assert.equal(doc.querySelector('html').getAttribute('dir'),'rtl');
    assert.equal(by('map-window').getAttribute('data-view'),'flat');
    assert.notEqual(by('place-search').value,'Wuxi');
    by('view-globe').click();
    assert.equal(by('map-window').getAttribute('data-view'),'globe');
    assert.equal(by('spin-toggle').getAttribute('aria-pressed'),'false');
    assert.deepEqual(seen,[]);
  } finally { delete globalThis.__EARTH_OFFLINE_BUNDLE__; }
});

test('regular website warms only its provider descriptor; turning streets off is saved', async () => {
  const street = 'https://tiles.openfreemap.org/planet';
  const prefer = new Map();
  globalThis.localStorage = {getItem:k=>prefer.get(k),setItem:(k,v)=>prefer.set(k,v)};
  const seen=[];
  function get(url) {
    seen.push(url);
    if(url===street) return new Response(JSON.stringify({tiles:[street+'/fixture/{z}/{x}/{y}.pbf'],maxzoom:14}));
    return ok(url.endsWith('demo.json')?demo:sample);
  }
  try {
    const {doc}=boot('http://example.test/',get);
    await import('../site/app.mjs?street-bootstrap');await wait();
    assert.equal(doc.querySelector('#map-window').getAttribute('data-view'),'globe');
    assert.equal(doc.querySelector('#street-toggle').getAttribute('aria-pressed'),'true');
    assert.deepEqual(seen.filter(url=>url.startsWith(street)),[street]);
    doc.querySelector('#street-toggle').click();
    const {doc:reloaded}=boot('http://example.test/',get);
    await import('../site/app.mjs?street-bootstrap-disabled');await wait();
    assert.equal(reloaded.querySelector('#street-toggle').getAttribute('aria-pressed'),'false');
    assert.deepEqual(seen.filter(url=>url.startsWith(street)),[street]);
  } finally {delete globalThis.localStorage;}
});

test('the local online shortcut is explicit, and a fresh offline preview stays independent', async () => {
  const storage = new Map(), seen=[];
  globalThis.sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  globalThis.__EARTH_OFFLINE_BUNDLE__={demo,sample};
  const fixture=async(url)=>{
    seen.push(url);
    return new Response(JSON.stringify({tiles:['https://tiles.openfreemap.org/planet/fixture/{z}/{x}/{y}.pbf'],maxzoom:14}));
  };
  try {
    const entry=await fs.readFile(new URL('../Open-Online.html',site),'utf8');
    assert.match(entry,/<meta http-equiv="refresh" content="0; url=Preview\.html\?streets=online">/);
    assert.doesNotMatch(entry,/<script|https?:/);
    const code=previewModule(await fs.readFile(new URL('../Preview.html',site),'utf8'));
    const run=async (url,label)=>{
      const {doc}=boot(url,fixture);
      await import('data:text/javascript;base64,' + Buffer.from(code+'\n// '+label).toString('base64'));
      await wait();
      return doc.querySelector('#street-toggle');
    };
    const online=await run('file:///Preview.html?streets=online','explicit online entry');
    assert.equal(online.getAttribute('aria-pressed'),'true');
    assert.deepEqual(seen,['https://tiles.openfreemap.org/planet']);
    online.click();
    assert.equal((await run('file:///Preview.html?streets=online','explicit online reload')).getAttribute('aria-pressed'),'false');
    assert.equal((await run('file:///Preview.html','offline file after online shortcut')).getAttribute('aria-pressed'),'false');
    assert.deepEqual(seen,['https://tiles.openfreemap.org/planet']);
  } finally {
    delete globalThis.sessionStorage;
    delete globalThis.__EARTH_OFFLINE_BUNDLE__;
  }
});
