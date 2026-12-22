import { categories, csvText, dateBasis, displayTime, filterEvents, markerPoint, safeLink, sanitizeSnapshot, sourceHealth } from './core.mjs';
import { AtlasMap } from './map.mjs';

const $ = selector => document.querySelector(selector);
const FILES = { demo: 'demo.json', sample: 'sample.json', live: 'live.json' };
const query = new URLSearchParams(location.search);
const wantedMode = query.get('mode');
const wantedRange = query.get('range');
const preferredRange = ['0', '1', '24', '168'].includes(wantedRange) ? Number(wantedRange) : null;
const state = {
  mode: Object.hasOwn(FILES, wantedMode) && !(globalThis.__EARTH_OFFLINE_BUNDLE__ && wantedMode === 'live') ? wantedMode : 'demo',
  data: null, dataMode: null, selected: query.get('event'), category: 'all', range: preferredRange ?? (wantedMode === 'sample' ? 0 : 24),
  search: '', oldest: false, error: '', seq: 0, pending: false, groups: [], limit: 125, shown: [],
};
const atlas = new AtlasMap(id => chooseEvent(id, 'map'), items => {
  state.groups = items;
  selectionOverlay();
});
const selectMode = $('#mode-select');
selectMode.value = state.mode;
atlas.renderLand().catch(() => { $('#map-hint').textContent = '底图读取失败；仍可用事件列表。'; });

function elem(tag, cls = '', content) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (content !== undefined) node.textContent = content;
  return node;
}

function plural(recordCount) { return String(recordCount); }

function sourceLink(url, text) {
  const allowed = safeLink(url);
  if (!allowed) return elem('span', '', text);
  const anchor = elem('a', '', text);
  anchor.href = allowed; anchor.target = '_blank'; anchor.rel = 'noopener noreferrer';
  return anchor;
}

function reference() {
  return state.mode === 'live' ? Date.now() : Date.parse(state.data?.generated_at ?? '') || Date.now();
}

function counter() {
  const result = filterEvents(state.data?.events ?? [], {
    hours: state.range, search: state.search, oldest: state.oldest, reference: reference(),
  });
  const counts = new Map();
  for (const row of result) counts.set(row.category, (counts.get(row.category) ?? 0) + 1);
  return counts;
}

function renderCategories() {
  const parent = $('#category-tabs');
  const counts = counter();
  const cats = Object.entries(categories);
  const inactiveIsOnly = state.category !== 'all' ? state.category : null;
  if (!parent.children.length) for (const [key, title] of cats) {
    const b = elem('button', 'chip ' + key);
    b.setAttribute('aria-label', title); b.dataset.cat = key; b.type = 'button'; b.append(elem('i', 'chip-dot'), elem('span', '', ({all:'全部',civic:'公共', news:'其他', nature:'自然'})[key] || title));
    b.addEventListener('click', () => { state.category = key; state.limit = 125; state.groups = []; render(); });
    parent.append(b);
  }
  for (const button of parent.children) {
    const key = button.dataset.cat;
    const selected = key === state.category;
    button.setAttribute('aria-pressed', String(selected));
    button.classList.toggle('is-current', selected);
    const quantity = key === 'all' ? Array.from(counts.values()).reduce((a, b) => a + b, 0) : counts.get(key) ?? 0;
    button.title = categories[key] + ' · ' + quantity + ' 条';
    button.hidden = key === 'nature' && !selected && !(state.data?.events ?? []).some(row => row.category === 'nature');
    button.dataset.empty = String(quantity === 0 && !selected && inactiveIsOnly !== key);
  }
}

function chooseEvent(id, source) {
  if (!state.shown.some(event => event.id === id)) return;
  state.selected = id;
  if (state.lastFocus === id) atlas.reveal(state.shown.find(event => event.id === id));
  state.groups = []; render();
  if (source === 'map') {
    const active = $('#event-list .current');
    const listbox = $('#event-list');
    if (active) {
      if (active.offsetTop < listbox.scrollTop || active.offsetTop + active.offsetHeight > listbox.scrollTop + listbox.clientHeight)
        listbox.scrollTop = Math.max(0, active.offsetTop - 24);
    }
  }
  if (matchMedia('(max-width: 820px)').matches && source === 'list') {
    $('#atlas').scrollIntoView({ block: 'start', behavior: 'instant' });
  }
}

function renderList() {
  const parent = $('#event-list');
  const activeFocusId = parent.contains(document.activeElement) ? document.activeElement?.dataset?.id : null;
  const scrollAmount = parent.scrollTop;
  const frag = document.createDocumentFragment();
  if (!state.shown.length) {
    const empty = elem('div', 'empty');
    empty.append(elem('strong', '', state.pending ? '正在读取快照' : state.error ? '没有可显示的采集数据' : '没有匹配的事件'));
    empty.append(elem('span', '', state.error || (state.pending ? '请稍候。' : '试试切换到「全部记录」或清除搜索。')));
    frag.append(empty);
  }
  for (const event of state.shown.slice(0, state.limit)) {
    const button = elem('button', 'event-row' + (event.id === state.selected ? ' current' : ''));
    button.type = 'button'; button.dataset.id = event.id;
    button.setAttribute('aria-current', event.id === state.selected ? 'true' : 'false');
    const micro = elem('span', 'row-micro');
    const tag = categories[event.category] ?? categories.news;
    micro.append(elem('span', 'row-cat ' + event.category, tag));
    const basis = dateBasis(event);
    const ts = elem('time', '', basis.value ? (basis.dateOnly ? basis.value.slice(5, 10).replace('-', '/') + ' 观测' : displayTime(basis.value)) : '时间未核');
    if (basis.value) ts.dateTime = basis.dateOnly ? basis.value.slice(0, 10) : basis.value;
    ts.title = basis.label;
    micro.append(ts);
    let magnitude = typeof event.magnitude === 'number' ? 'M ' + event.magnitude.toFixed(1) + ' · ' : '';
    const place = (event.location?.label || '地点待确认') + (event.location?.precision === 'country' ? ' · 不标点' : '');
    const loc = elem('span', 'row-place');
    const pin = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    pin.setAttribute('viewBox', '0 0 24 24'); pin.setAttribute('aria-hidden','true');
    const track = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    track.setAttribute('d', 'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM14 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z');
    pin.append(track); loc.append(pin,elem('span','',place));
    button.append(micro, elem('strong', '', magnitude + event.title), loc);
    button.addEventListener('click', () => chooseEvent(event.id, 'list'));
    frag.append(button);
  }
  if (state.shown.length > state.limit) {
    const more = elem('button', 'event-row', '继续显示更多事件');
    more.type = 'button'; more.addEventListener('click', () => { state.limit += 125; render(); });
    frag.append(more);
  }
  parent.replaceChildren(frag); parent.scrollTop = scrollAmount;
  if (activeFocusId) Array.from(parent.querySelectorAll('button')).find(el => el.dataset.id === activeFocusId)?.focus({ preventScroll: true });
  $('#feed-count').textContent = plural(state.shown.length);
  $('#list-meta').textContent = '显示 ' + Math.min(state.limit, state.shown.length) + ' / ' + state.shown.length + ' 条';
  $('#export-button').disabled = !state.shown.length;
}

function selectionOverlay() {
  const mapWindow = $('.map-window');
  let menu = $('#cluster-menu');
  if (!menu) { menu = elem('div', 'cluster-menu'); menu.id = 'cluster-menu'; mapWindow.append(menu); }
  menu.hidden = !state.groups.length;
  menu.replaceChildren();
  if (!state.groups.length) return;
  const header = elem('div', 'cluster-menu-head');
  const dismiss = elem('button', 'text-button', '关闭');
  dismiss.type = 'button'; dismiss.addEventListener('click', () => { state.groups = []; selectionOverlay(); $('#world-map').focus(); });
  header.append(elem('strong', '', state.groups.length + ' 个邻近事件'), dismiss); menu.append(header);
  const list = elem('ul');
  for (const item of state.groups.slice(0, 25)) {
    const li = elem('li');
    const choice = elem('button', 'text-button', item.title);
    choice.type = 'button'; choice.addEventListener('click', () => chooseEvent(item.id, 'map'));
    li.append(choice); list.append(li);
  }
  if (state.groups.length > 25) list.append(elem('li', 'quiet', '更多结果请查看事件列表。'));
  menu.append(list);
}

function mapTitle() {
  const coordinates = state.shown.filter(markerPoint).length;
  $('#point-count').textContent = coordinates + ' 个可定位事件';
  const missing = state.shown.length - coordinates;
  $('#precision-note').textContent = missing ? missing + ' 条仅在列表' : '';
}

function detailField(list, label, value) {
  const item = elem('div');
  item.append(elem('dt', '', label), elem('dd', '', value));
  list.append(item);
}

function linkFor(event) {
  const address = new URL(location.href);
  address.search = '';
  address.searchParams.set('mode', state.mode);
  address.searchParams.set('event', event.id);
  address.searchParams.set('range', '0');
  address.hash = '#detail';
  return address.href;
}

function renderDetail() {
  const parent = $('#detail-content');
  parent.replaceChildren();
  const event = state.shown.find(e => e.id === state.selected);
  const feature = $('#feature-label');
  feature.className = 'feature-label ' + (event?.category ?? '');
  feature.textContent = event ? (event.location.label || '地点待确认') + ' · ' + categories[event.category] : '全球快讯';
  $('#feature-title').textContent = event ? (typeof event.magnitude === 'number' ? 'M ' + event.magnitude.toFixed(1) + '  ' : '') + event.title : '没有符合筛选的事件';
  $('#feature-link').hidden = !event;
  if (!event) {
    parent.append(elem('div', 'section-label', 'EVENT DETAIL'), elem('h2', '', '点击地图或列表探索'));
    parent.querySelector('h2').id = 'detail-title';
    parent.append(elem('p', '', '这里会显示时间、地点精度和可以追溯的原始来源。'));
    return;
  }
  const grid = elem('div', 'detail-grid');
  const left = elem('div');
  const title = elem('h2', '', event.title);
  title.id = 'detail-title';
  left.append(elem('div', 'section-label', '事件详情 · ' + categories[event.category]), title);
  if (typeof event.summary === 'string' && event.summary) left.append(elem('p', '', event.summary));
  const meta = elem('dl', 'detail-meta');
  detailField(meta, '地点', event.location.label || '地点待确认');
  detailField(meta, '精度', event.location.method === 'eonet' && event.location.precision === 'point' ? '来源给出的观测位置，可能为近似值' : event.location.precision === 'point' ? '坐标已提供' : event.location.precision === 'area' ? '范围或轨迹，不标点' : event.location.precision === 'country' ? '国家级，不标点' : '待确认');
  if (event.id.startsWith('eonet:')) {
    detailField(meta, '最近观测日期 UTC', typeof event.observed_at === 'string' ? event.observed_at.slice(0, 10) : '未提供');
    detailField(meta, '发生时间', '未提供，不以观测日期代替');
    if (event.last_changed_at) detailField(meta, '本站记录更新', displayTime(event.last_changed_at, true));
    if (typeof event.closed_at === 'string') detailField(meta, '来源标记关闭 UTC', event.closed_at.slice(0, 10));
  } else {
    detailField(meta, '发生时间', displayTime(event.occurred_at, true));
    detailField(meta, '发布时间', displayTime(event.published_at, true));
  }
  if (event.updated_at) detailField(meta, '来源最后修订', displayTime(event.updated_at, true));
  if (typeof event.magnitude === 'number') detailField(meta, '震级', event.magnitude.toFixed(1));
  left.append(meta);
  const right = elem('div', 'detail-links');
  right.append(elem('div', 'section-label', '相关来源 · ' + event.reports.length));
  const list = elem('ul');
  for (const record of event.reports) {
    const li = elem('li');
    li.append(sourceLink(record.url, record.title || record.source), elem('span', 'report-subtitle', record.source + (record.author ? ' · ' + record.author : '')));
    list.append(li);
  }
  if (!event.reports.length) list.append(elem('li', '', '没有可用的来源链接。'));
  right.append(list);
  const actions = elem('div', 'detail-actions');
  const address = elem('a', 'text-button', globalThis.__EARTH_OFFLINE_BUNDLE__ ? '在本文件中定位此事件' : '此事件的可分享链接');
  address.href = linkFor(event);
  actions.append(address); right.append(actions);
  grid.append(left, right); parent.append(grid);
}

function renderSource() {
  const banner = $('#mode-banner');
  const status = $('#health-text');
  const dot = $('#health-dot');
  const stamp = $('#stamp');
  const sourceParent = $('#source-list');
  banner.className = 'mode-strip';
  dot.className = 'health-dot';
  const data = state.data;
  const sources = data?.sources ?? [];
  const referenceTime = reference();
  const allGood = Boolean(sources.length) && sources.every(s => !sourceHealth(s, referenceTime).bad);
  const captions = {
    demo: ['演示数据', '事件为虚构示例，不是实时新闻。'],
    sample: ['实源静态快照', 'USGS 与 NASA EONET 的历史记录。不会联网更新，不代表当前情况。'],
    live: [allGood ? '采集快照' : '采集状态异常', allGood
      ? '每分钟检查一次站点快照；后台实际抓取间隔由站点部署者配置。'
      : '可能仍可查看上次成功的数据。请展开来源检查最后成功时间。'],
  };
  const [heading, description] = state.error ? ['读取失败', state.error] : state.pending && !data
    ? ['读取中', '正在尝试加载快照…'] : captions[state.mode];
  if (state.error || (state.mode === 'live' && data && !allGood)) {
    banner.classList.add('warning'); dot.classList.add('stale');
  } else if (state.mode === 'live' && data) {
    banner.classList.add('live'); dot.classList.add('live');
  }
  banner.replaceChildren(elem('strong', '', heading), elem('span', '', description));
  status.textContent = heading;
  stamp.textContent = data ? '快照 ' + displayTime(data.generated_at) : '尚无快照';
  stamp.title = data ? displayTime(data.generated_at, true) : '';
  $('#source-count').textContent = sources.length + ' 个来源';
  const rows = sources.map(item => {
    const health = sourceHealth(item, referenceTime);
    const card = elem('div', 'source-card');
    const name = sourceLink(item.url, item.label);
    const stateLabel = state.mode === 'demo' ? '合成来源' : state.mode === 'sample' ? '已保存样本' : health.label;
    const stateClass = 'source-health' + (state.mode === 'live' && health.bad ? ' bad' : '');
    const statusLine = '最近成功 ' + displayTime(item.last_success_at, true) + ' · 检查 ' +
      displayTime(item.last_checked_at, true) + ' · ' + (item.retained ?? 0) + ' 条';
    card.append(name, elem('span', stateClass, stateLabel));
    card.append(elem('span', 'source-details', statusLine + (item.message ? ' · ' + item.message : '')));
    if (item.upstream_at) card.append(elem('span', 'source-details', '来源数据生成于 ' + displayTime(item.upstream_at, true)));
    return card;
  });
  if (!rows.length) rows.push(elem('p', 'source-note', '还没有来源状态。'));
  sourceParent.replaceChildren(...rows);
}

function render() {
  state.shown = filterEvents(state.data?.events ?? [], {
    category: state.category, hours: state.range, search: state.search, oldest: state.oldest, reference: reference(),
  });
  if (!state.shown.some(event => event.id === state.selected)) state.selected = state.shown[0]?.id ?? null;
  renderCategories(); renderSource(); renderList(); renderDetail(); mapTitle();
  atlas.setEvents(state.shown, state.selected);
  const mustLocate = state.selected && (state.selected !== state.lastFocus || state.mode !== state.lastMode);
  if (mustLocate && (state.lastMode || state.mode !== 'demo' || query.get('event'))) {
    atlas.reveal(state.shown.find(e => e.id === state.selected));
  }
  if (state.data) { state.lastFocus = state.selected; state.lastMode = state.mode; }
  selectionOverlay();
}

async function loadMode() {
  const run = ++state.seq;
  state.pending = true;
  state.error = '';
  const mode = state.mode;
  if (state.dataMode !== mode) state.data = null;
  $('#reload-button').setAttribute('aria-busy', 'true');
  renderSource();
  try {
    let body = globalThis.__EARTH_OFFLINE_BUNDLE__?.[mode];
    if (!body) {
      const res = await fetch('./data/' + FILES[mode], { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(12000) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      body = await res.json();
    }
    const parsed = sanitizeSnapshot(body);
    if (parsed.mode !== mode) throw new Error('数据模式不匹配');
    if (run !== state.seq) return;
    state.data = parsed; state.dataMode = mode; state.error = '';
  } catch {
    if (run !== state.seq) return;
    const hint = mode === 'live' ? '站点尚未生成采集快照或暂时无法读取。可以切换至演示或实源静态快照。' : '无法读取该快照，请重试。';
    state.error = state.dataMode === mode && state.data ? '本次刷新失败，继续显示上一次读到的数据。' : hint;
  } finally {
    if (run === state.seq) {
      state.pending = false;
      $('#reload-button').removeAttribute('aria-busy');
      render();
    }
  }
}

selectMode.addEventListener('change', () => {
  state.mode = selectMode.value;
  state.range = state.mode === 'sample' ? 0 : 24;
  $('#period').value = String(state.range);
  state.selected = null; state.groups = []; state.limit = 125;
  state.category = 'all'; state.search = ''; state.oldest = false;
  $('#search').value = '';
  $('#sort-button').setAttribute('aria-pressed', 'false');
  $('#sort-button').textContent = '最新优先';
  atlas.reset(); loadMode();
});
$('#reload-button').addEventListener('click', loadMode);
$('#sources-link').addEventListener('click', () => { $('#source-panel').open = true; });
$('#feature-link').addEventListener('click', () => {
  atlas.setSpin(false);
  $('#detail').setAttribute('tabindex', '-1');
  $('#detail').focus({ preventScroll: true });
});
$('#search').addEventListener('input', event => { state.search = event.currentTarget.value; state.limit = 125; state.groups = []; render(); });
$('#period').addEventListener('change', event => { state.range = Number(event.currentTarget.value); state.limit = 125; state.groups = []; render(); });
$('#sort-button').addEventListener('click', event => {
  state.oldest = !state.oldest;
  const button = event.currentTarget;
  button.setAttribute('aria-pressed', String(state.oldest));
  button.textContent = state.oldest ? '最早优先' : '最新优先';
  render();
});
$('#export-button').addEventListener('click', () => {
  if (!state.shown.length) return;
  const url = URL.createObjectURL(new Blob([csvText(state.shown)], { type: 'text/csv;charset=utf-8' }));
  const download = elem('a');
  download.href = url; download.download = 'earth-dispatch-' + state.mode + '.csv';
  document.body.append(download); download.click(); download.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.mode === 'live' && !state.pending) loadMode();
});
setInterval(() => {
  if (!document.hidden && state.mode === 'live' && !state.pending) loadMode();
}, 60_000);
// Some browsers restore form controls after back/forward navigation, even when
// the page itself was rebuilt. Never display a demo as a real-source snapshot.
globalThis.addEventListener?.('pageshow', () => {
  requestAnimationFrame(() => {
    selectMode.value = state.mode;
    $('#period').value = String(state.range);
    $('#search').value = state.search;
  });
});
$('#period').value = String(state.range);
loadMode();
