import fs from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'node:http';
import { Marked } from 'marked';
import sanitizeHtml from 'sanitize-html';
import hljs from 'highlight.js';
import katex from 'katex';
import { chromium } from 'playwright';

const root=process.cwd(), source=path.join(root,'private-content'), out=path.join(root,'dist');
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const idOK=s=>typeof s==='string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(s);
const fileOK=s=>typeof s==='string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(s) && /\.(png|jpe?g|gif|webp|py|ipynb|m|csv|txt|zip)$/i.test(s);
const png=/\.(png|jpe?g|gif|webp)$/i;
const read=async p=>JSON.parse(await fs.readFile(p,'utf8'));
const cat=await read(path.join(source,'catalog.json'));
if(!Array.isArray(cat.categories)||!Array.isArray(cat.posts))throw Error('Invalid content catalog');
const ids=new Set(), postIds=new Set();
for(const c of cat.categories){if(!idOK(c.id)||ids.has(c.id)||typeof c.name!=='string'||!c.name.trim())throw Error('Invalid category');ids.add(c.id)}
for(const p of cat.posts){if(!idOK(p.id)||postIds.has(p.id)||!ids.has(p.category)||!['public','private','draft'].includes(p.visibility)||typeof p.title!=='string'||!p.title.trim()||!Array.isArray(p.assets)||!p.assets.every(fileOK)||new Set(p.assets).size!==p.assets.length)throw Error('Invalid tutorial record');postIds.add(p.id)}
const posts=cat.posts.filter(p=>p.visibility==='public');
await fs.rm(out,{recursive:true,force:true});await fs.mkdir(out,{recursive:true});
await fs.copyFile('site/style.css',path.join(out,'style.css'));await fs.copyFile('site/public.js',path.join(out,'public.js'));
await fs.cp('site/admin',path.join(out,'admin'),{recursive:true});
await fs.mkdir(path.join(out,'vendor'),{recursive:true});
await fs.copyFile('node_modules/marked/lib/marked.umd.js',path.join(out,'vendor/marked.js'));
await fs.copyFile('node_modules/dompurify/dist/purify.min.js',path.join(out,'vendor/purify.js'));
await fs.copyFile('node_modules/katex/dist/katex.min.js',path.join(out,'vendor/katex.js'));
await fs.copyFile('node_modules/katex/dist/katex.min.css',path.join(out,'vendor/katex.css'));
await fs.cp('node_modules/katex/dist/fonts',path.join(out,'vendor/fonts'),{recursive:true});
const nav=(prefix)=>'<header class="no-print"><div class="nav"><a class="brand" href="'+prefix+'">Learning Hub</a><div class="nav-links"><a href="'+prefix+'">Home</a><details class="menu"><summary>Blog / Tutorials ▾</summary><ul>'+cat.categories.map(c=>'<li><a href="'+prefix+'category/'+c.id+'/">'+escape(c.name)+'</a></li>').join('')+'</ul></details></div></div></header>';
const page=(title,body,prefix='./')=>'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; img-src \'self\' data:; style-src \'self\' \'unsafe-inline\'; font-src \'self\'; script-src \'self\'; object-src \'none\'; base-uri \'none\'; form-action \'none\'"><title>'+escape(title)+' | Learning Hub</title><link rel="stylesheet" href="'+prefix+'style.css"><link rel="stylesheet" href="'+prefix+'vendor/katex.css"><script src="'+prefix+'public.js" defer></script></head><body>'+nav(prefix)+'<main class="container">'+body+'<footer>© '+new Date().getFullYear()+' Learning Hub</footer></main></body></html>';
async function put(rel,text){const p=path.join(out,rel);await fs.mkdir(path.dirname(p),{recursive:true});await fs.writeFile(p,text)}
const description={optimization:'Mathematical methods, algorithms and worked examples.',ielts:'Reading, writing, listening, speaking and vocabulary.',others:'Additional tutorials and study materials.'};
await put('index.html',page('Home','<section class="hero"><h1>Welcome to My Learning Hub</h1><p>Explore tutorials, study materials and practical examples in optimization, IELTS preparation and other learning topics.</p><a class="btn primary" href="#categories">Browse tutorials</a></section><section class="categories" id="categories">'+cat.categories.map(c=>'<a class="card" href="category/'+c.id+'/"><h2>'+escape(c.name)+'</h2><p>'+escape(description[c.id]||'Study materials and tutorials.')+'</p><span class="muted">'+posts.filter(p=>p.category===c.id).length+' tutorials</span></a>').join('')+'</section>'));
for(const c of cat.categories){
 const list=posts.filter(p=>p.category===c.id);
 await put('category/'+c.id+'/index.html',page(c.name,'<section class="listing"><a href="../../">Home</a><h1>'+escape(c.name)+'</h1>'+ (list.length?list.map(p=>'<div class="post-row"><div><h2><a href="../../tutorial/'+p.id+'/">'+escape(p.title)+'</a></h2><p class="muted">'+escape(p.description||'')+'</p></div><a class="btn" href="../../tutorial/'+p.id+'/">Read tutorial</a></div>').join(''):'<p>No published tutorials yet.</p>')+'</section>','../../'));
}
const allowTags=['h1','h2','h3','h4','h5','h6','p','br','hr','ul','ol','li','blockquote','pre','code','span','div','table','thead','tbody','tfoot','tr','th','td','strong','em','b','i','u','s','del','sup','sub','a','img','figure','figcaption','details','summary','kbd','dl','dt','dd'];
function render(md, assets){
 const math=[];
 function saveMath(tex,display){const n=math.length;math.push({tex,display});return '<span class="math-token">'+n+'</span>'}
 const m=new Marked({gfm:true});
 m.use({extensions:[{name:'blockMath',level:'block',start(src){return src.indexOf('$$')},tokenizer(src){const v=/^\$\$([\s\S]+?)\$\$(?:\n|$)/.exec(src);if(v)return {type:'blockMath',raw:v[0],tex:v[1].trim()}},renderer(t){return saveMath(t.tex,true)+'\n'}},{name:'inlineMath',level:'inline',start(src){return src.indexOf('$')},tokenizer(src){const v=/^\$([^$\n]+?)\$/.exec(src);if(v)return {type:'inlineMath',raw:v[0],tex:v[1]}},renderer(t){return saveMath(t.tex,false)}}],renderer:{code(token){const lang=(token.lang||'').split(/\s+/)[0];const code=token.text||'';return '<pre><code>'+ (lang&&hljs.getLanguage(lang)?hljs.highlight(code,{language:lang}).value:escape(code))+'</code></pre>'}}});
 const html=sanitizeHtml(m.parse(md),{allowedTags:allowTags,allowedAttributes:{'*':['class','id'],a:['href','title'],img:['src','alt','title','width','height'],ol:['start'],td:['colspan','rowspan'],th:['colspan','rowspan']},allowedSchemes:['https','http','mailto'],allowProtocolRelative:false,transformTags:{img:(tag,attribs)=>{const name=attribs.src?.replace(/^\.\/|^assets\//g,'');return name&&assets.includes(name)&&png.test(name)?{tagName:'img',attribs:{...attribs,src:'assets/'+name}}:{tagName:'span',text:attribs.alt||'Image not available',attribs:{}}}}});
 return html.replace(/<span class="math-token">(\d+)<\/span>/g,(whole,n)=>{const item=math[Number(n)];if(!item)return '';return '<'+(item.display?'div':'span')+' class="math-'+(item.display?'display':'inline')+'">'+katex.renderToString(item.tex,{displayMode:item.display,throwOnError:false,trust:false,strict:'warn'})+'</'+(item.display?'div':'span')+'>'});
}
for(const p of posts){
 const folder=path.join(source,'posts',p.id);
 const md=await fs.readFile(path.join(folder,'content.md'),'utf8');
 const dest=path.join(out,'tutorial',p.id);await fs.mkdir(path.join(dest,'assets'),{recursive:true});
 for(const name of p.assets){const f=path.join(folder,'assets',name);const stat=await fs.lstat(f);if(!stat.isFile()||stat.isSymbolicLink())throw Error('Invalid attachment');await fs.copyFile(f,path.join(dest,'assets',name))}
 const c=cat.categories.find(x=>x.id===p.category);
 const download='<div class="download no-print"><a class="btn primary" download href="tutorial.pdf">Download PDF ↓</a>'+p.assets.filter(n=>!png.test(n)).map(n=>'<a class="btn" download href="assets/'+escape(n)+'">'+escape(n)+' ↓</a>').join('')+'</div>';
 await put('tutorial/'+p.id+'/index.html',page(p.title,'<article class="article"><div class="no-print muted"><a href="../../category/'+c.id+'/">'+escape(c.name)+'</a></div><h1>'+escape(p.title)+'</h1>'+render(md,p.assets)+download+'</article>','../../'));
}
await put('404.html',page('Page not found','<section class="listing"><h1>Page not found</h1><p>This tutorial may have been unpublished.</p><a href="/blog/">Back to Learning Hub</a></section>','/blog/'));
if(posts.length){
 const mime={'.html':'text/html','.css':'text/css','.js':'application/javascript','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.woff2':'font/woff2','.woff':'font/woff','.ttf':'font/ttf'};
 const server=createServer(async(req,res)=>{try{let f=path.resolve(out,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(!f.startsWith(out+path.sep)&&f!==out)throw Error();if((await fs.stat(f)).isDirectory())f=path.join(f,'index.html');res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream'});res.end(await fs.readFile(f))}catch{res.writeHead(404);res.end()}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{browser=await chromium.launch({headless:true});const tab=await browser.newPage();await tab.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
 for(const p of posts){await tab.goto(base+'/tutorial/'+p.id+'/',{waitUntil:'networkidle'});await tab.evaluate(async()=>{await document.fonts.ready;await Promise.all(Array.from(document.images).map(i=>i.decode().catch(()=>{})))});await tab.pdf({path:path.join(out,'tutorial',p.id,'tutorial.pdf'),printBackground:true,preferCSSPageSize:true})}
 }finally{if(browser)await browser.close();server.close()}
}
console.log('Public website generated. Published tutorial count: '+posts.length);
