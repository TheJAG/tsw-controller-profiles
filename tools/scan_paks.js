// Scan installed TSW 7 game paks for rail vehicle blueprint classes (identifiers containing "RVM").
// Usage (from repo root):
//   node tools/scan_paks.js                  # list installed paks, scan those missing from tools/pak_classes.txt
//   node tools/scan_paks.js <PakKey> [...]   # scan the named paks, listed or not (to compare with the master list)
//   options: --list (only list the paks, no scan)  --evidence (add a third column: hits, asset/class flags)
//            --dropped (list every dropped token on stderr; by default binary noise is only counted)
//            --raw (print every token containing RVM, unfiltered, with counts; for checking the filter)
//            --utf16 (also scan for UTF-16LE identifiers; off by default, an ASCII scan found everything so far)
// Output on stdout: "<PakKey>\t<ClassName>" lines, the format of tools/pak_classes.txt (no _C). Progress on stderr.
// It never writes tools/pak_classes.txt; merge the output yourself.
// Game dir: env TSW_DIR, default C:\Program Files (x86)\Steam\steamapps\common\Train Sim World 7.
// PakKey = file name without "TS2Prototype-WindowsNoEditor-" and ".pak"; the base pak TS2Prototype-WindowsNoEditor.pak is "CORE".
// Method: a streaming whole-file scan (the pak is never read into memory). Every pak scanned so far shows the
// names as "Name.uasset" in the pak index. The 2026-10-10 list notes paks that needed a grep for the bare name
// (BirminghamCrewe, MedwayValleyLine, TadamiLine, DBBR147, NewJourneysSoutheasternHighspeed); a whole-file scan
// should find those too, but none of them was installed to test it: compare with the list when one is.
// A token "X_C" is folded into "X" when "X" was also seen (X_C is X's generated class); a name that really ends
// in _C (RVM_EDN_Tram_C) is kept. "Default__" / "SKEL_" / "REINST_" prefixes are stripped.
// Filter (what is dropped): tokens that neither start with "RVM_" nor contain "_RVM" as a word part
// (binary noise such as "xQRVMz"), tokens shorter than 6 characters, tokens only ever seen as a folder name
// ("Simulation/RVM_Base/"), and names that are a strict prefix of another
// found name and were never seen as an asset or a class (truncated fragments).
const fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..');
const TSW=process.env.TSW_DIR||'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Train Sim World 7';
const content=path.join(TSW,'WindowsNoEditor','TS2Prototype','Content');
const PREFIX='TS2Prototype-WindowsNoEditor';
const argv=process.argv.slice(2), opt={}, keys=[];
for(const a of argv){ if(a.startsWith('--')) opt[a.slice(2)]=true; else keys.push(a); }

function installed(){ const out=[];
  for(const dir of ['DLC','Paks']){ const d=path.join(content,dir); if(!fs.existsSync(d)) continue;
    for(const f of fs.readdirSync(d)){ if(!/\.pak$/i.test(f)||!f.startsWith(PREFIX)) continue;
      const rest=f.slice(PREFIX.length,-4); const key=rest===''?'CORE':rest.replace(/^-/,'');
      out.push({key,dir,file:path.join(d,f),size:fs.statSync(path.join(d,f)).size}); } }
  return out; }
function masterKeys(){ const s=new Set(); const p=path.join(root,'tools','pak_classes.txt');
  for(const l of fs.readFileSync(p,'utf8').split(/\r?\n/)){ if(!l||l.startsWith('#')) continue; s.add(l.split('\t')[0]); } return s; }

const isId=b=>(b>=48&&b<=57)||(b>=65&&b<=90)||(b>=97&&b<=122)||b===95||b===45; // [0-9A-Za-z_-]
const MAXID=200, CARRY=1024, CHUNK=8<<20;
const EXT=['.uasset','.uexp','.ubulk'].map(s=>Buffer.from(s,'latin1'));
const NEEDLE8=Buffer.from('RVM','latin1'), NEEDLE16=Buffer.from('R\0V\0M\0','latin1');

// one pass over the file; calls hit(token, isAsset, enc) for every identifier containing RVM
function scanFile(file,size,hit,utf16){ return new Promise((res,rej)=>{
  let carry=Buffer.alloc(0), done=0, lastPct=-1; const t0=Date.now();
  const st=fs.createReadStream(file,{highWaterMark:CHUNK});
  const scan=(buf,final,first)=>{
    // ASCII
    for(let p=buf.indexOf(NEEDLE8);p!==-1;p=buf.indexOf(NEEDLE8,p+3)){
      let s=p; while(s>0&&isId(buf[s-1])&&p-s<MAXID) s--; let e=p+3; while(e<buf.length&&isId(buf[e])&&e-s<MAXID) e++;
      if(e===buf.length&&!final) continue;          // may continue in the next chunk: seen again there (carry)
      if(s===0&&!first) continue;                   // may start in the previous chunk: was seen there
      let asset=false; for(const x of EXT) if(buf.compare(x,0,x.length,e,e+x.length)===0) asset=true;
      hit(buf.toString('latin1',s,e),asset,'ascii',buf[e]===47); } // 47 '/': a folder name in the pak index
    if(!utf16) return;
    for(let p=buf.indexOf(NEEDLE16);p!==-1;p=buf.indexOf(NEEDLE16,p+2)){
      let s=p; while(s>=2&&buf[s-1]===0&&isId(buf[s-2])&&p-s<2*MAXID) s-=2; let e=p+6; while(e+1<buf.length&&buf[e+1]===0&&isId(buf[e])&&e-s<2*MAXID) e+=2;
      if(e+1>=buf.length&&!final) continue; if(s<2&&!first) continue;
      let str=''; for(let i=s;i<e;i+=2) str+=String.fromCharCode(buf[i]); hit(str,false,'utf16'); } };
  let first=true;
  st.on('data',chunk=>{ const buf=carry.length?Buffer.concat([carry,chunk]):chunk; scan(buf,false,first); first=false;
    carry=Buffer.from(buf.subarray(Math.max(0,buf.length-CARRY))); done+=chunk.length;
    const pct=Math.floor(done*100/size); if(pct>=lastPct+5){ lastPct=pct; process.stderr.write(`\r  ${pct}%  ${((done/1e6)/((Date.now()-t0)/1000+1e-9)).toFixed(0)} MB/s   `); } });
  st.on('end',()=>{ if(carry.length) scan(carry,true,first); process.stderr.write(`\r  100%  ${((Date.now()-t0)/1000).toFixed(1)} s          \n`); res(); });
  st.on('error',rej); }); }

function normalise(tokens){ // tokens: Map raw -> {n,asset,u16}
  const strip=t=>t.replace(/^(Default__|SKEL_|REINST_)+/,'');
  const m=new Map(); const add=(k,v,cls)=>{ const o=m.get(k)||{n:0,asset:false,cls:false,u16:0,dir:0}; o.n+=v.n; o.asset=o.asset||v.asset; o.cls=o.cls||!!cls; o.u16+=v.u16; o.dir+=v.dir; m.set(k,o); };
  const base=new Map(); for(const [t,v] of tokens){ const k=strip(t); const o=base.get(k)||{n:0,asset:false,u16:0,dir:0}; o.n+=v.n; o.asset=o.asset||v.asset; o.u16+=v.u16; o.dir+=v.dir; base.set(k,o); }
  for(const [t,v] of base){ if(/_C$/.test(t)&&base.has(t.slice(0,-2))) add(t.slice(0,-2),v,true); else add(t,v,false); }
  const dropped=[], kept=new Map();
  for(const [t,v] of m){ let why=null;
    if(t.length<6) why='short';
    else if(!/^RVM_/.test(t)&&!/(^|_)RVM(_|$)/.test(t)) why='noise';
    else if(!v.asset&&!v.cls&&v.dir===v.n) why='folder name only'; // e.g. .../Simulation/RVM_Base/
    if(why) dropped.push([t,why,v]); else kept.set(t,v); }
  for(const [t,v] of [...kept]){ if(v.asset||v.cls) continue;
    for(const u of kept.keys()) if(u!==t&&u.startsWith(t)){ dropped.push([t,'fragment of '+u,v]); kept.delete(t); break; } }
  return {kept,dropped}; }

(async()=>{
  const paks=installed(), listed=masterKeys();
  process.stderr.write(`Installed paks in ${content}:\n`);
  for(const p of paks) process.stderr.write(`  ${listed.has(p.key)?'listed ':'MISSING'}  ${p.dir.padEnd(4)}  ${(p.size/1e9).toFixed(2).padStart(6)} GB  ${p.key}\n`);
  if(opt.list) return;
  let todo;
  if(keys.length){ todo=[]; for(const k of keys){ const p=paks.find(x=>x.key.toLowerCase()===k.toLowerCase()); if(!p){ process.stderr.write(`Not installed: ${k}\n`); process.exitCode=1; continue; } todo.push(p); } }
  else todo=paks.filter(p=>!listed.has(p.key));
  if(!todo.length){ process.stderr.write('Nothing to scan.\n'); return; }
  for(const p of todo){
    process.stderr.write(`Scanning ${p.key} (${(p.size/1e9).toFixed(2)} GB)\n`);
    const tokens=new Map();
    await scanFile(p.file,p.size,(t,asset,enc,dir)=>{ const o=tokens.get(t)||{n:0,asset:false,u16:0,dir:0}; o.n++; if(asset) o.asset=true; if(enc==='utf16') o.u16++; if(dir) o.dir++; tokens.set(t,o); },!!opt.utf16);
    if(opt.raw){ for(const [t,v] of [...tokens].sort((a,b)=>a[0].localeCompare(b[0]))) process.stdout.write(`${p.key}\t${t}\t${v.n}${v.asset?' asset':''}${v.dir?' folder:'+v.dir:''}${v.u16?' utf16:'+v.u16:''}\n`); continue; }
    const {kept,dropped}=normalise(tokens);
    const names=[...kept.keys()].sort((a,b)=>a<b?-1:a>b?1:0);
    for(const t of names){ const v=kept.get(t); process.stdout.write(`${p.key}\t${t}`+(opt.evidence?`\t${v.n} hits${v.asset?' asset':''}${v.cls?' class':''}${v.u16?' utf16:'+v.u16:''}`:'')+'\n'); }
    process.stderr.write(`  ${names.length} classes (${names.filter(t=>kept.get(t).asset).length} seen as .uasset in the pak index)\n`);
    const byWhy={}; for(const d of dropped){ const w=d[1].startsWith('fragment')?'fragment':d[1]; (byWhy[w]=byWhy[w]||[]).push(d); }
    for(const [w,list] of Object.entries(byWhy)){ // binary noise is summarised; anything that looks like a name is listed
      const show=opt.dropped||w==='fragment'||w==='folder name only'?list:list.filter(d=>d[0].length>=8&&d[0].includes('_'));
      process.stderr.write(`  dropped ${list.length} ${w}`+(show.length?': '+show.map(d=>d[0]+(w==='fragment'?' ('+d[1]+')':'')).join(', '):'')+'\n'); }
  }
})().catch(e=>{ console.error(e); process.exit(1); });
