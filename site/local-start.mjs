/** Assets late in the portable file are allowed to finish parsing behind the first view. */
export async function packagedAsset(id,doc=document){
  const find=()=>doc.getElementById?.(id)??null;
  const node=find();
  if(node||!globalThis.__EARTH_OFFLINE_BUNDLE__||doc.readyState!=='loading')return node;
  await new Promise(resolve=>doc.addEventListener('DOMContentLoaded',resolve,{once:true}));
  return find();
}

/** Start optional presentation work after a browser has had its first paint opportunity. */
export function afterFirstPaint(callback){
  if(typeof requestAnimationFrame!=='function'){callback();return;}
  requestAnimationFrame(()=>requestAnimationFrame(callback));
}
