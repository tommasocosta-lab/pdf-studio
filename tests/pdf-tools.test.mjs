import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as lib from 'pdf-lib';
import {parsePages,quadFromRect,bounds,annotation,movePage,rgbArray,findMatches} from '../pdf-tools.js';
test('page range parser preserves order, deduplicates, rejects invalid ranges',()=>{
 assert.deepEqual(parsePages('3,1-2,3',4),[2,0,1]);
 for(const x of ['','0','3-1','1,5','1x','1,'])assert.throws(()=>parsePages(x,4));
});
test('quad conversion and bounds',()=>{
 const viewport={convertToPdfPoint:(x,y)=>[x,100-y]};
 const q=quadFromRect(viewport,{left:10,right:50,top:15,bottom:25});
 assert.deepEqual(q,[10,85,50,85,10,75,50,75]);assert.deepEqual(bounds([q]),[10,75,50,85]);
 assert.deepEqual(rgbArray('#ff0000'),[1,0,0]);
});
test('text search finds accents and multi-run sequences',()=>{
 const items=[{str:'Caffè ',hasEOL:false},{str:'BAYES',hasEOL:true},{str:'caffè Bayes'}];
 assert.deepEqual(findMatches(items,'caffè bayes'),[[0,1],[2]]);
 assert.deepEqual(findMatches(items,'assente'),[]);
});
test('native highlight, underline, comment and reordered original page persist',async()=>{
 const d=await lib.PDFDocument.create(),p=d.addPage([300,400]);d.addPage([500,600]);
 const q=[[10,100,100,100,10,80,100,80]];
 annotation(d,p,lib,{type:'Highlight',quads:q});annotation(d,p,lib,{type:'Underline',quads:q});annotation(d,p,lib,{type:'Text',rect:[50,50,68,68],text:'È un commento'});
 movePage(d,0,1);
 const r=await lib.PDFDocument.load(await d.save());assert.equal(r.getPage(1).getWidth(),300);
 const refs=r.getPage(1).node.Annots().asArray();
 assert.equal(refs.length,3);
 const types=refs.map(ref=>r.context.lookup(ref).get(lib.PDFName.of('Subtype')).toString());
 assert.deepEqual(types,['/Highlight','/Underline','/Text']);
 assert.equal(r.context.lookup(refs[2]).get(lib.PDFName.of('Contents')).decodeText(),'È un commento');
});
test('reordering retains an editable AcroForm field',async()=>{
 const d=await lib.PDFDocument.create(),p=d.addPage(),p2=d.addPage([400,400]);const field=d.getForm().createTextField('Nome');field.addToPage(p,{x:10,y:30,width:100,height:20});field.setText('Tommaso');
 movePage(d,0,1);const r=await lib.PDFDocument.load(await d.save());
 assert.equal(r.getForm().getTextField('Nome').getText(),'Tommaso');
 assert.equal(r.getPage(1).node.Annots().size(),1);
});
