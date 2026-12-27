"""Read public Europe PMC metadata. Fetch only media listed in the PMC OA dataset."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from urllib.request import urlopen, Request
from urllib.parse import urlencode, urlsplit, parse_qs, quote, unquote
from urllib.error import HTTPError
import time, json, re, hashlib, datetime, sys, zipfile
from defusedxml import ElementTree as ET

EPM='https://www.ebi.ac.uk/europepmc/webservices/rest/search?'
BASE='https://pmc-oa-opendata.s3.amazonaws.com/'
DEFAULT='JOURNAL:"Nat Commun" AND HAS_SUPPL:y AND OPEN_ACCESS:y AND PUB_TYPE:"Journal Article"'
TABLE={'.xlsx','.xlsm','.csv','.tsv'}
PIC={'.jpeg','.jpg','.tiff','.tif','.png','.webp'}
def save(p,obj):
    tmp=p.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj,ensure_ascii=False,indent=2),encoding='utf8')
    tmp.replace(p)

def request(url,cap=16_000_000):
    for attempt in range(2):
        try:
            with urlopen(Request(url,headers={'User-Agent':'PaperDataAudit/2.0 (research data verification)'}),timeout=32) as r:
                if int(r.headers.get('Content-Length') or 0)>cap: raise ValueError('超过单文件限制')
                b=r.read(cap+1)
                if not b or len(b)>cap: raise ValueError('空文件或超过单文件限制')
                if r.headers.get('Content-Length') and len(b)!=int(r.headers['Content-Length']): raise OSError('传输不完整')
                return b
        except (OSError,HTTPError) as exc:
            if attempt or getattr(exc,'code',500) not in (429,500,502,503,504): raise
            time.sleep(2)

def affiliations(p, phrase=''):
    entries=[a.get('affiliation','') for u in p.get('authorList',{}).get('author',[])
             for a in u.get('authorAffiliationDetailsList',{}).get('authorAffiliation',[])]
    for s in entries+[p.get('affiliation','')]:
        for part in (s or '').split(';'):
            a=re.sub(r'\S+@\S+','',part).strip()
            if a and phrase.casefold() in a.casefold():return a
    return ''

def candidates(query,n,scope=''):
    expr=f'({query}) AND AFF:"{scope}"' if scope else query
    cursor='*'; seen=set(); items=[]; missing=0; examined=0; links=[]
    for _ in range(30):
        url=EPM+urlencode(dict(query=expr,format='json',pageSize=min(60,max(n,6)),resultType='core',cursorMark=cursor))
        page=json.loads(request(url)); links.append(url)
        for r in page['resultList']['result']:
            pmc,doi=r.get('pmcid',''),r.get('doi','').lower()
            key=doi or pmc or r['source']+r['id']
            if key in seen:continue
            seen.add(key);examined+=1
            aff=affiliations(r,scope)
            if scope and not aff:missing+=1;continue
            changes=r.get('commentCorrectionList',{}).get('commentCorrection',[])
            types=r.get('pubTypeList',{}).get('pubType',[])
            status=' '.join(types+[c.get('type','') for c in changes]).lower()
            flag='已撤稿' if ('retracted publication' in status or 'retraction in' in status) else (
                 '有出版记录待核对' if changes or 'retraction' in status or 'erratum' in status else '未检出关联通知，仍需核对')
            items.append(dict(pmc=pmc,doi=doi,title=r.get('title',''),year=r.get('pubYear',''),aff=aff,
                         status=flag,notices=changes,oa=r.get('isOpenAccess')=='Y',errors=[],files={},skipped=[]))
            if len(items)==n:break
        new=page.get('nextCursorMark')
        if not new or new==cursor or len(items)==n:break
        cursor=new;time.sleep(.4)
    return dict(query=expr,found=page['hitCount'],examined=examined,rejected_aff=missing,requests=links,
                time=datetime.datetime.now(datetime.timezone.utc).isoformat(),items=items)

def captions(xml):
    root=ET.fromstring(xml)
    out={}
    for f in root.findall('.//fig')+root.findall('.//supplementary-material'):
        t=' '.join(''.join(el.itertext()) for el in f if el.tag in ['label','caption'])
        for sub in f.iter():
            name=sub.get('{http://www.w3.org/1999/xlink}href','')
            if name and sub.tag in ('graphic','media'):
                caption=t or ' '.join(sub.itertext())
                out[name]=' '.join(caption.split())[:2600]
    return out

def extract_tables(p,folder,name,entry):
    p.setdefault('archives',{})[name]=entry
    used=0
    with zipfile.ZipFile(folder/name) as z:
        if len(z.filelist)>800:raise ValueError('压缩包成员过多')
        for k,item in enumerate(z.infolist()):
            ext=Path(item.filename).suffix.lower()
            if item.is_dir():continue
            if ext not in TABLE or item.file_size>35_000_000 or used+item.file_size>70_000_000 or len(p['files'])>=32:
                p['skipped'].append(name+' / '+item.filename[:150]);continue
            data=z.read(item);used+=len(data)
            # Fixed output names only, never use member paths as destinations.
            label=f"table-{entry['sha256'][:12]}-{k}"+ext
            dst=folder/label
            if dst.is_symlink():raise ValueError('目标链接被拒绝')
            dst.write_bytes(data)
            p['files'][label]=dict(url=entry['url'],member=item.filename,bytes=len(data),caption=entry['caption'],
                                   sha256=hashlib.sha256(data).hexdigest())
    if not used:p['errors'].append(name+' 未取得受支持的内嵌表格')

def fetch(p,folder):
    pmc=p['pmc']
    if not (p['oa'] and re.fullmatch(r'PMC\d+',pmc)):
        p['errors'].append('无开放 PMC 全文或缺少 PMCID');return
    pref=pmc+'.1'
    meta_url=BASE+pref+'/'+pref+'.json'
    meta=json.loads(request(meta_url))
    if not meta.get('is_pmc_openaccess') or meta.get('pmcid')!=pmc or meta.get('is_manuscript'):
        raise ValueError('PMC 第一版非开放出版版本，需人工核查其他版本')
    if p['doi'] and (meta.get('doi') or '').lower()!=p['doi']:raise ValueError('文章 DOI 不一致')
    folder.mkdir(parents=True,exist_ok=True)
    p.update(license=meta.get('license_code'),version=pref,manifest=meta_url)
    if meta.get('is_retracted'):p['status']='已撤稿'
    def part(s):
        ref=urlsplit(s)
        name=unquote(ref.path).rsplit('/',1)[-1]
        if ref.netloc!='pmc-oa-opendata' or unquote(ref.path)!='/'+pref+'/'+name or not re.fullmatch(r'[\w.()+ -]+',name) or name.startswith('.'):
            raise ValueError('附件路径不受支持')
        url=BASE+pref+'/'+quote(name)
        path=folder/name
        if path.is_symlink():raise ValueError('目标链接被拒绝')
        expected=parse_qs(ref.query).get('md5',[''])[0]
        def valid(b):
            return expected and hashlib.md5(b,usedforsecurity=False).hexdigest()==expected
        cached=path.read_bytes() if path.is_file() and path.stat().st_size<=35_000_000 else b''
        data=cached if valid(cached) else request(url,35_000_000)
        if expected and not valid(data):raise ValueError('归档校验值不符')
        if cached!=data:path.write_bytes(data)
        return name,dict(url=url,sha256=hashlib.sha256(data).hexdigest(),bytes=len(data))
    caps={}
    if meta.get('xml_url'):
        try:
            name,info=part(meta['xml_url'])
            p['xml']=info;caps=captions((folder/name).read_bytes())
        except Exception as e:p['errors'].append('图注读取失败 '+str(e))
    refs=meta.get('media_urls',[])
    selected=[]
    for s in refs:
        name=Path(urlsplit(s).path).name
        if Path(name).suffix.lower() not in TABLE|PIC|{'.zip'} or len(selected)>=32:
            p['skipped'].append(name)
        else:selected.append(s)
    def worker(s):
        try:return part(s)
        except Exception as e:return '',Path(urlsplit(s).path).name+' '+str(e)
    with ThreadPoolExecutor(max_workers=3) as pool:
        for name,info in pool.map(worker,selected):
            if name:
                info['caption']=caps.get(name,caps.get(Path(name).stem,''))
                if name.lower().endswith('.zip'):
                    try:extract_tables(p,folder,name,info)
                    except Exception as e:p['errors'].append(name+' '+str(e))
                else:p['files'][name]=info
            else:p['errors'].append(info)
    if not p['files']:p['errors'].append('档案中未获得可读表格或图片')

def collect(out,query,limit,scope=''):
    out.mkdir(parents=True,exist_ok=True)
    state=candidates(query,limit,scope)
    for i,p in enumerate(state['items']):
        print(i+1,p['pmc'],p['doi'],flush=True)
        try:fetch(p,out/'sources'/p['pmc'])
        except Exception as e:p['errors'].append(str(e))
        print('files',len(p['files']),p['errors'][:3],flush=True)
        save(out/'collection.json',state)
    save(out/'collection.json',state)
    return state
if __name__=='__main__':
    collect(Path(sys.argv[1]),sys.argv[2] if len(sys.argv)>2 else DEFAULT,int(sys.argv[3]) if len(sys.argv)>3 else 3)
