export function parsePages(input,count) {
  const result=[];
  for(const s of input.split(',')){
    const m=s.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if(!m)throw Error('Indica pagine o intervalli, es. 1,3-5.');
    const a=Number(m[1]),b=Number(m[2]||m[1]);
    if(a<1||b<a||b>count)throw Error('Intervallo di pagine non valido.');
    for(let i=a;i<=b;i++)if(!result.includes(i-1))result.push(i-1);
  }
  return result;
}
export function quadFromRect(viewport,rect) {
  const {left,top,right,bottom}=rect;
  return [viewport.convertToPdfPoint(left,top),viewport.convertToPdfPoint(right,top),viewport.convertToPdfPoint(left,bottom),viewport.convertToPdfPoint(right,bottom)].flat();
}
export function bounds(quads){
  const xs=[],ys=[];
  for(const q of quads)for(let i=0;i<q.length;i+=2){xs.push(q[i]);ys.push(q[i+1])}
  return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
}
export function annotation(doc,page,lib,{type,quads,rect,color=[1,.92,.3],text=''}) {
  const {PDFName,PDFHexString}=lib;
  const obj={Type:PDFName.of('Annot'),Subtype:PDFName.of(type),Rect:rect||bounds(quads),C:color,F:4,
    Contents:PDFHexString.fromText(text),T:PDFHexString.fromText('PDF Studio')};
  if(quads)obj.QuadPoints=quads.flat();
  if(type==='Text'){obj.Name=PDFName.of('Comment');obj.Open=false;}
  const ref=doc.context.register(doc.context.obj(obj));
  page.node.addAnnot(ref);return ref;
}
export function movePage(doc,from,to){
  if(from===to)return;
  const page=doc.getPage(from);
  doc.removePage(from);
  doc.insertPage(to,page);
}
export function rgbArray(hex){return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)}
export function normalize(text){return text.normalize('NFKC').toLocaleLowerCase('it').replace(/\s+/gu,' ').trim()}
export function findMatches(items,query){
  const needle=normalize(query);if(!needle)return [];
  // Build a normalized character stream, retaining index of every contributing run.
  let joined='',map=[];
  for(let i=0;i<items.length;i++){
    const run=items[i];if(typeof run.str!=='string')continue;
    const value=run.str.normalize('NFKC').toLocaleLowerCase('it').replace(/\s+/gu,' ');
    for(const c of value){if(c===' '&&joined.endsWith(' '))continue;joined+=c;for(let j=0;j<c.length;j++)map.push(i)}
    if(run.hasEOL&&!joined.endsWith(' ')){joined+=' ';map.push(i)}
  }
  const matches=[];let from=0,at;
  while((at=joined.indexOf(needle,from))!==-1){
    const indices=[...new Set(map.slice(at,at+needle.length))];matches.push(indices);from=at+needle.length;
  }
  return matches;
}
