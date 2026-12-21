import { mkdir, cp, rm, readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
const root = new URL('../', import.meta.url).pathname;
const out = path.join(root,'dist');
await rm(out,{recursive:true,force:true}); await mkdir(out,{recursive:true});
for (const f of ['index.html','style.css','app.js','pdf-tools.js']) await cp(path.join(root,f),path.join(out,f));
const vendor=path.join(out,'vendor');
await mkdir(path.join(vendor,'pdfjs'),{recursive:true}); await mkdir(path.join(vendor,'pdf-lib'),{recursive:true});
const js=path.join(root,'node_modules/pdfjs-dist');
const lib=path.join(root,'node_modules/pdf-lib');
for (const f of ['pdf.min.mjs','pdf.worker.min.mjs']) await cp(path.join(js,'legacy/build',f),path.join(vendor,'pdfjs',f));
for (const f of ['cmaps','standard_fonts','wasm','iccs','LICENSE']) await cp(path.join(js,f),path.join(vendor,'pdfjs',f),{recursive:true});
await cp(path.join(js,'web/pdf_viewer.css'),path.join(vendor,'pdfjs/pdf_viewer.css'));
await cp(path.join(js,'web/images'),path.join(vendor,'pdfjs/images'),{recursive:true});
await cp(path.join(lib,'dist/pdf-lib.min.js'),path.join(vendor,'pdf-lib/pdf-lib.min.js'));
await cp(path.join(lib,'LICENSE.md'),path.join(vendor,'pdf-lib/LICENSE.md'));
await writeFile(path.join(out,'.nojekyll'),'');
async function walk(dir){const out=[];for(const e of await readdir(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())out.push(...await walk(p));else out.push(p)}return out}
const files=(await walk(out)).sort();
const hash=createHash('sha256'); for(const f of files){hash.update(path.relative(out,f));hash.update(await readFile(f))}
const assets=files.map(f=> './'+path.relative(out,f).replaceAll(path.sep,'/')).filter(f=>!f.endsWith('.nojekyll'));
let sw=await readFile(path.join(root,'sw-template.js'),'utf8');
sw=sw.replace('__CACHE_VERSION__',hash.digest('hex').slice(0,14)).replace('/*__ASSETS__*/[]',JSON.stringify(['./',...assets]));
await writeFile(path.join(out,'sw.js'),sw);
console.log('Build offline:',assets.length,'risorse locali.');
