"""Offline DOI inventory and optional Crossref metadata verification."""
import argparse
from collections import defaultdict
from datetime import datetime, timezone
import hashlib
import html
import json
from pathlib import Path
import re
import sys
import time
import unicodedata
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, unquote, urlsplit
from urllib.request import Request, HTTPRedirectHandler, build_opener

MAX_CHARS = 4_000_000
MAX_ENTRIES = 20_000
ENDPOINT = 'https://api.crossref.org/works/'
# Deliberately conservative subset. A syntax match does not prove registration.
NAME = re.compile(r'10\.\d{4,9}/[-._;():+/A-Za-z0-9]+', re.ASCII)
HEADING = re.compile(
    r'^\s*#*\s*(?:\d+[.)、]?\s+)?(?:references(?:\s+cited)?|bibliography|works cited|'
    r'literature cited|参考文献|参考资料|引用文献)\s*[:：]?\s*$', re.I)
END = re.compile(
    r'^\s*#*\s*(?:\d+[.)、]?\s+)?(?:acknowledge?ments?|author contributions?|'
    r'supplementary (?:information|materials?)|appendix(?: [a-z])?|funding|competing interests?|'
    r'data availability|supporting information|致谢|附录|作者贡献|补充材料|利益冲突)\s*[:：]?\s*$', re.I)
NUMBER = re.compile(r'^\s*(?:\[(\d{1,5})\]|【(\d{1,5})】|(\d{1,5})[、.)](?!\d)|[（(](\d{1,5})[)）])\s*')
LABEL = re.compile(r'(?i)(?<![\w./])doi\s*[:：]\s*')
# Consume the full URL before considering a bare name, even for a non-resolver host.
TOKEN = re.compile(
    r'(?P<markdown>\[(?P<label>[^\]\r\n]{1,400})\]\((?P<target>[^\s]{1,1500})\))'
    r'|(?P<url>(?:[a-z][a-z+.-]{1,10}://|(?<![\w.@/-])(?:[\w-]{1,63}\.){1,8}[a-z]{2,63}/)'
    r'''[^\s"'<>\[\],，。；、【】“”‘’（）]*)'''
    r'''|(?P<bare>(?<![a-z0-9_./@?&=\-])10\.[0-9]{1,14}/[^\s"'\[\],，。；、【】“”‘’（）]*)''',
    re.I)
YEAR = re.compile(r'(?:1\d{3}|2\d{3})')


def stamp():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def trim(token):
    value = token.rstrip('.,;:。；')
    extra = min(len(value)-len(value.rstrip(')')), max(0,value.count(')')-value.count('(')))
    return value[:-extra].rstrip('.,;:') if extra else value


def identifier(value):
    """Accept a complete common ASCII DOI or an exact resolver URL, never follow it."""
    token = trim(value)
    if not token.lower().startswith('10.'):
        url = urlsplit(token if '://' in token else 'https://' + token)
        if (url.scheme not in ('https', 'http') or url.netloc.lower() not in {'doi.org','dx.doi.org'}
                or not url.path.startswith('/')):
            raise ValueError('链接不是受支持的 DOI 解析器，未提取其中的编号。')
        token = unquote(url.path[1:])
    if (not NAME.fullmatch(token) or len(token) > 255 or token.count('(') != token.count(')')
            or any(k in ('', '.', '..') for k in token.split('/'))
            or re.search(r'10\.\d{4,9}/', token[3:])):
        raise ValueError('编号不完整或超出常用 DOI 识别范围，请对照原件。')
    return token.lower()


def extract(line, issue):
    hits = []
    seen = []
    for match in TOKEN.finditer(line):
        token = match[0]
        if match['bare'] is None and not re.search(r'(?i)(?:doi[.。]|10\.\d{1,14}(?:/|%2f))', token):
            continue
        start = match.start()
        seen.append(start)
        try:
            if match['markdown']:
                token = match['target']
                start = match.start('target')
                doi = identifier(token)
                if re.search(r'(?i)10\.\d+/', match['label']) and identifier(match['label']) != doi:
                    raise ValueError('链接展示编号与目标编号不同，请核对原文。')
            else:
                doi = identifier(token)
        except ValueError as exc:
            issue('rejected', start+1, str(exc))
            continue
        # Do not persist URL query strings, tracking fragments or other text.
        raw = re.split(r'[?#]', trim(token), maxsplit=1)[0]
        hits.append(dict(doi=doi, column=start+1, end_column=start+len(raw), raw=raw))
    starts = set(seen)
    for label in LABEL.finditer(line):
        if label.end() not in starts:
            issue('missing', label.start()+1, 'DOI 标记后没有可直接读取的编号，可能换行或漏排。')
    return hits


def explicit_line(line):
    """Recognise explicit DOI<TAB>title<TAB>year records only, without guessing prose."""
    fields = line.split('\t')
    if len(fields) not in (2,3):
        return None
    head = re.sub(r'(?i)^doi\s*[:：]\s*', '', fields[0].strip())
    if head and not re.match(r'(?i)(?:10\.\d+|(?:https?://)?(?:dx\.)?doi[.])', head):
        return None
    if not head and not (len(fields)==3 and YEAR.fullmatch(fields[2].strip())):
        return None
    return head, fields[1].strip(), fields[2].strip() if len(fields)==3 else ''


def single_doi(line):
    if len(line) > 1500:
        return False
    try:
        identifier(re.sub(r'(?i)^doi\s*[:：]\s*', '', line.strip()))
        return True
    except ValueError:
        return False


def scan_pages(pages):
    """Accept a list of page strings or (one-based page, text) pairs. Never use the network."""
    if isinstance(pages, str):
        pages = [pages]
    material = []
    size = 0
    for n, value in enumerate(pages, 1):
        page, text = (n,value) if isinstance(value,str) else value
        if not isinstance(page,int) or page < 1 or not isinstance(text,str):
            raise ValueError('页码应是正整数，页内容应是文本。')
        size += len(text)
        if size > MAX_CHARS:
            raise ValueError('文本超过 400 万字符，请按章节拆分。')
        material.append((page,text))
    entries, issues, references = [], [], {}
    body_lines = 0
    in_refs = False
    current = None
    gap = False
    count = 0
    number_map = {}
    for page, text in material:
        for lineno, line in enumerate(text.splitlines(), 1):
            if len(entries)+len(issues)+len(references) > MAX_ENTRIES:
                raise ValueError('引用位置和提示超过处理预算，请按章节拆分。')
            if not line.strip():
                gap = True
                continue
            if HEADING.fullmatch(line):
                in_refs = True
                continue
            if in_refs and END.fullmatch(line):
                in_refs, current, number_map = False, None, {}
                body_lines += 1
                continue
            if re.fullmatch(r'(?i)\s*doi\t(?:title|标题|题名)(?:\t(?:year|年份))?\s*', line):
                continue

            def issue(kind, column, detail):
                note = dict(kind=kind,page=page,line=lineno,column=column,detail=detail)
                if current is not None and kind=='missing':
                    # A dangling "DOI:" is often followed by a resolver on the next line.
                    references[current].setdefault('marker',note)
                else:
                    if current is not None and kind=='rejected':
                        references[current]['rejected'] = True
                    issues.append(note)

            numbered = NUMBER.match(line) if in_refs else None
            row = explicit_line(line)
            bare = single_doi(line) if not numbered else False
            if not in_refs and not row and not bare:
                body_lines += 1
            section = 'reference' if in_refs else 'list' if row else 'body'
            if in_refs:
                label = next((v for v in numbered.groups() if v), '') if numbered else ''
                if label and label in number_map:
                    current = number_map[label]
                elif (label or current is None or
                      (not references[current]['label'] and (gap or row or bare and references[current]['standalone']))):
                    count += 1
                    current = count
                    references[current] = dict(page=page, line=lineno, column=len(line)-len(line.lstrip())+1,
                                               label=label, standalone=bool(bare or row), count=0)
                    if label:
                        number_map[label] = current
            gap = False
            given = {}
            if row:
                head, title, year = row
                if not head:
                    issue('missing',1,'清单 DOI 栏为空，保留为未核对项。')
                    continue
                if title:
                    given['title'] = title[:1200]
                    if len(title)>1200:
                        issue('unsupported',len(line.split('\t')[0])+2,'题名超过 1,200 字符，未作题名比较。')
                        given.pop('title')
                if year and YEAR.fullmatch(year):
                    given['year'] = int(year)
                elif year:
                    issue('unsupported',line.rfind('\t')+2,'年份应是四位数，未作年份比较。')
                line = line.split('\t')[0]
            hits = extract(line, issue)
            if len(hits)>1 and given:
                issue('unsupported',1,'同一清单行包含多个编号，未将标题或年份关联到某一个编号。')
                given = {}
            for hit in hits:
                hit.update(page=page,line=lineno,section=section,reference=current if in_refs else None,
                           given=given)
                if in_refs:
                    ref = references[current]
                    ref['count'] += 1
                    hit['reference_label'] = ref['label']
                entries.append(hit)
    if not body_lines and not references:
        for h in entries:
            h['section'] = 'list'
    for ref in references.values():
        if ref['count'] or ref.get('rejected'):
            continue
        if ref.get('marker'):
            issues.append(ref['marker'])
        elif ref['label']:
            issues.append(dict(kind='missing',page=ref['page'],line=ref['line'],column=ref['column'],
                               detail='参考条目 '+ref['label']+' 未读到支持的 DOI，可能本来就没有 DOI。'))
    if len(entries) + len(issues) > MAX_ENTRIES:
        raise ValueError('引用位置和提示超过处理预算，请按章节拆分。')
    grouped = defaultdict(list)
    for hit in entries:
        grouped[hit['doi']].append(hit)
    duplicates = []
    for doi, group in grouped.items():
        unique_refs = {}
        for item in group:
            if item['reference'] is not None:
                unique_refs.setdefault(item['reference'], {k:item[k] for k in
                                       ('page','line','column','reference','reference_label')})
        if len(unique_refs)>1:
            duplicates.append(dict(doi=doi, locations=list(unique_refs.values())))
    summary = dict(mentions=len(entries), unique=len(grouped), duplicate_references=len(duplicates),
                   repeated_mentions=sum(len(group)>1 for group in grouped.values()),
                   missing=sum(v['kind']=='missing' for v in issues),
                   rejected=sum(v['kind']=='rejected' for v in issues))
    return dict(summary=summary,entries=entries,duplicate_references=duplicates,issues=issues)


def scan_text(text):
    return scan_pages(text.split('\f'))


def clean_title(value):
    # Crossref titles can contain formatting. Display plain text, no markup.
    return ' '.join(html.unescape(re.sub(r'<[/!?A-Za-z][^>]{0,200}>', '', value)).split())[:2400]


def title_key(value):
    return ' '.join(re.findall(r'\w+', unicodedata.normalize('NFKC', value).casefold()))


def publication_date(obj):
    if isinstance(obj,dict):
        dates = obj.get('date-parts')
        if isinstance(dates,list) and dates and isinstance(dates[0],list):
            parts = dates[0][:3]
            if parts and all(isinstance(n,int) for n in parts):
                return parts
    return []


def metadata(doi, obj):
    if not isinstance(obj,dict) or str(obj.get('DOI','')).lower()!=doi:
        raise ValueError('Crossref 返回编号与请求不一致。')
    titles = [clean_title(s) for s in obj.get('title',[]) if isinstance(s,str) and s.strip()]
    dates = {field:publication_date(obj.get(field))
             for field in ('published-online','published-print','published','issued')}
    events = []
    for field in ('updated-by','update-to'):
        for event in obj.get(field) or []:
            if not isinstance(event,dict):
                raise ValueError('更新记录格式不支持。')
            target = str(event.get('DOI') or event.get('doi') or '')[:280]
            events.append(dict(field=field,
                direction='有公告更新该条目' if field=='updated-by' else '该条目更新其他作品',
                doi=target, type=str(event.get('type') or '')[:120],
                label=str(event.get('label') or '')[:180], source=str(event.get('source') or '')[:100],
                date=publication_date(event.get('updated'))))
    for name, values in (obj.get('relation') or {}).items():
        if re.search(r'(?i)correct|retract|withdraw|errat|concern|update',name):
            for rel in values:
                if not isinstance(rel,dict):
                    continue
                events.append(dict(field='relation.'+name, direction='其他关联，按关系名核实方向',
                    doi=str(rel.get('id') or '')[:280] if str(rel.get('id-type')).lower()=='doi' else '',
                    type=name, label='', source=str(rel.get('asserted-by') or '')[:100], date=[]))
    return dict(titles=titles, dates={k:v for k,v in dates.items() if v},
                type=obj.get('type') or '', updates=events)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None


def lookup(doi, mailto=''):
    # No resolver URLs or full-text links from the document are ever followed.
    if identifier(doi) != doi:
        raise ValueError('编号格式未通过本地检查。')
    endpoint = ENDPOINT + quote(doi,safe='/')
    url = endpoint + ('?'+urlencode({'mailto':mailto}) if mailto else '')
    row = dict(doi=doi, url=endpoint, checked_at=stamp())
    req = Request(url,headers={'User-Agent':'PaperLens/2.0 (citation metadata audit)',
                               'Accept':'application/json'})
    try:
        with build_opener(NoRedirect).open(req,timeout=16) as response:
            data = response.read(4_000_001)
            if len(data)>4_000_000:
                raise ValueError('元数据超出大小上限。')
        obj = json.loads(data)
        row.update(metadata(doi,obj['message']))
        row.update(status='found',http_status=200,response_sha256=hashlib.sha256(data).hexdigest())
    except HTTPError as exc:
        row.update(http_status=exc.code, status='not_found' if exc.code==404 else 'unavailable',
                   note='Crossref 当前未返回此记录，也可能经其他注册机构登记。' if exc.code==404
                   else f'Crossref HTTP {exc.code}，待重试。')
        exc.close()
    except (URLError, TimeoutError, OSError):
        row.update(status='unavailable',note='网络或服务不可用，未判断。')
    except (ValueError, KeyError, TypeError, AttributeError, RecursionError):
        row.update(status='unavailable',note='元数据过大、格式不支持或 DOI 不一致，未判断。')
    return row


def compare(given, result):
    check = {}
    if 'title' in given:
        titles = result.get('titles',[])
        key = title_key(given['title'])
        candidates = [title_key(s) for s in titles if title_key(s)]
        check['title'] = ('unknown' if not key or not candidates else
                          'match' if key in candidates else 'different')
    if 'year' in given:
        dates = result.get('dates',{})
        years = {value[0] for value in dates.values() if value}
        check['year'] = ('unknown' if not years else 'match' if given['year'] in years else 'different')
    return check


def verify(result, *, online=False, limit=10, mailto=''):
    records = {}
    requests = 0
    unavailable = 0
    halted = False
    for e in result['entries']:
        doi = e['doi']
        if doi not in records:
            if online and requests < limit and not halted:
                if requests:
                    time.sleep(1.05)
                records[doi] = row = lookup(doi, mailto)
                requests += 1
                unavailable = unavailable+1 if row['status']=='unavailable' else 0
                halted = row.get('http_status') in (403,429) or unavailable >= 3
            else:
                state = 'offline' if not online else 'skipped'
                records[doi] = dict(doi=doi, status=state)
        if e['given']:
            e['comparison'] = compare(e['given'], records[doi])
    if halted:
        result['warnings'].append('遇到访问限制或连续三次服务失败，已停止后续联网请求。')
    result['records'] = list(records.values())
    summary = result['summary']
    summary['requests'] = requests
    summary['resolved'] = sum(r['status']=='found' for r in records.values())
    summary['with_updates'] = sum(bool(r.get('updates')) for r in records.values())
    summary['differences'] = sum('different' in e.get('comparison',{}).values() for e in result['entries'])
    return result


def escape(value):
    t = ' '.join(str(value).split())
    return re.sub(r'([\\|<>*_~!#\[\]\x60])',r'\\\1',html.escape(t,quote=False))


def location(e):
    return f"第 {e['page']} 页第 {e['line']} 行第 {e['column']} 列"


def date_str(parts):
    return '-'.join(f'{n:02d}' for n in parts) if parts else '日期未提供'


def markdown(result):
    s = result['summary']
    lines = ['# 参考文献与出版记录核对', '',
             escape(result['file']) + '　' + result['created_at'], '',
             'SHA-256　' + result['sha256'], '',
             f"共 {s['mentions']} 处提及，{s['unique']} 个不同 DOI。"
             f"其中 {s['repeated_mentions']} 个出现多次，{s['duplicate_references']} 个分布在不同参考条目。",
             f"缺失提示 {s['missing']} 处，链接或格式待核 {s['rejected']} 处。"
             f"已发出 {s['requests']} 次查询，匹配 {s['resolved']} 个 DOI，"
             f"有更新关联 {s['with_updates']} 个，给定题名或年份存在差异 {s['differences']} 处。", '',
             '坐标从 1 开始。PDF 按提取的文字行定位，请回原页确认。只有缺少已识别 DOI 的条目会提示缺失，许多出版物本来就没有 DOI。']
    if not result['online']:
        lines += ['','离线核对，未查询 Crossref。']
    if result['warnings']:
        lines += ['', '## 覆盖限制',''] + ['- '+escape(w) for w in result['warnings']]
    if not s['mentions']:
        lines += ['','没有读到支持的 DOI。扫描页、跨行断字、特殊字符和书目排版均可能造成漏识别。']
    if result['duplicate_references']:
        lines += ['', '## 参考表中的重复编号','',
                  '同一作品可在正文多次提及。下列编号只按识别出的不同参考条目计数，需排除分栏错序、参考表重复附录和合法的重复列示。','']
        for row in result['duplicate_references']:
            lines += ['- '+escape(row['doi'])+'　'+'、'.join(location(e) for e in row['locations'])]
    if result['issues']:
        lines += ['', '## 需要回原页的地方','']
        lines += ['- '+location(e)+'　'+escape(e['detail']) for e in result['issues']]
    groups = defaultdict(list)
    for e in result['entries']:
        groups[e['doi']].append(e)
    sections = {'body':'正文','reference':'参考表','list':'清单'}
    decisions = {'match':'匹配','different':'差异待核','unknown':'无法判断'}
    states = {'offline':'离线，未查询','skipped':'预算或服务限制，未查询',
              'not_found':'未查到','unavailable':'查询未完成','found':'已匹配 Crossref 记录'}
    if groups:
        lines += ['','## 逐项核对','',
                  '年份以在线、印刷、出版或发行记录为据。预印本、排期、译名、题名修订和副标题都可能产生差异。']
    for record in result['records']:
        doi = record['doi']
        lines += ['', '### '+escape(doi), '', states[record['status']]+'　'+escape(record.get('note',''))]
        if record.get('url'):
            lines += ['','[Crossref 元数据]('+record['url']+')　'+record['checked_at']]
        if record['status']=='found':
            lines += ['','- 登记标题　'+escape(' / '.join(record['titles']) or '无'),
                      '- 登记时间　'+escape('，'.join(k+' '+date_str(d) for k,d in record['dates'].items()) or '无')]
            if not record['updates']:
                lines.append('- 未读到对应更新关系，仍需查期刊原页。')
            for event in record['updates']:
                lines.append('- '+escape(' · '.join(str(x) for x in (
                    event['direction'],event['field'],event['type'],event['label'],event['doi'],
                    date_str(event['date']),event['source']) if x)))
        lines += ['']
        for e in groups[doi]:
            block = '- '+sections[e['section']]+'　'+location(e)
            if e.get('reference_label'):
                block += '　条目 '+escape(e['reference_label'])
            for name,label in [('title','题名'),('year','年份')]:
                if name in e['given']:
                    block += '　'+label+' '+escape(e['given'][name])+'（'+decisions[e['comparison'][name]]+'）'
            lines.append(block)
    lines += ['', '## 解释边界','',
              '出版更新需核对方向、类型、日期和出版方公告。更新公告可指向原文，公告自身不能据此判为撤稿。应比较引用时点与公告时点。'
              '单凭未查到记录、重复提及、元数据差异或更新关联均不能推断造假或个人责任。']
    return '\n'.join(lines)+'\n'


def process(src, *, online=False,limit=10,mailto=''):
    if not 1 <= limit <= 50:
        raise ValueError('联网上限为 1–50 个不同 DOI。')
    if mailto and (not online or len(mailto)>200 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', mailto)):
        raise ValueError('mailto 仅用于联网，请填写有效邮箱或省略。')
    notes = []
    if not src.is_file() or src.stat().st_size>60_000_000:
        raise ValueError('需要 60 MB 以内的文件。')
    if src.suffix.lower()=='.pdf':
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        from text_audit import get_pages
        pages = get_pages(src,warnings=notes)
    else:
        if src.stat().st_size>4_000_000:
            raise ValueError('纯文本超过 4 MB，请拆分。')
        text = src.read_text(encoding='utf-8-sig')
        if '\x00' in text:
            raise ValueError('请提供 UTF-8 纯文本、TSV 清单或可提取文字的 PDF。')
        pages = text.split('\f')
    with src.open('rb') as f:
        sha = hashlib.file_digest(f,'sha256').hexdigest()
    result = scan_pages(pages)
    result.update(file=src.name,sha256=sha,created_at=stamp(),online=online,
                  limit=limit if online else 0,warnings=notes,pages=len(pages))
    return verify(result,online=online,limit=limit,mailto=mailto)


def main():
    p = argparse.ArgumentParser(description='核对 DOI 提及、参考表与出版更新。默认离线。')
    p.add_argument('file',type=Path,help='UTF-8 文本、DOI 清单、三列 TSV 或 PDF')
    p.add_argument('--out',type=Path,required=True,help='新建 .json 与同名 .md')
    p.add_argument('--online',action='store_true',help='向 Crossref 发送识别出的 DOI')
    p.add_argument('--limit',type=int,default=10,help='最多查询的不同 DOI 数，1–50')
    p.add_argument('--mailto',default='',help='可选联系邮箱，联网时发给 Crossref')
    args = p.parse_args()
    out = args.out
    md = out.with_suffix('.md')
    if out.suffix.lower()!='.json' or any(path.exists() or path.is_symlink() for path in (out,md)):
        p.error('请指定全新的 .json 路径，同名 .md 也不能已存在。')
    try:
        out.parent.mkdir(exist_ok=True,parents=True)
        result = process(args.file,online=args.online,limit=args.limit,mailto=args.mailto)
        doc = markdown(result)
        # Reserve both filenames exclusively, so simultaneous runs cannot clobber a report.
        with out.open('x',encoding='utf8') as dest:
            try:
                with md.open('x',encoding='utf8') as report:
                    json.dump(result,dest,ensure_ascii=False,indent=2)
                    report.write(doc)
            except FileExistsError:
                dest.close()
                out.unlink()
                raise
    except (ValueError,OSError,ImportError) as exc:
        p.error(str(exc))
    print(json.dumps(result['summary'],ensure_ascii=False))
    print(md)


if __name__ == '__main__':
    main()
