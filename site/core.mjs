import { locale, t } from './i18n.mjs';

export const categories = {
  all: "全部主题", quake: "地震", science: "科技", climate: "气候",
  travel: "交通", civic: "公共事务", news: "其他新闻", nature: "自然事件",
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function safeLink(value) {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}

export function project(lon, lat) {
  if (typeof lon !== 'number' || typeof lat !== 'number' || !Number.isFinite(lon) ||
      !Number.isFinite(lat) || lon < -180 || lon > 180 || lat < -90 || lat > 90) return null;
  return [(lon + 180) / .36, (90 - lat) / .36];
}

export function markerPoint(event) {
  const loc = event.location;
  return loc?.precision === 'point' ? project(loc.lon, loc.lat) : null;
}

const time = value => (typeof value === 'string' ? Date.parse(value) : NaN);
export function dateBasis(event) {
  for (const [key, label] of [['occurred_at', '发生'], ['published_at', '发布'], ['observed_at', '来源观测'], ['first_seen_at', '首次收录']]) {
    if (Number.isFinite(time(event[key]))) return { value: event[key], label, ms: time(event[key]), dateOnly: key === 'observed_at' };
  }
  return { value: null, label: '时间未核', ms: null };
}

export function displayTime(value, full = false) {
  if (!Number.isFinite(time(value))) return t('未提供');
  return new Intl.DateTimeFormat(locale, {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    ...(full ? { year: 'numeric', timeZoneName: 'short' } : {}),
  }).format(new Date(value));
}

export function filterEvents(events, opts) {
  const { category = 'all', hours = 24, search = '', oldest = false, reference = Date.now() } = opts;
  const terms = search.trim().normalize('NFKC').toLowerCase().slice(0, 120).split(/\s+/).filter(Boolean);
  return events.filter(event => {
    if (category !== 'all' && event.category !== category) return false;
    const record = dateBasis(event);
    if (hours && (record.ms === null || record.ms < reference - hours * 3600000 || record.ms > reference + 600000)) return false;
    const bag = [event.title, event.summary, event.aliases, event.location?.label, event.location?.country,
                 ...(event.reports ?? []).map(report => report.source)].join(' ').normalize('NFKC').toLowerCase();
    return terms.every(term => bag.includes(term));
  }).sort((a, b) => {
    const x = dateBasis(a).ms;
    const y = dateBasis(b).ms;
    if (x === null && y !== null) return 1;
    if (y === null && x !== null) return -1;
    return ((x ?? 0) - (y ?? 0)) * (oldest ? 1 : -1) || a.id.localeCompare(b.id);
  });
}

export function sourceHealth(record, reference = Date.now()) {
  const watched = time(record.last_success_at);
  if (record.status === 'error') return { label: Number.isFinite(watched) ? '连接异常 · 保留旧数据' : '未成功连接', bad: true };
  if (!Number.isFinite(watched)) return { label: '没有成功记录', bad: true };
  const overdue = reference - watched > (Number(record.stale_after_minutes) || 75) * 60000;
  return overdue ? { label: '数据已过期', bad: true } : { label: '最近读取正常', bad: false };
}

export function cluster(events, scale = 1, maximum = 10) {
  const buckets = new Map();
  const cell = 34 / clamp(scale, 1, maximum);
  for (const event of events) {
    const location = markerPoint(event);
    if (!location) continue;
    const [x, y] = location;
    const key = Math.floor(x / cell) + ':' + Math.floor(y / cell);
    const bucket = buckets.get(key) || { count: 0, totalX: 0, totalY: 0, items: [] };
    bucket.count += 1; bucket.totalX += x; bucket.totalY += y;
    bucket.items.push(event);
    buckets.set(key, bucket);
  }
  return Array.from(buckets.values(), ({ totalX, totalY, items, count }) => ({ x: totalX / count, y: totalY / count, items }));
}

export function sanitizeSnapshot(raw) {
  if (raw === null || typeof raw !== 'object' || raw.schema_version !== 1 ||
      !Array.isArray(raw.events) || !Array.isArray(raw.sources) || !Number.isFinite(time(raw.generated_at))) {
    throw new Error('快照格式或版本不受支持');
  }
  const ids = new Set();
  const events = [];
  for (const item of raw.events.slice(0, 5000)) {
    if (!item || typeof item.id !== 'string' || !item.id || typeof item.title !== 'string' || ids.has(item.id)) continue;
    const reports = Array.isArray(item.reports) ? item.reports.filter(x => x && typeof x.source === 'string').slice(0, 20) : [];
    const original = item.location;
    const precision = original && ['point', 'area', 'country', 'unknown'].includes(original.precision) &&
      (original.precision !== 'point' || markerPoint(item)) ? original : { precision: 'unknown', label: '地点待确认' };
    events.push({ ...item, reports, location: precision, category: Object.hasOwn(categories, item.category) && item.category !== 'all' ? item.category : 'news' });
    ids.add(item.id);
  }
  return { ...raw, events, sources: raw.sources.filter(s => s && typeof s.label === 'string').slice(0, 100) };
}

export function geoJsonText(rows, mode) {
  const features = rows.map(event => {
    const loc = event.location;
    const links = event.reports.map(report => safeLink(report.url)).filter(Boolean);
    return {
      type: 'Feature', id: event.id,
      geometry: markerPoint(event) ? { type: 'Point', coordinates: [loc.lon, loc.lat] } : null,
      properties: {
        mode, title: event.title, category: event.category, location: loc?.label ?? null,
        precision: loc?.precision ?? 'unknown', occurred_at: event.occurred_at ?? null,
        published_at: event.published_at ?? null, observed_at: event.observed_at ?? null,
        first_seen_at: event.first_seen_at ?? null,
        sources: event.reports.map(report => report.source).join(' / '),
        url: links[0] ?? null,
      },
    };
  });
  return JSON.stringify({ type: 'FeatureCollection', features }, null, 2);
}

export function csvText(rows) {
  // Protect spreadsheet users from formula interpretation in source-provided strings.
  function field(value) {
    const s = String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
    const guarded = /^[\s\uFEFF]*[=+\-@]/u.test(s) ? "'" + s : s;
    return '"' + guarded.replace(/"/g, '""') + '"';
  }
  return '\uFEFF' + [
    ['事件', '类别', '地点', '定位精度', '发生时间', '发布时间', '最近观测日期 UTC', '首次收录', '来源', '作者', '原文'].map(t),
    ...rows.map(e => [e.title, t(categories[e.category]), e.location?.label, e.location?.precision,
                       e.occurred_at, e.published_at,
                       e.id.startsWith('eonet:') && Number.isFinite(time(e.observed_at))
                         ? e.observed_at.slice(0, 10) : '',
                       e.first_seen_at,
                       e.reports.map(r => r.source).join(' / '),
                       e.reports.map(r => r.author).filter(Boolean).join(' / '),
                       e.reports.map(r => safeLink(r.url)).filter(Boolean).join(' / ')]),
  ].map(r => r.map(field).join(',')).join('\r\n') + '\r\n';
}
