"""Offline review of submitted documents. No network, model calls or persistence of full text."""
import argparse
from pathlib import Path
import json
import re
import citation_audit
import text_audit
import stat_report


def spot(site):
    return f"第 {site['page']} 页 · 提取行 {site['line']}"


def analyze(paths, ids=None):
    paths = list(map(Path, paths))
    cache = {}
    text = text_audit.audit_texts(paths, cache=cache)
    if ids is None:
        ids = [i['id'] for i in text['items']]
    if len(ids) != len(paths):
        raise ValueError('材料编号与文件数量不匹配。')
    names = {i['id']: key for i, key in zip(text['items'], ids)}
    docs, hits = [], []

    def push(kind, title, paper, location, detail, review, priority):
        hits.append(dict(id=f"I{len(hits)+1:05d}", kind=kind, title=title, paper=paper,
                         location=location, detail=detail, review=review, priority=priority, images=[]))

    for item, paper in zip(text['items'], ids):
        doc = {**item, 'paper':paper, 'checks':[], 'citations':None, 'read':0}
        docs.append(doc)
        if not item['sha256']:
            continue
        # Stay with the exact bytes that were used to locate text matches.
        original = next((v for v in cache.values() if v[3] == item['sha256']), None)
        if not original:
            doc['warnings'].append('未能复用同一份文字，跳过统计和引文核对。')
            continue
        pages = original[0]
        doc['read'] = sum(len(p.strip()) for p in pages)
        if not doc['read']:
            continue
        checks, clipped = stat_report.scan(pages)
        doc['checks'] = checks
        if clipped:
            doc['warnings'].append('每份材料最多核对 300 条 t 检验。')
        for check in checks:
            if check['compatible'] == []:
                push('统计报告', 't 值与报告的 p 值需要核对', paper, spot(check), check['detail'],
                     '回看排版和原始输出，检查自由度、检验方向、校正、置换或非标准统计方法。', True)
        try:
            refs = citation_audit.scan_pages(pages)
        except ValueError as exc:
            doc['warnings'].append('引文检查未完成。' + str(exc))
            continue
        doc['citations'] = refs
        if refs['issues']:
            doc['warnings'].append(f"有 {len(refs['issues'])} 个引文解析提示，见 JSON。")
        for row in refs['duplicate_references']:
            loc = row['locations']
            push('引文条目', '不同参考条目出现同一 DOI', paper,
                 ' ↔ '.join(spot(v) for v in loc[:4]), '重复标识为 '+row['doi']+'。',
                 '核对条目边界、引用目的和题录。正文多次引用同一文献很常见，不能据此判定引用操纵。', False)

    for h in text['findings']:
        a,b = h['left'],h['right']
        def where(s):
            return names[s['id']]+' · '+spot(s)+' · '+s['section']
        phrase = a.get('excerpt') or b.get('excerpt')
        detail = h['detail'] + (' 定位短语为“'+phrase+'”。' if phrase else '') + ' '.join(h['reasons'])
        push('文字重合', f"两处连续重合 {h['chars']} 个规范化字符", names[a['id']],
             where(a)+' ↔ '+where(b), detail, h['review'], h['priority'])
    hits.sort(key=lambda h: not h['priority'])
    summary = dict(files=len(docs), readable=sum(bool(d['read']) for d in docs),
        checks=sum(len(d['checks']) for d in docs), t_flags=sum(h['kind']=='统计报告' for h in hits),
        t_unchecked=sum(c['compatible'] is None for d in docs for c in d['checks']),
        dois=sum(d['citations']['summary']['unique'] for d in docs if d['citations']),
        duplicates=sum(h['kind']=='引文条目' for h in hits), overlaps=len(text['findings']),
        priority=sum(h['priority'] for h in hits))
    return dict(version='3.0',summary=summary,documents=docs,findings=hits,text=text,
                warnings=text['warnings'])


def coverage(doc):
    if not doc['read']:
        return '无可读取的正文'
    refs=doc['citations']
    count = str(refs['summary']['unique'])+' 个 DOI' if refs else '引文未核对'
    return f"提取 {doc['read']:,} 字符 · {count} · 识别 {len(doc['checks'])} 条 t 检验"


def esc(s):
    return re.sub(r"([\\\x60~*_\[\]()<>#|!$&])", r"\\\1", " ".join(str(s).split()))


def markdown(result):
    s=result['summary']
    lines = ['# 论文综合复核 · 本地初筛','',
             f"可读文字 {s['readable']}/{s['files']} 份。列出文字重合 {s['overlaps']} 处，"
             f"同一 DOI 分列不同参考条目 {s['duplicates']} 组。识别 t 检验 {s['checks']} 条，"
             f"其中 {s['t_unchecked']} 条未能计算，{s['t_flags']} 条需要核对。", '',
             '页码从 1 开始，行号按提取文本计。仅比较本次材料，未查网络、全文库、伦理文件或出版状态。'
             '程序只检索特定格式和关系。无命中不能排除问题，命中不说明原因、责任或意图。', '',
             '## 逐份覆盖','']
    for d in result['documents']:
        lines += [f"- {d['paper']}　{esc(d['file'])}　{coverage(d)}"]
        for note in d['warnings']:
            lines.append('  - '+esc(note))
    lines+=['','## 待核对的位置','']
    for hit in result['findings']:
        lines += [f"### {hit['id']}　{hit['title']}",'',hit['location']+'　'+hit['paper'],'',
                  esc(hit['detail']),'',esc(hit['review']),'']
    lines += ['## 统计量复算记录','']
    for d in result['documents']:
        for c in d['checks']:
            lines.append(f"- {d['paper']}　{spot(c)}　{esc(c['detail'])}")
    lines += ['', '各 DOI、解析提示、文件哈希和检验边界见 integrity.json。', '',
              '后续请逐项记录原文主张、版本、直接证据、正常解释、反证、未覆盖材料及待确认问题。', '',
              '---','',text_audit.markdown(result['text'])]
    return '\n'.join(lines)


def write(result, folder):
    for filename,content in [('integrity.json',json.dumps(result,ensure_ascii=False,indent=2)),
                             ('integrity.md',markdown(result))]:
        with (Path(folder)/filename).open('x',encoding='utf-8') as f:
            f.write(content+'\n')


def main():
    parser=argparse.ArgumentParser(description='本地文字、DOI 条目和 t 检验复核')
    parser.add_argument('paths',nargs='+',type=Path)
    parser.add_argument('--out',type=Path,required=True)
    args=parser.parse_args()
    try:
        result=analyze(args.paths)
        args.out.mkdir(parents=True,exist_ok=False)
        write(result,args.out)
    except (OSError,ValueError) as exc:
        parser.error(str(exc))
    print(json.dumps(result['summary'],ensure_ascii=False))
    return 0 if result['summary']['readable'] else 3


if __name__=='__main__':
    raise SystemExit(main())
