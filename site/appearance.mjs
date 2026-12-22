import { t, locale } from './i18n.mjs';

export const appearanceKey = 'earth-dispatch.appearance';
export const rotationSpeeds = [0, 0.4, 1, 2, 4];
// Swatches preview the accent; the background is tuned independently.
export const palettes = {
  midnight: ['深海蓝', '#a0d4ff', '#10213a'],
  aurora: ['极光绿', '#74efd0', '#133e35'],
  lavender: ['暮光紫', '#d0b2ff', '#38234e'],
  ember: ['余烬橙', '#ffc27f', '#4c2a19'],
  rose: ['玫瑰红', '#ffa8c7', '#492237'],
  glacier: ['冰川青', '#8feaff', '#15414d'],
  olive: ['苔原绿', '#d0e698', '#343e20'],
  graphite: ['石墨灰', '#d9e2ef', '#303641'],
};
const defaults = { speed:1, theme:'midnight', accent:palettes.midnight[1], backdrop:palettes.midnight[2] };
const hexColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const rgb = color => [1,3,5].map(i => parseInt(color.slice(i, i + 2), 16));
const toHex = channels => '#'+channels.map(c => Math.round(c).toString(16).padStart(2, '0')).join('');
const blend = (color, base, pct) => {
  const other = rgb(base);
  return toHex(rgb(color).map((c,i) => other[i] + (c - other[i]) * pct));
};
function luminance(color) {
  return rgb(color).map(v => v/255).map(v => v <= .04045 ? v/12.92 : ((v + .055)/1.055)**2.4)
    .reduce((v,p,i) => v + p*[.2126,.7152,.0722][i],0);
}
export function contrastRatio(a,b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x,y) + .05)/(Math.min(x,y) + .05);
}
export function accessibleAccent(color) {
  // #485566 is at least as luminous as every themed surface under accent text.
  // Only lighten if required; never use an arbitrary picked color for text.
  for (let share=1; share>=.05; share-=.05) {
    const candidate = blend(color, '#ffffff', share);
    if (contrastRatio(candidate,'#485566') >= 4.5) return candidate;
  }
  return '#ffffff';
}
export function themeColors(accent, backdrop) {
  const channels = rgb(backdrop);
  const factor = Math.min(1, 82 / Math.max(...channels));
  const tuned = toHex(channels.map(c => c * factor));
  const ink = accessibleAccent(accent);
  return {
    accent:ink, backdrop:blend(tuned,'#070b12',.59), middle:blend(tuned,'#080e16',.28),
    base:blend(tuned,'#050912',.15), card:blend(tuned,'#0d1420',.44),
    'card-edge':blend(tuned,'#2c3e50',.25), select:blend(accent,'#111922',.19), orbit:ink+'48',
  };
}
export function readAppearance(storage = null) {
  let saved = {};
  try { saved = JSON.parse((storage ?? globalThis.localStorage)?.getItem(appearanceKey) || '{}') ?? {}; }
  catch { /* Local files and private browsers may disallow storage. */ }
  const speed = rotationSpeeds.includes(saved.speed) ? saved.speed : defaults.speed;
  if (saved.theme === 'custom' && hexColor(saved.accent) && hexColor(saved.backdrop)) {
    return {speed, theme:'custom', accent:saved.accent, backdrop:saved.backdrop};
  }
  const theme = Object.hasOwn(palettes, saved.theme) ? saved.theme : defaults.theme;
  return {speed, theme, accent:palettes[theme][1], backdrop:palettes[theme][2]};
}
export function setupAppearance(doc, atlas, initial) {
  const find = id => doc.querySelector('#'+id), root = doc.querySelector('html');
  const disclosure = find('appearance'), toggle = find('appearance-toggle'), speed = find('rotation-speed');
  const accent = find('accent-color'), backdrop = find('backdrop-color'), tray = find('palette-options');
  let prefs = initial;
  const swatches = Object.entries(palettes).map(([id,[key,color]]) => {
    const button = doc.createElement('button');
    button.setAttribute('type','button');
    button.setAttribute('class','palette-swatch');
    button.setAttribute('data-palette',id);
    button.style?.setProperty('--swatch',color);
    button.addEventListener('click', () => update({ theme:id, accent:color, backdrop:palettes[id][2] }));
    tray.append(button);
    return {id,key,button};
  });
  const set = (prop,value) => root.style?.setProperty(prop,value);
  const localize = () => {
    disclosure.setAttribute('dir',locale === 'ar' ? 'rtl' : 'ltr');
    find('palette-current').textContent = t(palettes[prefs.theme]?.[0] ?? '自定义配色');
    for (const {id,key,button} of swatches) {
      button.setAttribute('title', t(key));
      button.setAttribute('aria-label', t(key));
      button.setAttribute('aria-pressed', String(id === prefs.theme));
    }
  };
  const paint = () => {
    root.setAttribute('data-theme',prefs.theme);
    speed.value = String(prefs.speed); accent.value = prefs.accent; backdrop.value = prefs.backdrop;
    for (const [prop,value] of Object.entries(themeColors(prefs.accent,prefs.backdrop))) set('--theme-'+prop,value);
    localize();
  };
  function update(values, play = false) {
    prefs = {...prefs,...values};
    if (play) atlas.setRotationSpeed(prefs.speed);
    paint();
    try { globalThis.localStorage?.setItem(appearanceKey, JSON.stringify(prefs)); }
    catch { /* Changes still apply for this visit. */ }
  }
  function changeColor(input, prop) {
    if (hexColor(input.value)) update({ theme:'custom', [prop]:input.value });
  }
  for (const event of ['input','change']) {
    accent.addEventListener(event,() => changeColor(accent,'accent'));
    backdrop.addEventListener(event,() => changeColor(backdrop,'backdrop'));
  }
  speed.addEventListener('change',() => {
    if (rotationSpeeds.includes(Number(speed.value))) update({speed:Number(speed.value)},true);
  });
  find('appearance-reset').addEventListener('click',() => update(defaults,true));
  atlas.spin.addEventListener('click',() => {
    if (prefs.speed === 0 && !atlas.reduced.matches) update({speed:1},true);
    else atlas.setSpin(!atlas.auto);
  });
  const close = () => { disclosure.removeAttribute('open'); toggle.focus(); };
  find('appearance-close').addEventListener('click',close);
  disclosure.addEventListener('keydown',event => { if (event.key === 'Escape') { event.preventDefault(); close(); } });
  paint();
  return {localize};
}
