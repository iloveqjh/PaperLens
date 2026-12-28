'use strict';
// Public bibliography and short-lived, administrator-only review transcripts.
// Only the server can register papers. Nothing from an uploaded file is indexed.
const fs=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {createHash,createHmac,randomBytes,randomUUID,createCipheriv,createDecipheriv}=require('node:crypto');
const {normalize}=require('./quota');
const {verifiesPage}=require('./cover-page');
const {readPublic}=require('./public-data');
const {getEmail}=require('./cnki-live');
const DAY=86400000,RETENTION=30*DAY,MAX_ROWS=10000;
const policy='review-2026-12-v1';
const text=(s,n)=>Array.from(String(s||'').replace(/[\p{Cc}\p{Cf}\s]+/gu,' ').trim()).slice(0,n).join('');
const bad=message=>Object.assign(Error(message),{status:400});
function href(value){
  try{const u=new URL(value);if(u.protocol==='https:'&&!u.username&&!u.password&&u.href.length<=2048)return u.href;}catch{}
  return '';
}
function codeOf(value){
  const s=typeof value==='string'?value.trim().toUpperCase().replace(/[\s-]/g,''):'';
  return /^PL[A-F0-9]{12}$/.test(s)?'PL-'+s.slice(2,6)+'-'+s.slice(6,10)+'-'+s.slice(10):'';
}
function cleanReply(raw,keys){
  let val=String(raw||'');
  for(const k of keys)if(k&&typeof k==='string')val=val.replaceAll(k,'[已隐藏]');
  return text(val.replace(/\b(?:sk-|AIza|ghp_)[a-z0-9_.-]+|(?:api[-_ ]?key|authorization|bearer|密码|密钥)\s*[:=：]?\s*\S+/gi,'[已隐藏]'),2400);
}
function paperKey(p){
  if(p.source==='中国知网')return 'cnki:'+p.url;
  if(p.doi)return 'doi:'+p.doi.toLowerCase();
  return 'record:'+(p.openalex||p.pmc||(p.pmid?'pmid:'+p.pmid:'')||p.url);
}
function publicPaper(p){
  const doi=text(p.doi,240).toLowerCase(),url=href(p.url)||href(doi&&'https://doi.org/'+doi);
  const id=paperKey({...p,url,doi});
  const code=codeOf('pl'+createHash('sha256').update('paperlens/paper/v1/'+id).digest('hex').slice(0,12));
  return {code,title:text(p.title,450),doi,url,source:text(p.source,50),authors:text(p.authors,1600),
    journal:text(p.journal,170),date:text(p.date||p.year,18),pdfUrl:p.oa?href(p.pdfUrl):''};
}
const mailRE=/[a-z0-9.!#$%&'*+/=?^_{}~-]+@[a-z0-9.-]+\.[a-z]{2,24}\b/ig;
function authorContacts(row){
  const contacts=[];
  for(const a of row?.authorList?.author||[]){
    const name=text(a.fullName||[a.firstName,a.lastName].filter(Boolean).join(' '),100);
    if(!name)continue;
    for(const aff of a.authorAffiliationDetailsList?.authorAffiliation||[]){
      const mails=String(aff.affiliation||'').match(mailRE)||[];
      if(mails.length!==1||mails[0].length>160)continue;
      if(!contacts.some(c=>c.email===mails[0]))contacts.push({name,email:mails[0]});
    }
  }
  return contacts.slice(0,6);
}
function reviewFocus(v){
  if(v===undefined||v==='')return '';
  if(typeof v!=='string'||Array.from(v).length>20||/[\p{Cc}\uD800-\uDFFF\u202a-\u202e\u2066-\u2069]/u.test(v))
    throw bad('查询要求最多 20 个字，请用一行写完。');
  if(/(?:sk-|AIza|ghp_)[a-z0-9._-]{5,}|(?:密钥|密码|api[-_ ]?key)\s*[:=：]/i.test(v))
    throw bad('请勿在查询要求里输入密钥或密码。');
  return v.trim();
}
function onlyPdf(body){
  const f=body.files?.[0];
  if(!Array.isArray(body.files)||body.files.length!==1||body.source!=='local'||typeof f?.path!=='string'||
     !/^[^\\/\0]{1,220}\.pdf$/i.test(f.path)||typeof f.data!=='string'||f.data.length<12||
     f.data.length>4*Math.ceil(25*1024*1024/3)||f.data.length%4||
     !/^%PDF-[12]\.\d/.test(Buffer.from(f.data.slice(0,16),'base64').toString('latin1')))
    throw bad('每次请上传一份有效的 PDF，最大 25 MB。');
  return [{path:'paper.pdf',data:f.data}];
}
function matchesPaper(doc,p){
  // Only compare the front matter, never a matching title in the bibliography.
  const start=String(doc.text||'').split(/\[PDF 第 2 页\]/)[0].replace(/^\d+\|\s*/gm,'').slice(0,4700);
  const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const title=norm(p.title);
  if(p.doi&&start.toLowerCase().match(/10\.\d{4,9}\/[a-z0-9._;()/:+-]+/gi)?.some(x=>x.replace(/[.;]+$/,'')===p.doi))return true;
  return (title.length>=6&&norm(start).includes(title))||verifiesPage(start,p.title,'');
}
function loadKey(root,hasDb){
  if(!root)return randomBytes(32);
  const file=path.join(root,'desk-key.bin');
  if(!fs.existsSync(file)&&!hasDb)fs.writeFileSync(file,randomBytes(32),{mode:0o600,flag:'wx',flush:true});
  const key=fs.readFileSync(file);
  if(key.length!==32)throw Error('复核记录密钥不可用。');
  return key;
}
function createDesk({dir,clock=Date.now,transport=fetch}={}){
  const root=dir?path.join(dir,'paper-desk'):null;
  if(root)fs.mkdirSync(root,{recursive:true,mode:0o700});
  const filename=root?path.join(root,'reviews.db'):':memory:';
  const key=loadKey(root,!!root&&fs.existsSync(filename));
  const db=new DatabaseSync(filename);
  db.exec('PRAGMA busy_timeout=1000; PRAGMA secure_delete=ON; PRAGMA foreign_keys=ON; PRAGMA cache_size=-2048;'+
    'CREATE TABLE IF NOT EXISTS papers(code TEXT PRIMARY KEY, canonical TEXT NOT NULL, title TEXT NOT NULL, data TEXT NOT NULL, seen INTEGER NOT NULL);'+
    'CREATE INDEX IF NOT EXISTS lastseen ON papers(seen);'+
    'CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY, at INTEGER NOT NULL, code TEXT NOT NULL REFERENCES papers(code), account TEXT NOT NULL, address TEXT NOT NULL, mode TEXT NOT NULL, status TEXT NOT NULL, content BLOB NOT NULL);'+
    'CREATE INDEX IF NOT EXISTS bytime ON reviews(at); CREATE INDEX IF NOT EXISTS bycode ON reviews(code);');
  let closed=false;
  const get=db.prepare('SELECT data,canonical,seen FROM papers WHERE code=?');
  const put=db.prepare('INSERT INTO papers VALUES(?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET title=excluded.title,data=excluded.data,seen=excluded.seen');
  const tag=ip=>createHmac('sha256',key).update('ip/'+ip).digest('hex');
  const lookup=code=>{const row=get.get(codeOf(code));return row?JSON.parse(row.data):null;};
  function register(items){
    db.exec('BEGIN IMMEDIATE');
    try{
      const rows=items.map(p=>{
        const item=publicPaper(p),prior=get.get(item.code),data=JSON.stringify(item);
        const id=paperKey({...p,url:item.url,doi:item.doi});
        if(!item.url||!item.title||prior&&prior.canonical!==id)return {...p,code:''};
        if(!prior||prior.data!==data||clock()-prior.seen>DAY)put.run(item.code,id,item.title,data,clock());
        return {...p,code:item.code};
      });
      db.exec('COMMIT');return rows;
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  const cache=new Map();
  async function contacts(p,signal){
    if(p.source!=='中国知网'&&!/^10\.\d{4,9}\/[a-z0-9._;()/:+-]+$/i.test(p.doi))return [];
    const old=cache.get(p.code);
    if(old&&old.until>clock())return old.rows;
    if(p.source==='中国知网'){
      const rows=await getEmail(p.url,transport,signal);
      if(cache.size>=256)cache.delete(cache.keys().next().value);
      cache.set(p.code,{until:clock()+DAY,rows});return rows;
    }
    const q=new URLSearchParams({query:'DOI:"'+p.doi+'"',resultType:'core',format:'json',pageSize:'3'});
    const response=await readPublic('https://www.ebi.ac.uk/europepmc/webservices/rest/search?'+q,{signal,transport,timeout:7500,max:800000});
    const row=response?.resultList?.result?.find(r=>String(r.doi||'').trim().toLowerCase()===p.doi);
    const rows=authorContacts(row);
    if(cache.size>=256)cache.delete(cache.keys().next().value);
    cache.set(p.code,{until:clock()+DAY,rows});return rows;
  }
  function seal(id,obj){
    const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce);
    cipher.setAAD(Buffer.from(id));
    const data=Buffer.concat([cipher.update(JSON.stringify(obj),'utf8'),cipher.final()]);
    return Buffer.concat([nonce,cipher.getAuthTag(),data]);
  }
  function open(id,bytes){
    const dec=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
    dec.setAAD(Buffer.from(id));dec.setAuthTag(bytes.subarray(12,28));
    return JSON.parse(Buffer.concat([dec.update(bytes.subarray(28)),dec.final()]).toString('utf8'));
  }
  function prune(){
    db.prepare('DELETE FROM reviews WHERE at<=?').run(clock()-RETENTION);
    db.prepare('DELETE FROM reviews WHERE id IN (SELECT id FROM reviews ORDER BY at DESC,rowid DESC LIMIT -1 OFFSET ?)').run(MAX_ROWS);
    db.prepare('DELETE FROM papers WHERE seen<? AND NOT EXISTS (SELECT 1 FROM reviews WHERE reviews.code=papers.code)').run(clock()-90*DAY);
    db.exec('DELETE FROM papers WHERE code IN (SELECT code FROM papers WHERE NOT EXISTS (SELECT 1 FROM reviews WHERE reviews.code=papers.code) ORDER BY seen DESC LIMIT -1 OFFSET 100000)');
  }
  prune();
  db.exec("UPDATE reviews SET status='interrupted' WHERE status='running'");
  const timer=setInterval(()=>{try{prune();}catch{console.warn('Review retention cleanup failed');}},3600000);timer.unref();
  const add=db.prepare("INSERT INTO reviews VALUES(?,?,?,?,?,?,'running',?)");
  const finish=db.prepare("UPDATE reviews SET status=?,content=? WHERE id=? AND status='running'");
  function start({account,ip,mode,code,focus,keys}){
    const id=randomUUID(),base={ip:normalize(ip),request:cleanReply(focus,keys),policy};
    const at=clock();
    add.run(id,at,code,account,tag(base.ip),mode,seal(id,base));
    if(db.prepare('SELECT count(*) AS n FROM reviews').get().n>MAX_ROWS)prune();
    return (result,state)=>{
      const item=result?.items?.[0],out={...base,answer:'',rules:[],pages:[]};
      if(result){
        const review=item?.aiReview;
        const lines=[result.aiSummary,review?.scope,review?.alternative,review?.question];
        out.answer=cleanReply(lines.filter(Boolean).join(' · '),keys);
        out.rules=(result.findings||[]).slice(0,12).map(f=>cleanReply([f.title,f.location].filter(Boolean).join(' · '),keys).slice(0,140));
        out.pages=(item?.vision?.pages||[]).filter(Number.isSafeInteger).slice(0,48);
      }
      finish.run(state,seal(id,out),id);
    };
  }
  function records({action='list',id,query='',page=1,group=false}={}){
    const since=clock()-RETENTION;
    if(action==='detail'||action==='delete'){
      if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw bad('记录编号错误。');
      if(action==='delete')return {deleted:db.prepare('DELETE FROM reviews WHERE id=?').run(id).changes===1};
      const r=db.prepare('SELECT id,account,mode,at,status,code,content FROM reviews WHERE id=? AND at>?').get(id,since);
      if(!r)throw bad('记录已过期或已删除。');
      const {content,...meta}=r;
      return {...meta,paper:lookup(r.code),...open(id,content)};
    }
    if(action!=='list'||typeof query!=='string'||query.length>120||!Number.isSafeInteger(page)||page<1||page>100000||typeof group!=='boolean')throw bad('请检查搜索条件。');
    const q=query.trim(),ip=normalize(q);
    const where=' FROM reviews r JOIN papers p ON r.code=p.code WHERE r.at>?'+
      (ip?' AND r.address=?':q?' AND (instr(lower(r.account),lower(?))>0 OR instr(lower(p.title),lower(?))>0 OR instr(r.code,upper(?))>0)':'');
    const binds=[since,...(ip?[tag(ip)]:q?[q,q,codeOf(q)||q]:[])];
    const statement=group?'SELECT r.code,p.title,count(*) AS uses,count(DISTINCT r.account) AS readers,max(at) AS at'+where+' GROUP BY r.code':
      'SELECT id,at,r.code,p.title,account,mode,status'+where;
    const totals=db.prepare('SELECT count(*) AS reviews,count(DISTINCT r.code) AS papers,count(DISTINCT r.account) AS users'+where).get(...binds);
    const items=db.prepare(statement+' ORDER BY at DESC,'+(group?'r.code':'r.rowid')+' DESC LIMIT 15 OFFSET ?').all(...binds,(page-1)*15);
    return {...totals,items,group,page,pageSize:15};
  }
  return {lookup,register,contacts,start,records,close(){if(!closed){closed=true;clearInterval(timer);db.close();}}};
}
module.exports={createDesk,policy,reviewFocus,onlyPdf,matchesPaper,codeOf,authorContacts};
