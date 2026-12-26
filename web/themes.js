const maps=[
 ['孤岛','THE ISLAND'],
 ['焦土','SCORCHED EARTH','#f6ebd9','#fffaf0','#452416','#805737','#e7ceaa','#974216','#ffe0b3','#be5016','50%'],
];
let currentMap=0;
maps.forEach((r,i)=>$('map').add(new Option('◈  '+r[0],i)));
function pick(i){
 if(i===2){showLook(draft||savedLook);return}
 document.body.removeAttribute('data-custom');document.body.classList.remove('photo');
 currentMap=i;const m=maps[i];$('map').value=i;
 document.body.dataset.scene=i;
 document.body.classList.toggle('themed',i!==0);

 const keys=['bg','paper','ink','muted','edge','accent','spark','heavy','pos'];
 for(const [k,key] of keys.entries())document.body.style.setProperty('--'+key,m[k+2]||'');
 document.querySelector('.kicker').innerHTML='<span></span>ARK: SURVIVAL ASCENDED　 /　'+m[1];
 $('tune').hidden=true;
}

let savedLook=null,draft=null,previousLook=0,loadTicket=0;
const designKey='ark-map-3-v090';
const originalLook=(base)=>({base,photo:'',surface:maps[base][2]||'#f2f5f4',highlight:maps[base][7]||'#087968',spanX:70,focusY:42,shade:12});
$('map').add(new Option('✦  自定义','2'));
maps.forEach((r,i)=>$('baseArt').add(new Option(r[0],i)));
function lum(c){
 const a=c.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 return a[0]*.2126+a[1]*.7152+a[2]*.0722
}
function showLook(o){
 if(!o)return;
 pick(o.base);$('tune').hidden=!!draft;currentMap=2;$('map').value='2';
 const b=document.body, dark=lum(o.surface)<.19;
 b.dataset.custom='1';b.classList.add('themed');b.classList.toggle('photo',!!o.photo);
 const mix=(x,y,p)=>'color-mix(in srgb,'+x+' '+p+'%,'+y+')';
 const ink=dark?'#fff':'#101621',paper=mix('#fff',o.surface,dark?6:55);
 const accent=(lum(o.highlight)+.05)/(lum(o.surface)+.05);
 const a=(accent>=3||accent<=.33)?o.highlight:mix(ink,o.highlight,65);
 const colors={bg:o.surface,paper,ink,muted:mix(ink,o.surface,74),edge:mix(ink,o.surface,18),accent:a,spark:a,chosen:o.highlight,buttonInk:lum(o.highlight)>.185?'#07101b':'#fff',spanX:(o.spanX||70)+'%',focusY:o.focusY+'%',shade:o.shade/100};
 for(const [k,v] of Object.entries(colors))b.style.setProperty('--'+k,v);
 if(o.photo!==showLook.last){b.style.setProperty('--wall',o.photo?'url("'+o.photo+'")':'none');showLook.last=o.photo}
 document.querySelector('.kicker').innerHTML='<span></span>ARK: SURVIVAL ASCENDED';
}
function redrawLook(){
 for(const k of ['surface','highlight','spanX','focusY','shade'])$(k).value=draft[k];
 $('baseArt').value=draft.base;$('baseArt').disabled=!!draft.photo;
 $('originalArt').disabled=!draft.photo;$('spanX').disabled=!draft.photo;$('focusY').disabled=!draft.photo;$('shade').disabled=!draft.photo;
 showLook(draft);
}
function startLook(){
 if(draft)return;
 previousLook=currentMap;draft={...(savedLook||originalLook(currentMap))};
 $('miniBtn').disabled=true;$('designer').hidden=false;$('fileInfo').textContent=tr('PNG、JPG、WebP · 不超过 12 MB · 仅保存在本机');redrawLook()
}
function endLook(i){
 ++loadTicket;draft=null;$('designer').hidden=true;updateMini(sim||actual);$('wallFile').value='';$('keepLook').disabled=false;pick(i)
}
$('map').onchange=e=>{
 const i=+e.target.value;
 if(i!==2||savedLook)rememberMap(i);
 if(i===2){if(savedLook)showLook(savedLook);else startLook()}
 else endLook(i);
};
$('tune').onclick=()=>draft?endLook(previousLook):startLook();
$('undoLook').onclick=()=>endLook(previousLook);
$('baseArt').onchange=e=>{draft.base=+e.target.value;redrawLook()};
for(const k of ['surface','highlight','spanX','focusY','shade'])$(k).oninput=e=>{draft[k]=e.target.value;showLook(draft)};
$('originalArt').onclick=()=>{++loadTicket;draft.photo='';$('wallFile').value='';$('fileInfo').textContent=tr('已切回内置背景');$('keepLook').disabled=false;redrawLook()};
$('wallFile').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 const n=++loadTicket;$('keepLook').disabled=true;
 try{
  if(!/^image[/](png|jpeg|webp)$/.test(file.type)||file.size>12*1024**2)throw Error();
  const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file)});
  const im=new Image();im.src=data;await im.decode();
  if(n!==loadTicket)return;
  draft.photo=data;$('fileInfo').textContent=im.width+' × '+im.height+'　·　'+tr('图片仅保存在本机');redrawLook()
 }catch{if(n===loadTicket)$('fileInfo').textContent=tr('无法读取，请选 12 MB 以内的 PNG、JPG 或 WebP 图片')}
 finally{if(n===loadTicket)$('keepLook').disabled=false;e.target.value=''}
};
async function storeLook(value){
 if(location.protocol!=='file:'){
  const res=await fetch('/appearance',{method:value?'POST':'GET',headers:{'X-ARK-Page':token,'Content-Type':'application/json'},body:value?JSON.stringify(value):undefined});
  if(!res.ok)throw Error('storage');
  return res.json();
 }
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(designKey,1);
  req.onupgradeneeded=()=>req.result.createObjectStore('themes');
  req.onerror=req.onblocked=()=>reject(Error('storage'));
  req.onsuccess=()=>{
   const db=req.result,tx=db.transaction('themes',value?'readwrite':'readonly'),t=tx.objectStore('themes');
   const r=value?t.put(value,'custom'):t.get('custom');
   tx.oncomplete=()=>{db.close();resolve(r.result)};tx.onabort=()=>{db.close();reject(Error('save'))}
  }
 })
}
$('keepLook').onclick=async()=>{
 const o={...draft},ticket=++loadTicket;$('keepLook').disabled=true;
 try{
  await storeLook(o);savedLook=o;if(ticket===loadTicket){endLook(2);rememberMap(2)}
 }catch{if(ticket===loadTicket){$('fileInfo').textContent=tr('本机存储不可用，可继续预览。');$('keepLook').disabled=false}}
};
function rememberMap(i){
 if(location.protocol==='file:'){try{localStorage.setItem(designKey,String(i))}catch{}}
 else send('theme-'+i);
}
function localizeTheme(){
 for(const e of [$('map'),$('baseArt')]){
  maps.forEach((r,i)=>e.options[i].textContent='◈  '+tr(r[0]));
 }
 $('map').options[2].textContent='✦  '+tr('自定义');
}
pick(0);localizeTheme();
let lastMap=0;if(location.protocol==='file:')try{lastMap=Number(localStorage.getItem(designKey))}catch{};if(maps[lastMap])pick(lastMap);
$('map').disabled=true;
storeLook().then(data=>{
 const o=location.protocol==='file:'?data:data.custom;
 if(location.protocol!=='file:'){lastMap=data.map;if(!draft&&!loadTicket&&maps[lastMap])pick(lastMap)}
 if(o&&maps[o.base]&&[o.surface,o.highlight].every(s=>/^#[0-9a-f]{6}$/i.test(s))&&(!o.photo||/^data:image[/](jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(o.photo))){
  savedLook=o;if(!draft&&!loadTicket&&currentMap===0&&lastMap===2)showLook(o)
 }
}).catch(()=>{}).finally(()=>{$('map').disabled=false});
