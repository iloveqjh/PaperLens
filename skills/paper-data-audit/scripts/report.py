"""Local HTML. Escape all article, workbook and model text; no remote scripts."""
import html,json,csv
from urllib.parse import quote
from pictures import preview
def e(v):return html.escape(str(v),quote=True)
def safe(v):
    s=str(v);return "'"+s if s.lstrip().startswith(('=','+','-','@')) else s

STYLE="""*{box-sizing:border-box}body{margin:0;color:#193040;background:#f3f5f4;font:15px/1.7 system-ui,'Microsoft YaHei',sans-serif}main{max-width:1100px;margin:auto;padding:32px 5% 80px}header{border-top:5px solid #136c63;padding-top:24px}h1,h2,h3,p{margin:0 0 12px}h1{letter-spacing:-1px;font-size:clamp(27px,4vw,39px)}h2{font-size:21px;margin-top:28px}small,.dim{color:#506573;font-size:13px}a{color:#00665e;text-underline-offset:4px}article,details.panel{background:white;border:1px solid #d7dfdc;border-radius:9px;padding:19px;margin:12px 0;overflow-wrap:anywhere}summary{cursor:pointer;font-weight:600}small{display:block}b.tag{display:inline-block;color:#105d55;background:#e0f2eb;font-size:13px;padding:3px 8px;border-radius:4px;margin-right:9px}h3{font-size:18px}nav,.pair,.metrics{display:flex;gap:12px;flex-wrap:wrap}.metrics{margin:18px 0}.metrics div{flex:1;min-width:120px;border-top:1px solid #c5d3cf;padding:10px 0}.metrics strong{font-size:25px;display:block}select,input{font:inherit;padding:9px 15px;background:white;border:1px solid #a6b8b4;border-radius:6px;max-width:100%}input{flex:1}pre,code{white-space:pre-wrap;font:13px/1.7 Consolas,monospace;word-break:break-all}aside{background:#f6f3e7;padding:15px;border-left:3px solid #af8728;margin:14px 0}.pair>div{flex:1;min-width:min(100%,245px)}.pair svg{width:100%;vertical-align:middle;background:#fafafa;max-height:360px}.mark{display:none}article.on .mark{display:inline}button{background:#0f665b;color:white;padding:7px 12px;border:0;border-radius:4px;cursor:pointer}table{width:100%;font-variant-numeric:tabular-nums;border-collapse:collapse}td,th{padding:6px 12px;text-align:left;border-bottom:1px solid #eee}.scroll{max-height:320px;overflow:auto}.review{padding:12px 15px;background:#edf5f8;margin-top:10px}details+details{margin-top:6px}article[hidden]{display:none}@media print{nav,button{display:none}article{break-inside:avoid}body{background:white}}"""
def document(title,body):
    return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+e(title)+'</title><style>'+STYLE+'</style><main>'+body+'</main></html>'
def stats(items):
    return '<div class="metrics">'+''.join(f'<div>{e(k)}<strong>{e(v)}</strong></div>' for k,v in items)+'</div>'
def pair(h,folder):
    bits=[]
    for i,r in enumerate(h['refs']):
        box=r['xywh'];w,hgt=box[2:];url=preview(folder/r['file'],box)
        pts=''
        for j,point in enumerate(h['detail']['points'][:40]):
            x,y=point[i]
            pts+=f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{max(1,w*.012)}" fill="none" stroke="hsl({j*57%360},100%,62%)" stroke-width="{max(.5,w*.003)}"/>'
        bits.append(f'<div><svg viewBox="0 0 {w} {hgt}"><image href="{url}" width="{w}" height="{hgt}"/><g class="mark">{pts}</g></svg></div>')
    return '<div class="pair">'+''.join(bits)+'</div><button onclick="this.closest(\'article\').classList.toggle(\'on\')">切换对应点标记</button> <span class="dim">同色为对应点，最多显示 40 对。裁切预览未作对齐。</span>'
def render(state,out,media):
    papers=state['items'];hits=state['hits'];rev=state['review']
    title='论文源数据复核'
    batch=state.get('batch',out.name)
    body='<header><small>'+e(state['scan_time'][:10])+'　/　'+e(batch)+'　/　批次报告</small><h1>'+title+'</h1>以下为算法观察。编号只在本批内有效。排序优先展示便于复核的关系，图片匹配点数和名次均不表示不当使用的概率。完整数值、变换矩阵和原件校验值见同目录 audit.json。</header>'
    body+=stats([('纳入记录',len(papers)),('读到数值的论文',sum(bool(i['numbers']['values']) for i in papers)),('比较过图对的论文',sum(bool(i['pictures']['pairs']) for i in papers)),('可优先复核',sum(v['rank']>=3 for v in hits)),('模型复核条数',rev['count'])])
    body+='<p class="dim">'+e(rev['provider'])+'　'+e(rev['mode'])+'　附图 '+str(len(rev.get('previews',[])))+' 张</p>'
    body+='<details class="panel"><summary>检索与检查范围</summary><p>'+e(state['query'])+'</p>数据库返回总数 '+e(state.get('found','—'))+'，逐条查看元数据 '+e(state.get('examined','—'))+'，未通过同一单位字符串筛选 '+e(state.get('rejected_aff','—'))+'。没有表格、无法分图或达到预算的部分不计作无异常。仅检查同篇连续等长行列、部分表格公式和栅格图的几何关系。'
    if state.get('not_found'):body+='<p>未找到 '+e(state['not_found'])+'</p>'
    body+='</details><h2>逐篇覆盖</h2>'
    index={}
    for p in papers:
        k=p['paper'];index[k]=p;num=p['numbers'];pic=p['pictures']
        notes=p['errors']+num['limits']+pic['limits']
        if not num['values']:notes.append('未读到数值')
        if not pic['pairs']:notes.append('没有可比较的图对')
        if p['skipped']:notes.append('未解析的附件 '+', '.join(p['skipped']))
        doi=p.get('doi')
        headline=('<a href="https://doi.org/'+quote(doi,safe='/')+'">'+e(doi)+'</a>') if doi else '本地'
        body+=f'<details class="panel" id="{k}"><summary>{k}　{e(p["title"])}<small>{e(p["status"])} · {num["sheets"]} 张工作表 · {num["values"]:,} 个数字 · {pic["images"]} 张图 · {pic["pairs"]:,} 对比对 · {len(notes)} 条范围说明</small></summary>'
        body+=headline+'　'+e(p.get('version',''))+'　'+e(p.get('license',''))+'<p>'+e(p.get('aff',''))+'</p>'
        for c in p.get('notices',[]):body+='<p>'+e(c.get('type',''))+'　'+e(c.get('reference',''))+'</p>'
        if notes:body+='<aside>'+'<br>'.join(map(e,notes))+'</aside>'
        for f,inf in p['files'].items():
            body+='<p>'+('<a href="'+e(inf['url'])+'">'+e(f)+'</a>' if inf.get('url','').startswith('https://pmc-oa-opendata.s3.amazonaws.com/') else e(f))+(' / '+e(inf['member']) if 'member' in inf else '')+'<small>SHA-256　'+e(inf['sha256'])+'</small></p>'
        body+='</details>'
    body+='<h2>逐条复核</h2><nav><select id="sel"><option value="first">优先复核</option><option value="all">全部关系</option><option value="figure">图片对齐</option><option value="num">数值与公式</option><option value="other">背景与弱信号</option></select><input id="q" placeholder="按编号、表名、DOI 或标签筛选" aria-label="筛选"></nav><p id="count"></p>'
    with (out/'queue.csv').open('w',newline='',encoding='utf-8-sig') as f:
        writer=csv.writer(f);writer.writerow(['批次','证据','文章','DOI','已知状态','队列','类型','可重算事实','原件位置','先排除','人工结果','复核依据'])
        for v in hits:
            key=v['paper'];p=index[key];d=v['detail'];image=v['kind']=='图片对齐';pri='优先复核' if v['rank']>=3 else '背景与弱信号'
            loc=[r.get('member',r['file'])+'  '+(str(r['xywh']) if image else r['sheet']+'!'+r['area']+'  '+r['label']) for r in v['refs']]
            writer.writerow(map(safe,[batch,v['id'],key,p['doi'],p['status'],pri,v['kind'],v['fact'],' ↔ '.join(loc),v['check'],'','']))
            body+=f'<article data-queue="{"first" if v["rank"]>=3 else "other"}" data-kind="{"figure" if image else "num"}"><small>{v["id"]}　·　<a href="#{key}" onclick="document.getElementById(\'{key}\').open=true">{key}　{e(p["doi"])}</a>　·　{e(p["status"])}　·　{pri}</small><h3><b class="tag">{v["kind"]}</b>{e(v["fact"])}</h3>'
            for i,l in enumerate(loc):body+='<p>'+('AB'[i])+'　'+e(l)+'</p>'
            if image:
                body+=pair(v,media[key])+'<small>位置为原图左上角起算的 [x, y, 宽, 高]，单位为像素。仅对齐线索，须对照整图与图注。</small>'
                for caption in dict.fromkeys(r.get('caption','') for r in v['refs']):
                    if caption:body+='<details><summary>图注节选</summary>'+e(caption)+'</details>'
            elif 'A' in d:
                cols=['A','B'] if 'B' in d else ['A']
                body+='<details><summary>查看数值，前 '+str(min(d['n'],100))+' 项</summary><div class="scroll"><table><tr><th>序号</th>'+''.join('<th>'+k+'</th>' for k in cols)+'</tr>'
                for j in range(min(d['n'],100)):
                    body+=f'<tr><td>{j+1}</td>'+''.join('<td>'+e(d[k][j])+'</td>' for k in cols)+'</tr>'
                body+='</table></div></details>'
            else:body+='<pre>'+e(d)+'</pre>'
            if not image:
                for caption in dict.fromkeys(r.get('caption','') for r in v['refs']):
                    if caption:body+='<details><summary>关联说明</summary>'+e(caption)+'</details>'
            body+='<aside>'+e(v['check'])+'</aside>'
            if 'review' in v:
                z=v['review']
                body+='<div class="review"><b>模型复核建议</b><p>'+e(z['explanation'])+'</p><p>待核对　'+e(z['missing'])+'</p>'+e(z['question'])+'</div>'
            body+='</article>'
    body+="""<script>const q=document.getElementById('q'),sel=document.getElementById('sel');function apply(){let n=0;for(const a of document.querySelectorAll('article')){a.hidden=!((sel.value==='all'||[a.dataset.kind,a.dataset.queue].includes(sel.value))&&a.textContent.toLowerCase().includes(q.value.toLowerCase()));if(!a.hidden)n++}document.getElementById('count').textContent=n?'当前显示 '+n+' 条':'本筛选下无候选。请检查逐篇覆盖和其他分类。'}q.oninput=sel.onchange=apply;apply()</script>"""
    (out/'report.html').write_text(document(title,body),encoding='utf8')
