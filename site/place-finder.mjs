import { languages, locale, t } from './i18n.mjs';
import { listPlaces } from './place-data.mjs';

const placeNorm = (text) => text.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().trim().replace(/\s+/g,' ');
let placeIndex;
export const placeName = (row,lang=locale) => row[6][languages.indexOf(lang)] || row[0];
export function findPlaces(query,lang=locale) {
  const full=placeNorm(query);
  const [key,...parts]=full.split(/\s*[,،·]\s*/u);
  const qualifiers=parts.filter(Boolean);
  // Latin prefixes need two characters; a CJK first character is meaningful.
  if(!key || (key.length===1 && /[a-z0-9]/.test(key))) return [];
  placeIndex??=listPlaces().map(row=>[
    row, [row[0],...Object.values(row[6])].map(placeNorm),
    [row[5],row[4]].filter(Boolean).map(placeNorm),
  ]);
  const hits=[];
  for(const [row,names,areas] of placeIndex) {
    // A localized name may itself contain a comma, e.g. Washington, D.C.
    const exactName=qualifiers.length && names.includes(full);
    if(!exactName && !qualifiers.every(q=>areas.some(area=>area.startsWith(q))))continue;
    let match=exactName?0:99;
    for(const name of names) {
      if(name===key)match=0;
      else if(match>1 && name.startsWith(key))match=1;
      else if(match>2 && key.length>=2 && name.includes(key))match=2;
    }
    if(match<99) hits.push([row, match, placeNorm(placeName(row,lang))===key ? 0 : 1]);
  }
  return hits.sort((a,b)=>a[1]-b[1]||a[2]-b[2]||a[0][3]-b[0][3]).slice(0,7).map(a=>a[0]);
}

export class PlaceFinder {
  constructor(select, clear) {
    this.root=document.querySelector('#place-finder');
    this.input=document.querySelector('#place-search');
    this.results=document.querySelector('#place-results');
    this.clear=document.querySelector('#place-clear');
    this.live=document.querySelector('#place-feedback');
    this.select=select;this.clearPin=clear;this.rows=[];this.active=-1;this.shown=false;this.open=false;
    this.input.addEventListener('focus',()=> { if(this.input.value && !this.selected) this.render(); });
    this.input.addEventListener('input',()=> {
      if(this.input.value!==this.selected) {this.selected=null;this.selectedRow=null;this.clearPin();}
      this.render();
    });
    this.input.addEventListener('keydown',e=>{
      if(e.isComposing || e.keyCode===229)return;
      if(e.key==='Escape') { if(this.open){e.preventDefault();e.stopPropagation();this.close();} }
      else if(e.key==='ArrowDown'||e.key==='ArrowUp') {
        if(!this.open)this.render();
        if(this.rows.length) {
          e.preventDefault();
          const step=e.key==='ArrowDown'?1:-1;
          this.active=this.active<0?(step>0?0:this.rows.length-1):(this.active+step+this.rows.length)%this.rows.length;
          this.updateActive();
        }
      } else if(e.key==='Enter') {
        e.preventDefault();
        if(!this.open)this.render();
        if(this.rows.length)this.choose(this.active<0?0:this.active);
      } else if(e.key==='Tab') this.close();
    });
    this.clear.addEventListener('click',()=> {
      this.input.value='';this.selected=null;this.selectedRow=null;this.clearPin();this.close();this.input.focus();
    });
    this.root.addEventListener('focusout',e=>{
      if(e.relatedTarget&&!this.root.contains(e.relatedTarget)) this.close();
    });
    document.querySelector('#world-map').addEventListener('pointerdown',()=>this.close());
  }
  setVisible(shown) {
    this.shown=shown;this.root.hidden=!shown;
    if(!shown)this.close();
  }
  localize() {
    if(this.selectedRow) this.input.value=this.selected=placeName(this.selectedRow);
    if(this.open)this.render();
  }
  clearPosition() {
    if(this.selected) {this.selected=null;this.selectedRow=null;this.input.value='';this.close();}
  }
  updateActive() {
    for(const [i,node] of Array.from(this.results.children).entries()) node.setAttribute('aria-selected',String(i===this.active));
    if(this.active<0)this.input.removeAttribute('aria-activedescendant');
    else this.input.setAttribute('aria-activedescendant','place-option-'+this.active);
  }
  close() {
    this.open=false;this.rows=[];this.active=-1;
    this.results.hidden=true;this.live.hidden=true;
    this.input.setAttribute('aria-expanded','false');this.input.removeAttribute('aria-activedescendant');
    this.clear.hidden=!this.input.value;
  }
  render() {
    this.close();
    if(!this.shown||!String(this.input.value).trim())return;
    this.rows=findPlaces(this.input.value);
    this.results.replaceChildren();
    for(const [i,row] of this.rows.entries()) {
      const result=document.createElement('div');result.id='place-option-'+i;result.setAttribute('role','option');
      const title=document.createElement('strong'), area=document.createElement('small');
      title.textContent=placeName(row);title.setAttribute('dir','auto');
      area.textContent=[row[5],row[4]].filter(Boolean).join(' · ');area.setAttribute('dir','auto');
      result.append(title,area);
      result.addEventListener('pointerdown',e=>e.preventDefault());
      result.addEventListener('click',()=>this.choose(i));
      this.results.append(result);
    }
    this.open=true;
    this.live.hidden=Boolean(this.rows.length);
    this.live.textContent=t('未找到离线城市');
    this.results.hidden=!this.rows.length;
    this.input.setAttribute('aria-expanded','true');
    this.updateActive();
  }
  choose(i) {
    const row=this.rows[i];
    if(!row)return;
    this.selectedRow=row;this.input.value=this.selected=placeName(row);
    this.close();
    this.select(row);
  }
}
