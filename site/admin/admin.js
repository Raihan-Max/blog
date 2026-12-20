'use strict';
const $=id=>document.getElementById(id), owner='Raihan-Max', privateRepo=owner+'/blog-content', publicRepo=owner+'/blog';
let token='', catalog=null, head='', branch='main', current=null, pending=new Map(), busy=false, changed=false;
const allowed=/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.(?:png|jpe?g|gif|webp|py|ipynb|m|csv|txt|zip)$/i;
function element(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e}
function btn(text,fn,cls){const b=element('button',text,cls);b.type='button';b.onclick=()=>run(fn);return b}
function status(s){$('status').textContent=s}
function encode(bytes){let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(binary)}
const text64=s=>encode(new TextEncoder().encode(s));
function decode64(s){return new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0)))}
async function api(endpoint,method='GET',body){
 if(!token)throw Error('Connect to GitHub first.');
 const r=await fetch('https://api.github.com'+endpoint,{method,headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
 if(!r.ok){const v=await r.json().catch(()=>({}));throw Error('GitHub '+r.status+': '+(v.message||r.statusText))}
 if(r.status===204)return null;return r.json();
}
async function run(fn){if(busy)return;busy=true;try{await fn()}catch(e){status(e.message||'Operation failed.')}finally{busy=false}}
const repoURL='/repos/'+privateRepo;
async function reload(){
 const ref=await api(repoURL+'/git/ref/heads/'+branch);head=ref.object.sha;
 const raw=await api(repoURL+'/contents/catalog.json?ref='+head);catalog=JSON.parse(decode64(raw.content));if(!Array.isArray(catalog.categories)||!Array.isArray(catalog.posts))throw Error('Invalid catalog.json');
 render();
}
function uniqueId(){return crypto.randomUUID().toLowerCase()}
function duplicateName(name,id){return catalog.categories.some(c=>c.id!==id&&c.name.toLowerCase()===name.toLowerCase())}
async function save(next,files=[],remove=[]){
 // The catalog and attached files are committed as one Git tree. Never force-push.
 const latest=(await api(repoURL+'/git/ref/heads/'+branch)).object.sha;
 if(latest!==head)throw Error('Content was changed elsewhere. Sign out and reconnect before editing again.');
 const base=(await api(repoURL+'/git/commits/'+head)).tree.sha;
 const entries=[];
 for(const f of [...files,{path:'catalog.json',content:text64(JSON.stringify(next,null,2)+'\n')}]){
  const blob=await api(repoURL+'/git/blobs','POST',{content:f.content,encoding:'base64'});
  entries.push({path:f.path,mode:'100644',type:'blob',sha:blob.sha});
 }
 for(const f of [...new Set(remove)])entries.push({path:f,mode:'100644',type:'blob',sha:null});
 const tree=await api(repoURL+'/git/trees','POST',{base_tree:base,tree:entries});
 const commit=await api(repoURL+'/git/commits','POST',{message:'Update tutorial content',tree:tree.sha,parents:[head]});
 await api(repoURL+'/git/refs/heads/'+branch,'PATCH',{sha:commit.sha,force:false});head=commit.sha;catalog=next;render();
}
async function deploy(){await api('/repos/'+publicRepo+'/actions/workflows/publish.yml/dispatches','POST',{ref:'main'});status('Saved. Publishing requested. Check GitHub Actions for progress.')}
async function savePublish(next,files=[],remove=[]){await save(next,files,remove);try{await deploy()}catch(e){status('Saved in private repository, but publishing could not start: '+e.message+'. Use Publish website or GitHub Actions after fixing access.')}}
function render(){
 const list=$('categories');list.replaceChildren();
 catalog.categories.forEach((c,i)=>{
  const row=element('div',undefined,'entry'), input=element('input');input.value=c.name;input.maxLength=80;input.setAttribute('aria-label','Category name');input.className='grow';
  row.append(input,btn('Rename',async()=>{const name=input.value.trim();if(!name||duplicateName(name,c.id))throw Error('Choose a unique category name.');const next=structuredClone(catalog);next.categories[i].name=name;await savePublish(next)}),
   btn('↑',async()=>{if(i>0){const next=structuredClone(catalog);[next.categories[i-1],next.categories[i]]=[next.categories[i],next.categories[i-1]];await savePublish(next)}}),
   btn('↓',async()=>{if(i<catalog.categories.length-1){const next=structuredClone(catalog);[next.categories[i+1],next.categories[i]]=[next.categories[i],next.categories[i+1]];await savePublish(next)}}),
   btn('Delete',async()=>{if(catalog.posts.some(p=>p.category===c.id))throw Error('Move all tutorials out of this category before deleting it.');if(!confirm('Delete category '+c.name+'?'))return;const next=structuredClone(catalog);next.categories.splice(i,1);await savePublish(next)},'danger'));
  list.append(row);
 });
 const posts=$('posts');posts.replaceChildren();
 if(!catalog.posts.length)posts.append(element('p','No tutorials yet.'));
 for(const p of catalog.posts){
  const row=element('div',undefined,'entry'), info=element('div',undefined,'grow');info.append(element('strong',p.title),element('div',(catalog.categories.find(c=>c.id===p.category)?.name||'Uncategorized')+' · '+p.visibility,'muted'));
  const select=element('select');select.style.width='auto';select.setAttribute('aria-label','Visibility: '+p.title);
  for(const v of ['draft','private','public']){const opt=element('option',v[0].toUpperCase()+v.slice(1));opt.value=v;opt.selected=p.visibility===v;select.append(opt)}
  select.onchange=()=>run(async()=>{const v=select.value;if(v==='public'&&!confirm('Publish this tutorial and its attachments for anyone to access?')){select.value=p.visibility;return}const next=structuredClone(catalog);next.posts.find(q=>q.id===p.id).visibility=v;try{await savePublish(next)}catch(e){select.value=p.visibility;throw e}});
  row.append(info,select,btn('Edit',()=>openEditor(p)));posts.append(row);
 }
}
async function openEditor(p){
 if(changed&&!confirm('Discard unsaved editor changes?'))return;
 if(!catalog.categories.length)throw Error('Create a category first.');
 pending.clear();current=p?structuredClone(p):{id:uniqueId(),title:'',description:'',category:catalog.categories[0].id,visibility:'private',assets:[]};
 $('editor-heading').textContent=p?'Edit tutorial':'New tutorial';$('title').value=current.title;$('description').value=current.description||'';$('visibility').value=current.visibility;
 const select=$('category');select.replaceChildren(...catalog.categories.map(c=>{const op=element('option',c.name);op.value=c.id;op.selected=c.id===current.category;return op}));
 $('body').value=p?decode64((await api(repoURL+'/contents/posts/'+p.id+'/content.md?ref='+head)).content):'';
 $('markdown-file').value='';$('assets').value='';$('preview').hidden=true;$('delete-post').hidden=!p;$('editor').hidden=false;changed=false;renderAssets();$('editor').scrollIntoView({behavior:'smooth'});
}
function renderAssets(){const list=$('asset-list');list.replaceChildren();for(const name of current.assets){const row=element('div',undefined,'entry');row.append(element('span',name,'grow'));if(/\.(png|jpe?g|gif|webp)$/i.test(name))row.append(btn('Insert figure',async()=>insert('\n\n![Figure](assets/'+name+')\n\n')));row.append(btn('Remove',async()=>{current.assets=current.assets.filter(x=>x!==name);pending.delete(name);changed=true;renderAssets()},'danger'));list.append(row)}}
function insert(s){const box=$('body');box.setRangeText(s,box.selectionStart,box.selectionEnd,'end');box.focus();changed=true}
function closeEditor(){if(changed&&!confirm('Discard unsaved editor changes?'))return;current=null;pending.clear();changed=false;$('editor').hidden=true;$('preview').srcdoc=''}
for(const id of ['title','description','category','visibility','body'])$(id).addEventListener('input',()=>{changed=true});
$('connect').onclick=()=>run(async()=>{token=$('token').value.trim();$('token').value='';if(!token)throw Error('Enter your own GitHub token.');try{const user=await api('/user');if(user.login.toLowerCase()!==owner.toLowerCase())throw Error('Only the repository owner can use this CMS.');const repo=await api(repoURL);if(!repo.private||!repo.permissions?.push)throw Error('Token must have write access to the private content repository.');branch=repo.default_branch;await reload();$('login').hidden=true;$('app').hidden=false;$('logout').hidden=false;status('Connected as '+user.login)}catch(e){token='';throw e}});
$('logout').onclick=()=>{token='';catalog=null;current=null;pending.clear();$('app').hidden=true;$('editor').hidden=true;$('preview').srcdoc='';$('body').value='';$('login').hidden=false;$('logout').hidden=true;status('Signed out.')};
$('new-post').onclick=()=>run(()=>openEditor(null));$('close-editor').onclick=closeEditor;$('publish').onclick=()=>run(deploy);
$('add-category').onclick=()=>run(async()=>{const name=$('new-category').value.trim();if(!name||duplicateName(name))throw Error('Enter a unique category name.');const next=structuredClone(catalog);next.categories.push({id:uniqueId(),name});await savePublish(next);$('new-category').value=''});
$('markdown-file').onchange=()=>run(async()=>{const f=$('markdown-file').files[0];if(!f)return;if(f.size>500000)throw Error('Markdown file must be smaller than 500 KB.');if($('body').value&&!confirm('Replace the current editor text?'))return;$('body').value=await f.text();changed=true});
$('assets').onchange=()=>run(async()=>{for(const f of $('assets').files){if(!allowed.test(f.name)||f.size>10*1024*1024)throw Error('Unsupported file or file above 10 MB: '+f.name);if(current.assets.includes(f.name)&&!confirm('Replace '+f.name+'?'))continue;pending.set(f.name,f);if(!current.assets.includes(f.name))current.assets.push(f.name);changed=true}renderAssets();$('assets').value=''});
$('insert-code').onclick=()=>insert('\n\n```python\n# Write your code here\n```\n\n');
$('preview-btn').onclick=()=>run(async()=>{
 const raw=$('body').value;
 const clean=DOMPurify.sanitize(marked.parse(raw),{FORBID_TAGS:['script','style','iframe','object','embed','form'],FORBID_ATTR:['style','srcset']});
 const doc=new DOMParser().parseFromString('<article class="article">'+clean+'</article>','text/html');
 for(const img of doc.querySelectorAll('img')){
  const name=img.getAttribute('src')?.replace(/^\.\/|^assets\//g,'');
  if(name&&current.assets.includes(name)&&/\.(png|jpe?g|gif|webp)$/i.test(name)){
   let mime=({'jpg':'jpeg','jpeg':'jpeg','png':'png','gif':'gif','webp':'webp'})[name.split('.').pop().toLowerCase()];
   if(pending.has(name)){const f=pending.get(name);img.src='data:image/'+mime+';base64,'+encode(new Uint8Array(await f.arrayBuffer()))}
   else{const raw=await api(repoURL+'/contents/posts/'+current.id+'/assets/'+encodeURIComponent(name)+'?ref='+head);if(raw.content)img.src='data:image/'+mime+';base64,'+raw.content.replace(/\s/g,'');else img.replaceWith(document.createTextNode('[Large image: available after publishing]'))}
  }else img.replaceWith(document.createTextNode('[Image: '+(img.alt||'not uploaded')+']'))
 }
 for(const a of doc.querySelectorAll('a'))a.removeAttribute('href');
 const walker=doc.createTreeWalker(doc.body,NodeFilter.SHOW_TEXT);const nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
 for(const n of nodes){if(n.parentElement.closest('pre,code'))continue;const re=/\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;let m,last=0,frag=doc.createDocumentFragment(),found=false;
  while((m=re.exec(n.textContent))){found=true;frag.append(doc.createTextNode(n.textContent.slice(last,m.index)));const span=doc.createElement(m[1]?'div':'span');span.innerHTML=katex.renderToString(m[1]||m[2],{displayMode:Boolean(m[1]),output:'mathml',throwOnError:false,trust:false});frag.append(span);last=re.lastIndex}
  if(found){frag.append(doc.createTextNode(n.textContent.slice(last)));n.replaceWith(frag)}
 }
 const title=element('h1',$('title').value||'Untitled');doc.querySelector('article').prepend(title);
 const frame=$('preview');frame.srcdoc='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'"><style>body{background:#fff;color:#000;font:16px/1.65 system-ui;padding:16px}pre{background:#000;color:#fff;padding:16px;overflow:auto;white-space:pre-wrap}img{max-width:100%}table,td,th{border:1px solid #bbb;border-collapse:collapse;padding:5px}</style>'+doc.body.innerHTML;frame.hidden=false;status('Preview generated. Final syntax highlighting and PDF generation occur during publishing.');
});
$('save-post').onclick=()=>run(async()=>{
 const title=$('title').value.trim(), body=$('body').value;if(!title||!body.trim())throw Error('Title and tutorial content are required.');if(body.length>500000)throw Error('Tutorial is too large.');
 const next=structuredClone(catalog), existing=next.posts.find(p=>p.id===current.id);
 const p={...current,title,description:$('description').value.trim(),category:$('category').value,visibility:$('visibility').value,assets:[...current.assets]};
 if(p.visibility==='public'&&!confirm('Publish this tutorial and every attached file to the public website?'))return;
 if(existing)next.posts[next.posts.findIndex(q=>q.id===p.id)]=p;else next.posts.push(p);
 const files=[{path:'posts/'+p.id+'/content.md',content:text64(body)}];
 for(const [name,file] of pending){if(p.assets.includes(name))files.push({path:'posts/'+p.id+'/assets/'+name,content:encode(new Uint8Array(await file.arrayBuffer()))})}
 const remove=(existing?.assets||[]).filter(n=>!p.assets.includes(n)).map(n=>'posts/'+p.id+'/assets/'+n);
 await savePublish(next,files,remove);current=null;pending.clear();changed=false;$('editor').hidden=true;$('preview').srcdoc='';
});
$('delete-post').onclick=()=>run(async()=>{const p=catalog.posts.find(x=>x.id===current.id);if(!p||!confirm('Delete this tutorial and its attachments? Copies may remain in history.'))return;const next=structuredClone(catalog);next.posts=next.posts.filter(x=>x.id!==p.id);await savePublish(next,[],['posts/'+p.id+'/content.md',...p.assets.map(n=>'posts/'+p.id+'/assets/'+n)]);current=null;pending.clear();changed=false;$('editor').hidden=true;$('preview').srcdoc=''});
