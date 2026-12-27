"""论文附件批量检查。支持本地文件夹、DOI 清单与 Europe PMC 查询。"""
from pathlib import Path
import os,sys,re,json,hashlib,datetime,argparse
from collect import DEFAULT,TABLE,PIC,collect,save
from numeric import inspect_tables
from pictures import checks,preview
from models import review
from report import render

def local(root):
    root=root.resolve()
    if not root.is_dir():raise ValueError('输入目录不存在')
    items=[]
    for d in [root]+sorted(p for p in root.iterdir() if p.is_dir() and p.resolve().is_relative_to(root)):
        files={};skipped=[]
        for p in sorted(d.iterdir()):
            if not p.is_file() or not p.resolve().is_relative_to(root) or p.is_symlink():continue
            if p.suffix.lower() not in TABLE|PIC:skipped.append(p.name);continue
            with p.open('rb') as f:sha=hashlib.file_digest(f,'sha256').hexdigest()
            files[p.name]=dict(sha256=sha,bytes=p.stat().st_size,url='',caption='')
        if files or (skipped and d!=root):
            items.append(dict(title=d.name,doi='',pmc='',status='本地输入，待核版本',files=files,
                         skipped=skipped,errors=[],local=str(d)))
    return dict(query='本地文件夹',time=datetime.datetime.now(datetime.timezone.utc).isoformat(),items=items)

def safe_data(data,base):
    if not re.fullmatch('PMC[0-9]+|',data.get('pmc','')):raise ValueError('无效 PMCID')
    root=base/data['pmc']
    paths=[]
    for name,info in data['files'].items():
        p=root/name
        if p.name!=name or p.is_symlink() or not p.resolve().is_relative_to(base.resolve()):
            raise ValueError('文件路径不在本次材料目录')
        if not p.is_file():data['errors'].append(name+' 文件缺失');continue
        with p.open('rb') as f:
            if hashlib.file_digest(f,'sha256').hexdigest()!=info['sha256']:
                data['errors'].append(name+' 版本变更，跳过');continue
        paths.append(p)
    return paths

def scan(state,out,source=None):
    hits=[];stats=state['items'];media={}
    for i,entry in enumerate(stats,1):
        base=source if source is not None else Path(entry.pop('local'))
        paths=safe_data(entry,base)
        key=f'P{i:03d}';entry['paper']=key
        media[key]=base/entry['pmc']
        def add(hit):
            for ref in hit['refs']:
                f=entry['files'][ref['file']]
                ref['sha256']=f['sha256']
                if f.get('member'):ref['member']=f['member']
                if f.get('caption'):ref['caption']=f['caption']
                # Standard Figure N sheet names only. Keep linked caption explicitly provisional.
                match=re.fullmatch(r'(?i)fig(?:ure)?\.?\s*(\d+)[a-z]?',ref.get('sheet','').strip())
                if match:
                    names=[info['caption'] for filename,info in entry['files'].items()
                           if Path(filename).suffix.lower() in PIC and re.match(r'(?i)fig(?:ure)?\.?\s*'+match[1]+r'\b',info.get('caption',''))]
                    if len(names)==1:ref['caption']='按工作表名推测的图注，待核对。'+names[0]
            hit.update(paper=key,id=f'E{len(hits)+1:05d}')
            hits.append(hit)
        print(key,entry.get('doi') or entry['title'],flush=True)
        entry['numbers']=inspect_tables([p for p in paths if p.suffix.lower() in TABLE],add)
        entry['pictures']=checks([p for p in paths if p.suffix.lower() in PIC],add)
        print(entry['numbers']['values'],'numbers,',entry['pictures']['pairs'],'image pairs',flush=True)
    hits.sort(key=lambda v:(-v['rank'],-v['detail'].get('inliers',0),-v['detail'].get('n',0)))
    state.update(batch=out.name,hits=hits,version='2.0.0',scan_time=datetime.datetime.now(datetime.timezone.utc).isoformat())
    save(out/'audit.json',state)
    return media

def main():
    p=argparse.ArgumentParser(description=__doc__)
    src=p.add_mutually_exclusive_group()
    src.add_argument('--input',type=Path,help='本地材料目录，每个一级子目录对应一篇论文')
    src.add_argument('--query',help='Europe PMC 查询表达式，默认带附件的开放论文')
    src.add_argument('--dois',type=Path,help='UTF-8 文本，每行一个 DOI，显式清单不按地区过滤')
    src.add_argument('--reuse',type=Path,help='复用既有 collection.json 的目录，离线重算')
    p.add_argument('--affiliation',default='',help='可选，检索时要求同一个署名片段包含指定词组')
    p.add_argument('--out',required=True,type=Path)
    p.add_argument('--limit',type=int,default=5,help='搜索留取数，1–100')
    p.add_argument('--with-images',action='store_true',help='向所选视觉模型附前两组图片候选的局部和整图预览')
    p.add_argument('--provider',choices=['none','codex','chat','responses'],default='none')
    p.add_argument('--model',default='')
    p.add_argument('--base-url',default=os.getenv('PAPER_AUDIT_BASE_URL',''))
    p.add_argument('--top',type=int,default=5,help='送模型的候选数，1–15，一次调用')
    args=p.parse_args()
    if args.affiliation:
        args.affiliation=args.affiliation.strip()
        if args.dois or args.input or args.reuse or not re.fullmatch(r"[\w .,()&'/-]{1,150}",args.affiliation):
            p.error('署名过滤只用于检索，请给出 1–150 字的普通词组')
    if args.provider in ('chat','responses') and not args.model:args.model=os.getenv('PAPER_AUDIT_MODEL','')
    if args.provider in ('chat','responses') and (not args.model or not args.base_url):p.error('请提供模型 ID 和 API 根地址')
    if not (1<=args.limit<=100 and 1<=args.top<=15):p.error('复核条数或搜索留取数超限')
    out=args.out.resolve()
    if args.input and out.is_relative_to(args.input.resolve()):p.error('输出目录必须与输入材料分离')
    out.mkdir(exist_ok=True,parents=True)
    source=None
    if args.input:state=local(args.input)
    elif args.reuse:
        state=json.loads((args.reuse/'collection.json').read_text(encoding='utf8'))
        source=args.reuse.resolve()/'sources'
    else:
        expr=args.query or DEFAULT
        if args.dois:
            dois=list(dict.fromkeys(x.strip().lower() for x in args.dois.read_text(encoding='utf-8-sig').splitlines() if x.strip()))
            if not 1<=len(dois)<=50 or any(not re.fullmatch(r'10\.\d{4,9}/[-._a-z0-9/]+',x) for x in dois):
                p.error('单次 1–50 个常用纯 DOI，每行一个，复杂 DOI 请用 --query')
            expr=' OR '.join('DOI:"'+x+'"' for x in dois)
            args.limit=len(dois)
        state=collect(out,expr,args.limit,args.affiliation)
        if args.dois:
            state['not_found']=sorted(set(dois)-{i['doi'] for i in state['items']})
            save(out/'collection.json',state)
        source=out/'sources'
    media=scan(state,out,source)
    state['review']={'provider':args.provider,'count':0,'mode':'未启用模型'}
    status=0
    chosen=[h for h in state['hits'] if h['rank']>=3][:args.top]
    if args.provider!='none' and chosen:
        try:
            imgs=[]
            if args.with_images:
                for h in [v for v in chosen if v['kind']=='图片对齐'][:2]:
                    sizes=next(p for p in state['items'] if p['paper']==h['paper'])['pictures']['sizes']
                    shown=set()
                    for i,r in enumerate(h['refs']):
                        file=r['file'];path=media[h['paper']]/file
                        imgs.append((h['id']+' 位置'+'AB'[i],preview(path,r['xywh'])))
                        if file not in shown and r['mode']!='全图':
                            imgs.append((h['id']+' 整图'+'AB'[i],preview(path,[0,0,*sizes[file]])))
                            shown.add(file)
            state['review']['previews']=[name for name,_ in imgs]
            result=review(chosen,args.provider,args.model,args.base_url,out,imgs)
            for v in chosen:v['review']=result[v['id']]
            state['review'].update(mode='模型提供反例和待查问题，未经人工确认',count=len(result),model=args.model or 'CLI 默认')
        except Exception as exc:
            from urllib.error import HTTPError
            msg=('HTTP '+str(exc.code)) if isinstance(exc,HTTPError) else str(exc)[:160] if isinstance(exc,(ValueError,RuntimeError)) else type(exc).__name__
            state['review'].update(mode='模型复核未完成 '+msg)
            print('Review failed',msg,file=sys.stderr);status=2
    elif args.provider!='none':state['review']['mode']='无优先候选，未调用模型'
    save(out/'audit.json',state)
    render(state,out,media)
    print(len(state['items']),'papers,',len(state['hits']),'signals',out/'report.html',flush=True)
    if not any(i['numbers']['values'] or i['pictures']['pairs'] for i in state['items']):
        print('本批无可评估数据或图对，详见覆盖记录',file=sys.stderr);status=status or 3
    return status
if __name__=='__main__':sys.exit(main())
