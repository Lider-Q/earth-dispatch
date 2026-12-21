import { cluster, markerPoint } from './core.mjs';

const NS = 'http://www.w3.org/2000/svg';
const bound = (v, start, end) => Math.min(end, Math.max(start, v));

function svgNode(tag, props, text = null) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(props)) node.setAttribute(name, value);
  if (text !== null) node.textContent = text;
  return node;
}

export class AtlasMap {
  constructor(onPoint, onGroup) {
    this.svg = document.querySelector('#world-map');
    this.camera = document.querySelector('#map-camera');
    this.layer = document.querySelector('#map-markers');
    this.land = document.querySelector('#map-land');
    this.scale = 1; this.tx = 0; this.ty = 0; this.events = []; this.id = null; this.pointer = null;
    this.onPoint = onPoint; this.onGroup = onGroup;
    document.querySelector('#zoom-in').addEventListener('click', () => this.zoom(this.scale * 1.45));
    document.querySelector('#zoom-out').addEventListener('click', () => this.zoom(this.scale / 1.45));
    document.querySelector('#zoom-reset').addEventListener('click', () => this.reset());
    this.svg.addEventListener('pointerdown', e => this.start(e));
    this.svg.addEventListener('pointermove', e => this.move(e));
    this.svg.addEventListener('pointerup', e => this.stop(e));
    this.svg.addEventListener('pointercancel', e => this.stop(e));
    this.svg.addEventListener('keydown', e => {
      if (e.target !== this.svg) return;
      const deltas = { ArrowLeft: [45, 0], ArrowRight: [-45, 0], ArrowUp: [0, 45], ArrowDown: [0, -45] };
      if (Object.hasOwn(deltas,e.key)) {
        e.preventDefault();
        this.apply(this.scale, this.tx + deltas[e.key][0], this.ty + deltas[e.key][1], false);
      } else if (e.key === '+' || e.key === '-') {
        e.preventDefault(); this.zoom(e.key === '+' ? this.scale * 1.45 : this.scale / 1.45);
      }
    });
    this.svg.setAttribute('tabindex', '0');
  }

  async renderLand() {
    let paths = globalThis.__EARTH_OFFLINE_BUNDLE__?.land;
    if (!paths) {
      const res = await fetch('./assets/land.json', { credentials: 'omit' });
      if (!res.ok) throw new Error('无法读取底图');
      paths = await res.json();
    }
    for (const [name, path] of Object.entries(paths)) {
      if (!/^[MLZ\d.,\- ]+$/u.test(path)) continue;
      this.land.append(svgNode('path', { d: path, class: 'land', 'data-region': name }));
      this.land.append(svgNode('path', { d: path, class: 'land-detail' }));
    }
  }

  toMap(clientX, clientY) {
    const screen = this.svg.getScreenCTM();
    if (!screen) return new DOMPoint(0, 0);
    return new DOMPoint(clientX, clientY).matrixTransform(screen.inverse());
  }

  start(e) {
    if (this.scale === 1 || e.button !== 0 || e.target.closest?.('.marker')) return;
    this.pointer = { at: this.toMap(e.clientX, e.clientY), id: e.pointerId, tx: this.tx, ty: this.ty };
    this.svg.setPointerCapture(e.pointerId);
    this.svg.classList.add('dragging');
  }

  move(e) {
    if (this.pointer?.id !== e.pointerId) return;
    const here = this.toMap(e.clientX, e.clientY);
    const { at, tx, ty } = this.pointer;
    this.apply(this.scale, tx + here.x - at.x, ty + here.y - at.y, false);
  }

  stop(e) {
    if (this.pointer?.id !== e.pointerId) return;
    this.pointer = null;
    this.svg.classList.remove('dragging');
  }

  apply(scale, tx, ty, redraw = true) {
    this.scale = bound(scale, 1, 8);
    this.tx = bound(tx, 1000 - this.scale * 1000, 0);
    this.ty = bound(ty, 500 - this.scale * 500, 0);
    this.camera.setAttribute('transform', 'translate(' + this.tx + ' ' + this.ty + ') scale(' + this.scale + ')');
    this.svg.classList.toggle('zoomed', this.scale > 1);
    if (redraw) this.drawPoints();
  }

  zoom(scale, x = 500, y = 250) {
    scale = bound(scale, 1, 8);
    const gx = (x - this.tx) / this.scale;
    const gy = (y - this.ty) / this.scale;
    this.apply(scale, x - gx * scale, y - gy * scale);
  }

  reset() { this.apply(1, 0, 0); }

  reveal(event) {
    if (!event || this.scale <= 1) return;
    const xy = markerPoint(event);
    if (!xy) return;
    const [x, y] = xy;
    const sx = x * this.scale + this.tx;
    const sy = y * this.scale + this.ty;
    if (sx < 65 || sx > 935 || sy < 50 || sy > 450)
      this.apply(this.scale, 500 - x * this.scale, 250 - y * this.scale, false);
  }
  setEvents(events, activeId) { this.events = events; this.id = activeId; this.drawPoints(); }

  drawPoints() {
    const focus = this.layer.contains(document.activeElement) ? document.activeElement?.getAttribute('data-focus-id') : null;
    const groups = cluster(this.events, this.scale);
    const fragment = document.createDocumentFragment();
    for (const group of groups) {
      const multi = group.items.length > 1;
      const single = group.items[0];
      const active = group.items.some(item => item.id === this.id);
      const focusId = multi ? 'group-' + single.id : single.id;
      const marker = svgNode('g', {
        class: 'marker ' + (multi ? 'multi' : single.category),
        tabindex: 0, role: 'button', 'data-focus-id': focusId,
        'aria-label': multi ? group.items.length + ' 个事件，展开' : single.title,
        transform: 'translate(' + group.x + ' ' + group.y + ') scale(' + (1 / this.scale) + ')',
      });
      marker.append(svgNode('title', {}, multi ? group.items.map(e => e.title).slice(0, 4).join(' / ') : single.title));
      marker.append(svgNode('circle', { r: 14, fill: 'transparent' }));
      marker.append(svgNode('circle', { r: active ? 12 : 9, class: 'marker-halo' }));
      if (multi) {
        marker.append(svgNode('circle', { r: 10, class: 'cluster-ring' }));
        marker.append(svgNode('text', { x: 0, y: 0, class: 'cluster-text' }, String(group.items.length)));
      } else {
        marker.append(svgNode('circle', { r: active ? 5.8 : 5, class: 'marker-dot' }));
      }
      if (active) marker.append(svgNode('circle', { r: 11.7, class: 'marker-ring' }));
      const activate = () => {
        if (multi) {
          if (this.scale < 7.9) this.zoom(this.scale * 1.7, group.x * this.scale + this.tx, group.y * this.scale + this.ty);
          this.onGroup(group.items);
        } else this.onPoint(single.id);
      };
      marker.addEventListener('click', activate);
      marker.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
      });
      fragment.append(marker);
    }
    this.layer.replaceChildren(fragment);
    if (focus) {
      const replacement = Array.from(this.layer.children).find(node => node.getAttribute('data-focus-id') === focus);
      if (replacement) replacement.focus({ preventScroll: true });
    }
  }
}
