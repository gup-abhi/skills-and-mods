const fs=require('fs'),path=require('path'),os=require('os');
const ROOT=path.join(os.homedir(),'.claude','projects');
const [mode,arg,cacheArg]=process.argv.slice(2);
const CACHE=cacheArg||path.join(os.homedir(),'.claude','session-finder-index.json');
const files=()=>{const out=[];for(const d of fs.readdirSync(ROOT,{withFileTypes:true})){if(!d.isDirectory())continue;const dir=path.join(ROOT,d.name);
 for(const f of fs.readdirSync(dir)){if(!f.endsWith('.jsonl'))continue;const p=path.join(dir,f);const s=fs.statSync(p);out.push({p,project:d.name,id:f.slice(0,-6),mtime:s.mtimeMs,size:s.size});}}return out;};
const lines=p=>fs.readFileSync(p,'utf8').split('\n');
const textOf=m=>{const c=m&&m.content;if(typeof c==='string')return c;if(!Array.isArray(c))return '';
 return c.map(b=>b.type==='text'?b.text:b.type==='tool_use'?'[tool: '+b.name+']':'').filter(Boolean).join('\n');};
const isConv=l=>l.includes('"type":"user"')||l.includes('"type":"assistant"');
const meta=f=>{let title='',prompt='',cwd='',msgs=0,first='';for(const l of lines(f.p)){if(!l)continue;
 if(l.includes('"ai-title"')||l.includes('"custom-title"')){try{const o=JSON.parse(l);title=o.customTitle||o.aiTitle||title;}catch{}continue;}
 if(!isConv(l))continue;let o;try{o=JSON.parse(l);}catch{continue;}if(o.type!=='user'&&o.type!=='assistant')continue;
 msgs++;if(!cwd&&o.cwd)cwd=o.cwd;if(!first&&o.timestamp)first=o.timestamp;
 if(!prompt&&o.type==='user'&&!o.isMeta&&typeof o.message?.content==='string'){const t=o.message.content.trim();if(t&&!t.startsWith('<'))prompt=t.slice(0,300);}}
 return {id:f.id,project:f.project,mtime:f.mtime,size:f.size,title,prompt,cwd,msgs,first};};
const out=v=>process.stdout.write(JSON.stringify(v));
if(mode==='list'){let cache={};try{cache=JSON.parse(fs.readFileSync(CACHE,'utf8'));}catch{}
 const next={};for(const f of files()){const c=cache[f.p];next[f.p]=c&&c.mtime===f.mtime&&c.size===f.size?c:meta(f);}
 fs.mkdirSync(path.dirname(CACHE),{recursive:true});fs.writeFileSync(CACHE,JSON.stringify(next));
 out(Object.values(next).sort((a,b)=>b.mtime-a.mtime));}
else if(mode==='search'){const q=String(arg||'').toLowerCase();if(!q){out([]);return;}const res=[];
 for(const f of files()){const raw=fs.readFileSync(f.p,'utf8');if(!raw.toLowerCase().includes(q))continue;let hits=0;const snips=[];
  for(const l of raw.split('\n')){if(!isConv(l)||!l.toLowerCase().includes(q))continue;let o;try{o=JSON.parse(l);}catch{continue;}
   const t=textOf(o.message);const lt=t.toLowerCase();let i=lt.indexOf(q);while(i>=0){hits++;if(snips.length<3)snips.push({role:o.type,text:t.slice(Math.max(0,i-90),i+q.length+90).replace(/\s+/g,' ')});i=lt.indexOf(q,i+q.length);}}
  if(hits)res.push({id:f.id,hits,snips});}
 out(res);}
else if(mode==='view'){if(!/^[0-9a-f-]{36}$/.test(arg||'')){out({error:'bad id'});return;}const f=files().find(x=>x.id===arg);if(!f){out({error:'not found'});return;}
 const msgs=[];for(const l of lines(f.p)){if(!isConv(l))continue;let o;try{o=JSON.parse(l);}catch{continue;}if(o.type!=='user'&&o.type!=='assistant'||o.isMeta)continue;
  const t=textOf(o.message).trim();if(!t)continue;msgs.push({role:o.type,ts:o.timestamp||'',text:t.length>2000?t.slice(0,2000)+' …[cut]':t});}
 out({total:msgs.length,msgs:msgs.slice(-150)});}
else out({error:'mode?'});
