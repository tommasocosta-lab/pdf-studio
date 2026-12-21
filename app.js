import * as pdfjs from './vendor/pdfjs/pdf.min.mjs';
import {parsePages,quadFromRect,bounds,annotation,movePage,rgbArray,findMatches} from './pdf-tools.js';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdfjs/pdf.worker.min.mjs',import.meta.url).href;
const lib=globalThis.PDFLib;
const {PDFDocument,PDFName,PDFRef,rgb,degrees,StandardFonts,PDFTextField,PDFCheckBox,PDFRadioGroup,PDFDropdown,PDFOptionList}=lib;
const $=id=>document.getElementById(id);
const assets=new URL('./vendor/pdfjs/',import.meta.url);
const readerOptions={cMapUrl:new URL('cmaps/',assets).href,cMapPacked:true,standardFontDataUrl:new URL('standard_fonts/',assets).href,wasmUrl:new URL('wasm/',assets).href,iccUrl:new URL('iccs/',assets).href,isEvalSupported:false,enableXfa:false,useSystemFonts:true};
let bytes=null,reader=null,filename='',index=0,zoom=1,viewport=null,layer=null,mode='read',busy=false,dirty=false,readOnly=false;
let savedBytes=null,history=[],future=[],searchResults=[],matchIndex=-1,searchQuery='',signature=null,insertMode='insert',start=null,entry=null,formState=null,thumbGeneration=0;
const MAX_HISTORY=30,MAX_HISTORY_BYTES=128*1024*1024,KEY='pdf-studio-signature-v1';
const status=t=>{$('status').textContent=t};
function report(e){console.error(e);status('Errore: '+(e?.message||e))}
function state(){
  $('filename').textContent=filename?filename+(dirty?' • modificato':''):'Nessun documento aperto';
  document.querySelectorAll('[data-doc]').forEach(x=>x.disabled=!reader||busy);
  document.querySelectorAll('[data-edit]').forEach(x=>x.disabled=!reader||readOnly||busy);
  for(const id of ['highlight','underline','area','text','comment'])$(id).disabled=!reader||readOnly||busy;
  $('prev').disabled=!reader||busy||index===0;$('next').disabled=!reader||busy||index===reader.numPages-1;
  $('undo').disabled=busy||!history.length;$('redo').disabled=busy||!future.length;
  $('left').disabled=!reader||busy||readOnly||index===0;$('right').disabled=!reader||busy||readOnly||index===reader.numPages-1;
  $('remove').disabled=!reader||busy||readOnly||reader.numPages<=1;$('sign').disabled=!reader||busy||readOnly||!signature;
  $('forgetSign').disabled=!signature;$('open').disabled=busy;$('welcomeOpen').disabled=busy;
  $('findPrev').disabled=$('findNext').disabled=busy||!searchResults.length;
  $('zoom').textContent=Math.round(zoom*100)+'%';
}
async function run(fn){if(busy)return;busy=true;state();try{await fn()}catch(e){report(e)}finally{busy=false;state()}}
const bind=(id,fn)=>$(id).addEventListener('click',()=>run(fn));
function loadReader(data,password){const task=pdfjs.getDocument({...readerOptions,data:data.slice(),password});task.onPassword=(update,reason)=>{const v=prompt(reason===pdfjs.PasswordResponses.INCORRECT_PASSWORD?'Password errata. Riprova:':'Questo PDF richiede una password:');if(v===null){task.destroy();return}update(v)};return task.promise}
async function setDocument(data,{page=index,resetSearch=true}={}){
  const candidate=new Uint8Array(data),newReader=await loadReader(candidate);
  const old=reader;reader=newReader;bytes=candidate;index=Math.max(0,Math.min(page,reader.numPages-1));if(old)old.destroy().catch(console.warn);
  if(resetSearch){searchResults=[];matchIndex=-1;searchQuery='';$('matches').textContent='';$('query').value=''}
  $('welcome').hidden=true;$('sheet').hidden=false;
  await render();buildThumbs();
}
function point(e,element=$('overlay')){const r=element.getBoundingClientRect();return [(e.clientX-r.left)*element.width/r.width,(e.clientY-r.top)*element.height/r.height]}
function setMode(m){
  if(['highlight','underline'].includes(m)){const q=selectionQuads();if(q.length){run(()=>mark(m,q));m='read'}}
  mode=m;document.querySelectorAll('[data-mode]').forEach(b=>{b.classList.toggle('is-active',b.dataset.mode===m);b.setAttribute('aria-pressed',String(b.dataset.mode===m))});
  $('overlay').classList.toggle('drawing',['area','text','comment','sign'].includes(m));
  if(m==='read')status('Seleziona il testo per copiarlo, evidenziarlo o sottolinearlo.');
  if(m==='highlight'||m==='underline')status('Seleziona il testo con il mouse. Per annotare una selezione già fatta, usa il pulsante.');
  if(m==='area')status('Trascina un rettangolo sull’area da evidenziare.');
  if(m==='text'||m==='comment')status('Fai clic sul punto in cui vuoi inserire '+(m==='text'?'il testo.':'il commento.'));
  if(m==='sign')status('Trascina un rettangolo per definire la posizione e la dimensione della firma.');
}
async function render(){
  if(!reader)return;
  const p=await reader.getPage(index+1);
  viewport=p.getViewport({scale:zoom});
  const c=$('page'),o=$('overlay'),sheet=$('sheet'),t=$('textLayer');
  const ratio=Math.min(window.devicePixelRatio||1,2);
  c.width=Math.ceil(viewport.width*ratio);c.height=Math.ceil(viewport.height*ratio);
  c.style.width=viewport.width+'px';c.style.height=viewport.height+'px';
  o.width=Math.ceil(viewport.width);o.height=Math.ceil(viewport.height);o.style.width=viewport.width+'px';o.style.height=viewport.height+'px';
  sheet.style.width=viewport.width+'px';sheet.style.height=viewport.height+'px';
  layer?.cancel();t.replaceChildren();t.style.setProperty('--scale-factor',viewport.scale);t.style.setProperty('--user-unit',viewport.userUnit||1);t.style.setProperty('--total-scale-factor',viewport.scale*(viewport.userUnit||1));
  await p.render({canvasContext:c.getContext('2d'),viewport,transform:ratio===1?null:[ratio,0,0,ratio,0,0],annotationMode:pdfjs.AnnotationMode.ENABLE}).promise;
  const tc=await p.getTextContent();
  layer=new pdfjs.TextLayer({textContentSource:tc,container:t,viewport});await layer.render();
  $('pageNumber').value=index+1;$('pageNumber').max=reader.numPages;$('num').textContent='/ '+reader.numPages;$('count').textContent=reader.numPages;
  document.querySelectorAll('.thumb').forEach((b,i)=>b.classList.toggle('active',i===index));
  applySearch();await showNotes(p);state();
}
function buildThumbs(){
  const generation=++thumbGeneration,r=reader,root=$('thumbs');root.replaceChildren();
  for(let i=0;i<r.numPages;i++){
    const b=document.createElement('button'),c=document.createElement('canvas'),s=document.createElement('span');b.className='thumb';b.classList.toggle('active',i===index);b.draggable=!readOnly;b.title='Pagina '+(i+1);b.dataset.index=i;s.textContent='Pagina '+(i+1);b.append(c,s);root.append(b);
    b.addEventListener('click',()=>run(()=>go(i)));b.addEventListener('dragstart',e=>e.dataTransfer.setData('text/plain',String(i)));b.addEventListener('dragover',e=>{e.preventDefault();b.classList.add('dragover')});b.addEventListener('dragleave',()=>b.classList.remove('dragover'));b.addEventListener('drop',e=>{e.preventDefault();b.classList.remove('dragover');const j=Number(e.dataTransfer.getData('text/plain'));if(Number.isInteger(j)&&j>=0&&j<reader.numPages&&j!==i&&!readOnly)run(()=>move(j,i))});
  }
  // Render thumbnails lazily to avoid slowing down long documents.
  const observer=new IntersectionObserver(entries=>{for(const e of entries){if(!e.isIntersecting)continue;observer.unobserve(e.target);const b=e.target,i=Number(b.dataset.index);(async()=>{if(generation!==thumbGeneration)return;const p=await r.getPage(i+1);if(generation!==thumbGeneration)return;const v=p.getViewport({scale:Math.min(.22,135/p.getViewport({scale:1}).width)}),c=b.firstChild;c.width=Math.ceil(v.width);c.height=Math.ceil(v.height);await p.render({canvasContext:c.getContext('2d'),viewport:v}).promise})().catch(err=>{if(generation===thumbGeneration)console.warn(err)})}},{root,rootMargin:'150px'});
  for(const b of root.children)observer.observe(b);
}
async function go(i){if(!reader)return;if(!Number.isFinite(i))return;index=Math.min(Math.max(0,Math.trunc(i)),reader.numPages-1);await render();$('thumbs').children[index]?.scrollIntoView({block:'nearest'});$('view').scrollTop=0}
function remember(stack,item){stack.push(item);let size=stack.reduce((sum,h)=>sum+h.bytes.byteLength,0);while(stack.length>1&&(stack.length>MAX_HISTORY||size>MAX_HISTORY_BYTES)){size-=stack.shift().bytes.byteLength}}
async function edit(fn,{page=index}={}){
  if(!bytes||readOnly)throw Error('Questo documento non è modificabile.');
  const doc=await PDFDocument.load(bytes);
  const changed=await fn(doc);if(changed===false)return;
  const previous={bytes:bytes.slice(),index,dirty};
  const next=await doc.save();await setDocument(next,{page});
  remember(history,previous);future=[];dirty=true;status('Modifica effettuata. Salva il PDF per conservarla.');
}
async function restore(from,to){if(!from.length)return;const h=from[from.length-1],prev={bytes:bytes.slice(),index,dirty};await setDocument(h.bytes,{page:h.index});from.pop();remember(to,prev);dirty=!savedBytes||!equalBytes(bytes,savedBytes);status('Cronologia aggiornata.')}
async function move(from,to){await edit(d=>movePage(d,from,to),{page:to})}
function equalBytes(a,b){if(a===b)return true;if(!a||!b||a.length!==b.length)return false;return a.every((v,i)=>v===b[i])}
function download(data,name){const url=URL.createObjectURL(new Blob([data],{type:'application/pdf'}));const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
async function openFile(f){
  if(!f)return;if(dirty&&!confirm('Ci sono modifiche non salvate. Aprire un altro PDF?'))return;
  const input=new Uint8Array(await f.arrayBuffer());let locked=false;
  try{await PDFDocument.load(input)}catch(e){if(/encrypted/i.test(e.message))locked=true;else console.warn('Verifica modifica',e)}
  await setDocument(input,{page:0});filename=f.name.replace(/\.pdf$/i,'');history=[];future=[];dirty=false;savedBytes=bytes;readOnly=locked;setMode('read');status(locked?'PDF protetto: sola lettura.':'PDF aperto.');buildThumbs();
}
bind('open',()=>$('file').click());bind('welcomeOpen',()=>$('file').click());
$('file').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';run(()=>openFile(f))});
$('view').addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();$('view').classList.add('drop')}});
$('view').addEventListener('dragleave',()=>$('view').classList.remove('drop'));
$('view').addEventListener('drop',e=>{e.preventDefault();$('view').classList.remove('drop');const f=e.dataTransfer.files[0];if(f)run(()=>openFile(f))});
bind('save',()=>{if(!bytes)return;download(bytes,filename+(dirty?'-modificato':'')+'.pdf');dirty=false;savedBytes=bytes;status('Scaricamento del PDF avviato.')});
bind('prev',()=>go(index-1));bind('next',()=>go(index+1));
$('pageNumber').addEventListener('change',()=>run(()=>go(Number($('pageNumber').value||1)-1)));
bind('plus',async()=>{zoom=Math.min(4,zoom+.2);await render()});bind('minus',async()=>{zoom=Math.max(.4,zoom-.2);await render()});
bind('fit',async()=>{const p=await reader.getPage(index+1);zoom=Math.min(4,Math.max(.25,($('view').clientWidth-50)/p.getViewport({scale:1}).width));await render()});
bind('undo',()=>restore(history,future));bind('redo',()=>restore(future,history));
document.addEventListener('keydown',e=>{if(e.target.matches('input,textarea,select')||document.querySelector('dialog[open]'))return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();run(()=>e.shiftKey?restore(future,history):restore(history,future))}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'&&reader){e.preventDefault();$('query').focus()}});
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
async function search(){
  if(!reader)return;const query=$('query').value.trim();searchResults=[];matchIndex=-1;searchQuery=query;
  if(!query){$('matches').textContent='';applySearch();return}
  status('Ricerca nel documento…');
  for(let i=0;i<reader.numPages;i++){const p=await reader.getPage(i+1),tc=await p.getTextContent();const items=tc.items.filter(it=>typeof it.str==='string');for(const indices of findMatches(items,query))searchResults.push({page:i,indices})}
  if(!searchResults.length){$('matches').textContent='0 risultati';status('Nessuna corrispondenza. Il testo in immagini scansionate non è ricercabile senza OCR.');applySearch();return}
  matchIndex=searchResults.findIndex(r=>r.page>=index);if(matchIndex<0)matchIndex=0;
  await go(searchResults[matchIndex].page);status('Ricerca completata.');
}
function applySearch(){
  if(!layer)return;const spans=layer.textDivs;for(const s of spans)s.classList.remove('searchHit','activeHit');
  if(!searchResults.length)return;
  for(const r of searchResults.filter(r=>r.page===index)){for(const i of r.indices)spans[i]?.classList.add('searchHit')}
  const current=searchResults[matchIndex];if(current?.page===index)for(const i of current.indices)spans[i]?.classList.add('activeHit');
  $('matches').textContent=(matchIndex+1)+'/'+searchResults.length;
}
async function nextMatch(step){if($('query').value.trim()!==searchQuery||!searchResults.length)return search();matchIndex=(matchIndex+step+searchResults.length)%searchResults.length;await go(searchResults[matchIndex].page);layer?.textDivs[searchResults[matchIndex].indices[0]]?.scrollIntoView({block:'center',inline:'nearest'})}
bind('find',search);bind('findPrev',()=>nextMatch(-1));bind('findNext',()=>nextMatch(1));$('query').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();run(()=>nextMatch(e.shiftKey?-1:1))}});
$('query').addEventListener('input',()=>{if($('query').value.trim()!==searchQuery){searchResults=[];matchIndex=-1;$('matches').textContent='';applySearch();state()}});
document.querySelectorAll('[data-mode]').forEach(b=>{b.addEventListener('pointerdown',e=>{if(['highlight','underline'].includes(b.dataset.mode))e.preventDefault()});b.addEventListener('click',()=>{if(!busy)setMode(b.dataset.mode)})});
function selectionQuads(){
  const sel=window.getSelection(),t=$('textLayer');if(!sel||sel.isCollapsed||!sel.rangeCount||!t.contains(sel.anchorNode)||!t.contains(sel.focusNode)||!viewport)return [];
  const s=$('sheet').getBoundingClientRect(),rects=Array.from(sel.getRangeAt(0).getClientRects());
  return rects.filter(r=>r.width>1&&r.height>1&&r.left>=s.left-1&&r.right<=s.right+1&&r.top>=s.top-1&&r.bottom<=s.bottom+1).map(r=>quadFromRect(viewport,{left:r.left-s.left,top:r.top-s.top,right:r.right-s.left,bottom:r.bottom-s.top}));
}
async function mark(m,quads){window.getSelection()?.removeAllRanges();if(!quads.length)return;await edit(d=>annotation(d,d.getPage(index),lib,{type:m==='underline'?'Underline':'Highlight',quads,color:m==='underline'?[.15,.42,.68]:rgbArray($('color').value)}))}
$('textLayer').addEventListener('pointerup',()=>{if(busy||!['highlight','underline'].includes(mode))return;const q=selectionQuads();if(q.length)run(()=>mark(mode,q))});
async function showNotes(p){
  const root=$('noteList');root.replaceChildren();const notes=await p.getAnnotations({intent:'display'});
  const annotated=notes.filter(a=>a.subtype==='Text'||a.contentsObj?.str);
  if(!annotated.length){const el=document.createElement('p');el.className='muted';el.textContent='Nessun commento in questa pagina.';root.append(el);return}
  for(const note of annotated){const card=document.createElement('div'),label=document.createElement('small'),text=document.createElement('div');card.className='note-card';label.textContent=note.titleObj?.str||'Commento';text.textContent=note.contentsObj?.str||'Nota';card.append(label,text);
    if(!readOnly&&/^\d+R(?:\d+)?$/.test(note.id||'')){const b=document.createElement('button');b.textContent='Elimina';b.onclick=()=>run(async()=>{if(!confirm('Eliminare questo commento?'))return;await edit(d=>{const m=note.id.match(/^(\d+)R(\d+)?$/);d.getPage(index).node.removeAnnot(PDFRef.of(Number(m[1]),Number(m[2]||0)))})});card.append(b)}root.append(card)
  }
}
function toggleNotes(show){$('notes').classList.toggle('visible',show)}
$('toggleNotes').onclick=()=>toggleNotes(!$('notes').classList.contains('visible'));$('hideNotes').onclick=()=>toggleNotes(false);
bind('left',()=>move(index,index-1));bind('right',()=>move(index,index+1));
bind('rotate',()=>edit(d=>{const p=d.getPage(index);p.setRotation(degrees((p.getRotation().angle+90)%360))}));
bind('blank',()=>edit(d=>{const p=d.getPage(index);d.insertPage(index+1,[p.getWidth(),p.getHeight()])},{page:index+1}));
function flattenIfNeeded(doc,reason){const form=doc.getForm();if(!form.getFields().length)return true;if(!confirm(reason+' I campi dei moduli saranno appiattiti nella copia. Continuare?'))return false;form.flatten();return true}
bind('remove',()=>edit(d=>{if(d.getPageCount()<=1)return false;if(!confirm('Eliminare la pagina '+(index+1)+'?'))return false;const page=d.getPage(index);const containsForm=page.node.Annots()?.asArray().some(ref=>d.context.lookup(ref)?.get?.(PDFName.of('Subtype'))?.toString()==='/Widget');if(containsForm&&!flattenIfNeeded(d,'La pagina contiene campi compilabili.'))return false;d.removePage(index)}));
bind('insert',()=>{insertMode='insert';$('addfile').click()});bind('merge',()=>{insertMode='merge';$('addfile').click()});
$('addfile').addEventListener('change',e=>{const files=Array.from(e.target.files);e.target.value='';if(!files.length)return;run(()=>edit(async d=>{let pos=insertMode==='merge'?d.getPageCount():index+1;for(const f of files){const other=await PDFDocument.load(await f.arrayBuffer());if(!flattenIfNeeded(other,'Il file '+f.name+' contiene moduli.'))return false;const pages=await d.copyPages(other,other.getPageIndices());for(const p of pages)d.insertPage(pos++,p)}}))});
bind('extract',()=>{$('range').value=String(index+1);$('extractDialog').showModal()});
$('cancelExtract').onclick=()=>$('extractDialog').close();
$('applyExtract').onclick=()=>run(async()=>{const pages=parsePages($('range').value,reader.numPages);const source=await PDFDocument.load(bytes);if(!flattenIfNeeded(source,'Questo PDF contiene moduli.'))return;const doc=await PDFDocument.create();for(const p of await doc.copyPages(source,pages))doc.addPage(p);download(await doc.save(),filename+'-estratto.pdf');$('extractDialog').close();status('PDF estratto: scaricamento avviato.')});
function labelField(name,input){const label=document.createElement('label'),span=document.createElement('span');span.textContent=name;label.append(span,input);return label}
bind('form',async()=>{
  const doc=await PDFDocument.load(bytes),root=$('formFields');root.replaceChildren();formState=[];
  const fields=doc.getForm().getFields();if(!fields.length){status('Nessun campo AcroForm: per i moduli non interattivi usa Testo.');return}
  for(const f of fields){let input,kind,value;const name=f.getName();
    if(f instanceof PDFTextField){kind='text';input=document.createElement(f.isMultiline()?'textarea':'input');value=f.getText()||'';input.value=value;const max=f.getMaxLength();if(max)input.maxLength=max}
    else if(f instanceof PDFCheckBox){kind='check';input=document.createElement('input');input.type='checkbox';value=f.isChecked();input.checked=value}
    else if(f instanceof PDFRadioGroup||f instanceof PDFDropdown||f instanceof PDFOptionList){kind='select';input=document.createElement('select');input.multiple=f instanceof PDFOptionList&&f.isMultiselect();value=f.getSelected();const selected=Array.isArray(value)?value:[value];if(!input.multiple){const blank=document.createElement('option');blank.value='';blank.textContent='— Nessuna scelta —';input.append(blank)}for(const v of f.getOptions()){const op=document.createElement('option');op.value=v;op.textContent=v;op.selected=selected.includes(v);input.append(op)}}
    else{const p=document.createElement('p');p.className='muted';p.textContent=name+' — campo non supportato';root.append(p);continue}
    input.disabled=f.isReadOnly();root.append(labelField(name,input));formState.push({name,input,kind,value})
  }$('formDialog').showModal();
});
$('cancelForm').onclick=()=>$('formDialog').close();
$('applyForm').onclick=()=>run(async()=>{await edit(d=>{const form=d.getForm();let changed=false;for(const {name,input,kind,value} of formState){if(input.disabled)continue;const f=form.getField(name);if(kind==='text'&&input.value!==value){f.setText(input.value);changed=true}else if(kind==='check'&&input.checked!==value){input.checked?f.check():f.uncheck();changed=true}else if(kind==='select'){const v=input.multiple?Array.from(input.selectedOptions,o=>o.value):input.value;const old=Array.isArray(value)?value:[value].filter(Boolean),next=Array.isArray(v)?v:[v].filter(Boolean);if(JSON.stringify(old)!==JSON.stringify(next)){if(next.length)f.select(input.multiple?next:next[0]);else f.clear();changed=true}}}return changed});$('formDialog').close()});
const sc=$('sigcanvas'),ctx=sc.getContext('2d');let drawing=false,ink=false;
ctx.lineWidth=3;ctx.lineCap='round';ctx.lineJoin='round';ctx.strokeStyle='#182a43';
sc.addEventListener('pointerdown',e=>{drawing=true;ink=true;sc.setPointerCapture(e.pointerId);ctx.beginPath();const p=point(e,sc);ctx.moveTo(...p);ctx.lineTo(p[0]+.1,p[1]+.1);ctx.stroke()});
sc.addEventListener('pointermove',e=>{if(drawing){ctx.lineTo(...point(e,sc));ctx.stroke()}});
sc.addEventListener('pointerup',()=>drawing=false);sc.addEventListener('pointercancel',()=>drawing=false);
function cropSignature(){
  const {data}=ctx.getImageData(0,0,sc.width,sc.height);let minX=sc.width,minY=sc.height,maxX=-1,maxY=-1;
  for(let y=0;y<sc.height;y++)for(let x=0;x<sc.width;x++)if(data[(y*sc.width+x)*4+3]>0){minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y)}
  if(maxX<0)throw Error('Disegna prima una firma.');
  const canvas=document.createElement('canvas');canvas.width=maxX-minX+9;canvas.height=maxY-minY+9;canvas.getContext('2d').drawImage(sc,minX,minY,maxX-minX+1,maxY-minY+1,4,4,maxX-minX+1,maxY-minY+1);return canvas.toDataURL('image/png');
}
function setSignature(data,remember){signature=data;let persisted=true;try{if(remember)localStorage.setItem(KEY,data);else localStorage.removeItem(KEY)}catch{persisted=false}state();if(reader&&!readOnly)setMode('sign');else status('Firma pronta. Apri un PDF per posizionarla.');if(!persisted)status('Firma disponibile solo per questa sessione: memoria locale non disponibile.')}
try{signature=localStorage.getItem(KEY)}catch{}
bind('draw',()=>{$('rememberDraw').checked=false;$('sigdialog').showModal()});
$('clearSig').onclick=()=>{ctx.clearRect(0,0,sc.width,sc.height);ink=false};
$('cancelSig').onclick=()=>$('sigdialog').close();
$('acceptSig').onclick=()=>run(()=>{if(!ink)throw Error('Disegna prima una firma.');const data=cropSignature();$('sigdialog').close();setSignature(data,$('rememberDraw').checked)});
bind('importSign',()=>$('sigfile').click());
$('sigfile').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';if(!f)return;run(async()=>{if(!['image/png','image/jpeg'].includes(f.type))throw Error('Seleziona PNG o JPG.');const bmp=await createImageBitmap(f);const canvas=document.createElement('canvas'),ratio=Math.min(1,1400/Math.max(bmp.width,bmp.height));canvas.width=Math.max(1,Math.round(bmp.width*ratio));canvas.height=Math.max(1,Math.round(bmp.height*ratio));canvas.getContext('2d').drawImage(bmp,0,0,canvas.width,canvas.height);bmp.close();setSignature(canvas.toDataURL('image/png'),confirm('Memorizzare la firma in questo browser per usi successivi?'))})});
bind('forgetSign',()=>{if(!confirm('Rimuovere la firma dalla memoria locale?'))return;signature=null;ctx.clearRect(0,0,sc.width,sc.height);ink=false;try{localStorage.removeItem(KEY)}catch{}setMode('read');status('Firma dimenticata.')});
const ov=$('overlay'),oc=ov.getContext('2d');
ov.addEventListener('pointerdown',e=>{if(!reader||busy||readOnly)return;start=point(e);ov.setPointerCapture(e.pointerId)});
ov.addEventListener('pointermove',e=>{if(!start||!['area','sign'].includes(mode))return;const p=point(e);oc.clearRect(0,0,ov.width,ov.height);oc.strokeStyle='#245b8a';oc.setLineDash([4,3]);oc.strokeRect(start[0],start[1],p[0]-start[0],p[1]-start[1])});
ov.addEventListener('pointercancel',()=>{start=null;oc.clearRect(0,0,ov.width,ov.height)});
ov.addEventListener('pointerup',e=>{if(!start||busy)return;const end=point(e),a=start,m=mode;start=null;oc.clearRect(0,0,ov.width,ov.height);run(async()=>{
  const toPdf=(x,y)=>viewport.convertToPdfPoint(x*viewport.width/ov.width,y*viewport.height/ov.height);
  const x1=Math.min(a[0],end[0]),x2=Math.max(a[0],end[0]),y1=Math.min(a[1],end[1]),y2=Math.max(a[1],end[1]);
  if(m==='area'||m==='sign'){if(x2-x1<3||y2-y1<3)throw Error('Trascina per definire l’area.');
    if(m==='area'){const q=[toPdf(x1,y1),toPdf(x2,y1),toPdf(x1,y2),toPdf(x2,y2)].flat();await mark('highlight',[q])}
    else{if(!signature)throw Error('Disegna o importa la firma.');const anchor=toPdf(x1,y2),right=toPdf(x2,y2),top=toPdf(x1,y1),w=Math.hypot(right[0]-anchor[0],right[1]-anchor[1]),h=Math.hypot(top[0]-anchor[0],top[1]-anchor[1]),angle=viewport.rotation;await edit(async d=>{const img=await d.embedPng(signature),scale=Math.min(w/img.width,h/img.height);d.getPage(index).drawImage(img,{x:anchor[0],y:anchor[1],width:img.width*scale,height:img.height*scale,rotate:degrees(angle)})})}
  }else if(m==='text'||m==='comment'){entry={mode:m,point:toPdf(a[0],a[1]),angle:viewport.rotation,page:index};$('entryTitle').textContent=m==='text'?'Inserisci testo':'Aggiungi commento';$('entryLabel').textContent=m==='text'?'Testo':'Commento';$('sizeField').hidden=m!=='text';$('entryValue').value='';$('entryDialog').showModal();$('entryValue').focus()}
})});
$('cancelEntry').onclick=()=>$('entryDialog').close();
$('applyEntry').onclick=()=>run(async()=>{const value=$('entryValue').value.trim();if(!value)return;const {mode:m,point:[x,y],angle,page}=entry;
  if(m==='comment'){await edit(d=>annotation(d,d.getPage(page),lib,{type:'Text',rect:[x,y-18,x+18,y],text:value,color:[1,.8,.2]}));toggleNotes(true)}
  else{const size=Number($('fontSize').value);if(!Number.isFinite(size)||size<6||size>72)throw Error('Dimensione del carattere: 6–72.');await edit(async d=>{const f=await d.embedFont(StandardFonts.Helvetica);for(const line of value.split('\n'))f.encodeText(line);d.getPage(page).drawText(value,{x,y,size,font:f,lineHeight:size*1.25,color:rgb(.08,.13,.2),rotate:degrees(angle)})})}
  $('entryDialog').close();
});
if('serviceWorker'in navigator&&location.protocol!=='file:'){
  navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{if(navigator.serviceWorker.controller)$('offline').textContent='Risorse offline pronte';else navigator.serviceWorker.addEventListener('controllerchange',()=>{$('offline').textContent='Risorse offline pronte'},{once:true})}).catch(()=>{$('offline').textContent='Cache offline non disponibile'});
}else $('offline').textContent='Per l’uso offline, avvia un server locale';
state();
