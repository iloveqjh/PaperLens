"""PaperLens catalogue. Public Europe PMC metadata and PMC OA manifests only.

The desktop can additionally read open, CC-licensed author manuscripts,
labelled separately. The bundled, unmodified Skill CLI remains publication-only.
"""
import datetime
import hashlib
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlencode, urlsplit

import collect

ISSN = {'Nature': {'0028-0836', '1476-4687'}, 'Science': {'0036-8075', '1095-9203'}}
FORMATS = collect.TABLE | collect.PIC | {'.zip'}
MAX_BYTES = 35_000_000
MAX_BATCH = 1_500_000_000
CC = re.compile(r'CC(?:0| BY(?:-NC)?(?:-ND|-SA)?)', re.I)
DOI = re.compile(r'10\.\d{4,9}/[-._a-z0-9:;()+/]+', re.I)


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def identifiers(text):
    """Parse identifiers, never perform a request to an arbitrary user-provided URL."""
    ids = []
    text = re.sub(r'(?i)\b(doi|pmid)\s*[:：]\s*', r'\1:', text)
    for raw in re.split(r'[\s,，、；]+', text.strip()):
        if not raw:
            continue
        token = unquote(raw.strip('<>《》"“”。').rstrip('.;'))
        if len(token) > 1400:
            raise ValueError('链接太长，请直接粘贴 DOI。')
        if token.lower().startswith(('http://', 'https://', 'www.')):
            url = urlsplit(token if not token.startswith('www.') else 'https://' + token)
            host, path = (url.hostname or '').lower().removeprefix('www.'), url.path.strip('/')
            match = DOI.search(path)
            if match:
                token = match.group()
            elif host == 'nature.com' and re.fullmatch(r'articles/[A-Za-z0-9._-]+', path):
                token = '10.1038/' + path.split('/')[1].removesuffix('.pdf')
            elif host in {'pmc.ncbi.nlm.nih.gov', 'ncbi.nlm.nih.gov', 'europepmc.org'} and re.search(r'(?i)\bPMC[0-9]+\b', path):
                token = re.search(r'(?i)\bPMC[0-9]+\b', path).group()
            elif host == 'pubmed.ncbi.nlm.nih.gov' and path.isdigit():
                token = 'PMID:' + path
            elif host == 'europepmc.org' and re.fullmatch(r'(?i)article/med/\d+', path):
                token = 'PMID:' + path.split('/')[-1]
            else:
                raise ValueError('无法从这个链接识别论文。请提供 DOI、Nature 文章页、Science DOI 链接、PMC 或 PubMed 文章页。')
        token = re.sub('(?i)^doi:', '', token)
        if token.endswith(')') and token.count(')') > token.count('('):
            token = token[:-1]
        if DOI.fullmatch(token) and len(token) <= 225:
            token = token.lower()
        elif re.fullmatch(r'(?i)(?:PMC|PMID:)\d{1,12}', token):
            token = token.upper()
        else:
            raise ValueError('未识别的论文标识，请检查 DOI 和链接，或改用关键词检索。')
        if token not in ids:
            ids.append(token)
    if not 1 <= len(ids) <= 50:
        raise ValueError('一次可查询 1 到 50 个标识。请粘贴 DOI 或支持的论文链接。')
    return ids


def id_query(value):
    if value.startswith('PMC'):
        return 'PMCID:' + value
    if value.startswith('PMID:'):
        return '(EXT_ID:' + value[5:] + ' AND SRC:MED)'
    return 'DOI:"' + value + '"'


def search_query(journal, text):
    if journal not in (*ISSN, 'all'):
        raise ValueError('请选择 Nature、Science 或全部期刊。')
    conditions = ['HAS_SUPPL:y', 'OPEN_ACCESS:y', 'PUB_TYPE:"Journal Article"']
    if journal != 'all':
        conditions.insert(0, f'JOURNAL:"{journal}"')
    if text.strip():
        if len(text) > 450:
            raise ValueError('检索词最多 450 个字符。')
        words = re.findall(r"[\w]+(?:[-'][\w]+)*", text, re.UNICODE)
        if not words:
            raise ValueError('请输入论文题名或关键词。')
        conditions += ['TITLE_ABS:"' + w + '"' for w in dict.fromkeys(words)]
    return ' AND '.join(conditions)


def journal_name(row):
    info = row.get('journalInfo', {}).get('journal', {})
    codes = {info.get('issn'), info.get('essn')} - {None, ''}
    for name, allowed in ISSN.items():
        if codes & allowed:
            return name
    title = info.get('title') or info.get('medlineAbbreviation') or '期刊不明'
    if not codes and title in ('Science (New York, N.Y.)', 'Science', 'Nature'):
        return 'Nature' if title == 'Nature' else 'Science'
    return title + '（ISSN 不符）' if title in ISSN else title


def record(row):
    notices = row.get('commentCorrectionList', {}).get('commentCorrection', [])
    descriptions = row.get('pubTypeList', {}).get('pubType', []) + [c.get('type', '') for c in notices]
    flags = ' '.join(descriptions).lower()
    status = '未检出关联通知，仍需核对'
    if 'retracted publication' in flags or 'retraction in' in flags:
        status = '已撤稿'
    elif notices or 'retraction' in flags or 'erratum' in flags:
        status = '有出版记录待核对'
    return dict(pmc=row.get('pmcid', ''), doi=(row.get('doi') or '').lower(), title=row.get('title') or '无题名',
                journal=journal_name(row), year=row.get('pubYear', ''), status=status, notices=notices,
                oa=row.get('isOpenAccess') == 'Y', files={}, errors=[], skipped=[])


def lookup(source, text, journal, limit):
    ids = identifiers(text) if source == 'doi' else []
    # Keep individual requests short and preserve explicit DOI queries without OA filtering.
    batches = [ids[i:i+5] for i in range(0, len(ids), 5)] or [[]]
    state = dict(time=now(), items=[], requests=[], examined=0, found=0, excluded_journal=0)
    seen, resolved, queries = set(), set(), []
    for group in batches:
        expr = ' OR '.join(map(id_query, group)) if group else search_query(journal, text)
        queries.append(expr)
        cursor = '*'
        for page_no in range(8):
            url = collect.EPM + urlencode(dict(query=expr, format='json', pageSize=10 if group else min(50, max(6,limit)),
                                                resultType='core', cursorMark=cursor))
            payload = json.loads(collect.request(url))
            state['requests'].append(url)
            if not page_no:
                state['found'] += payload['hitCount']
            for row in payload['resultList']['result']:
                state['examined'] += 1
                item = record(row)
                pmid = 'PMID:' + str(row.get('pmid') or (row.get('id') if row.get('source') == 'MED' else ''))
                if group:
                    matches = {item['pmc'], item['doi'], pmid}.intersection(group)
                    if not matches:
                        continue
                    resolved.update(matches)
                elif journal != 'all' and item['journal'] != journal:
                    state['excluded_journal'] += 1
                    continue
                key = item['doi'] or item['pmc'] or pmid
                if key in seen:
                    continue
                state['items'].append(item)
                seen.add(key)
                if not group and len(seen) >= limit:
                    break
            next_cursor = payload.get('nextCursorMark')
            if not next_cursor or next_cursor == cursor or (not group and len(seen) >= limit) or (group and set(group) <= resolved):
                break
            cursor = next_cursor
            time.sleep(.4)
    state['query'] = ' OR '.join(queries)
    state['not_found'] = [i for i in ids if i not in resolved]
    return state


def attachment(ref, folder, prefix):
    u = urlsplit(ref)
    path = unquote(u.path)
    name = path.rsplit('/', 1)[-1]
    if (u.scheme != 's3' or u.netloc != 'pmc-oa-opendata' or path != f'/{prefix}/{name}'
            or not re.fullmatch(r'[\w.()+ ,\-]{1,225}', name) or name.startswith('.')
            or name[-1] in ' .' or re.match(r'(?i)^(CON|NUL|AUX|PRN|COM\d|LPT\d)(\.|$)', name)):
        raise ValueError('归档附件路径不受支持')
    url = collect.BASE + prefix + '/' + quote(name)
    blob = collect.request(url, MAX_BYTES)
    expected = parse_qs(u.query).get('md5', [''])[0]
    if expected and hashlib.md5(blob, usedforsecurity=False).hexdigest() != expected:
        raise ValueError('归档校验值不符')
    with (folder / name).open('xb') as f:
        f.write(blob)
    return name, dict(url=url, bytes=len(blob), sha256=hashlib.sha256(blob).hexdigest())


def fetch(item, out, progress):
    pmc = item['pmc']
    if not (item['oa'] and re.fullmatch('PMC[0-9]+', pmc)):
        item['errors'].append('无开放 PMC 版本，可导入有权使用的本地材料')
        return
    prefix = pmc + '.1'
    url = collect.BASE + prefix + '/' + prefix + '.json'
    manifest = json.loads(collect.request(url))
    if (not manifest.get('is_pmc_openaccess') or manifest.get('pmcid') != pmc or manifest.get('version') != 1
            or item['doi'] and item['doi'] != (manifest.get('doi') or '').lower()):
        raise ValueError('未取得与该记录匹配的 PMC 开放第一版')
    code = (manifest.get('license_code') or '').strip().upper()
    manuscript = bool(manifest.get('is_manuscript'))
    if manuscript and not CC.fullmatch(code):
        raise ValueError('该作者稿未核实 CC 许可，未下载附件')
    edition = '开放作者稿，需与终版核对' if manuscript else '公开发表版'
    item.update(version=prefix+' · '+edition, manifest=url, license=code, manuscript=manuscript)
    if manifest.get('is_retracted'):
        item['status'] = '已撤稿'
    folder = out / 'sources' / pmc
    folder.mkdir(parents=True)
    captions = {}
    if manifest.get('xml_url'):
        try:
            xml, info = attachment(manifest['xml_url'], folder, prefix)
            item['xml'] = info
            captions = collect.captions((folder / xml).read_bytes())
        except Exception as exc:
            item['errors'].append('图注读取失败 ' + str(exc)[:125])
    refs = []
    for ref in manifest.get('media_urls', []):
        name = Path(unquote(urlsplit(ref).path)).name
        if Path(name).suffix.lower() not in FORMATS or len(refs) >= 32:
            item['skipped'].append(name)
        else:
            refs.append(ref)

    def read(ref):
        try:
            return attachment(ref, folder, prefix)
        except Exception as exc:
            return '', Path(urlsplit(ref).path).name + ' ' + str(exc)[:125]

    with ThreadPoolExecutor(max_workers=3) as pool:
        for pos,(name,info) in enumerate(pool.map(read, refs), 1):
            progress(pos, len(refs))
            if not name:
                item['errors'].append(info)
                continue
            info['caption'] = captions.get(name, captions.get(Path(name).stem, ''))
            if name.lower().endswith('.zip'):
                try:
                    collect.extract_tables(item, folder, name, info)
                except Exception as exc:
                    item['errors'].append(name + ' ' + str(exc)[:125])
            else:
                item['files'][name] = info
    if not item['files']:
        item['errors'].append('归档中没有可读取的独立表格或图片。')


def text_paths(state, out):
    """Derive text from this batch's verified XML, separate from the media archive."""
    import jats_text
    paths = {}
    count = 0
    for i, item in enumerate(state['items']):
        xml = item.get('xml')
        if not xml:
            item['extraction'] = dict(status='missing', note='未取得公开 XML，未核对正文')
            continue
        count += 1
        if count > 50:
            item['extraction'] = dict(status='limit', note='仅处理前 50 份 XML，本篇正文未纳入')
            continue
        pmc = item['pmc']
        prefix = pmc + '.1'
        base = collect.BASE + prefix + '/'
        name = unquote(xml.get('url', '').rsplit('/', 1)[-1])
        sha = xml.get('sha256', '')
        if (not item.get('oa') or not re.fullmatch('PMC[0-9]+', pmc)
                or item.get('manifest') != base + prefix + '.json'
                or item.get('manuscript') and not CC.fullmatch(item.get('license', ''))
                or not re.fullmatch(r'[\w(][\w.()+ ,\-]{0,220}\.xml', name, re.I)
                or xml['url'] != base + quote(name) or not re.fullmatch('[0-9a-f]{64}', sha)):
            item['extraction'] = dict(status='failed', note='无法核实公开 XML 来源或校验值，跳过正文')
            continue
        folder = out / 'sources' / pmc
        try:
            dst = jats_text.extract(folder / name, folder / (prefix + '.jats.txt'), expected=sha)
        except ValueError as exc:
            item['extraction'] = dict(status='failed', note='正文提取失败。' + str(exc)[:120])
        except OSError:
            item['extraction'] = dict(status='failed', note='无法读取原件或写入新的正文文件')
        else:
            paths[i] = dst
            item['extraction'] = dict(status='ok', file=dst.relative_to(out).as_posix(),
                                      source_sha256=sha, note='正文来自公开 XML')
    return paths


def online(cfg, out, emit):
    emit(4, '检索 Europe PMC 公开记录')
    state = lookup(cfg['source'], cfg['text'], cfg['journal'], cfg['limit'])
    n = len(state['items'])
    total = 0
    for i,item in enumerate(state['items']):
        def update(done=0, count=1):
            suffix = f' · 附件 {done}/{count}' if done else ''
            emit(10 + int(46 * (i + done/count) / n), f'第 {i+1}/{n} 篇 · {item["journal"]}' + suffix)
        update()
        if total >= MAX_BATCH:
            item['errors'].append('批次已下载 1.5 GB，余下论文未下载')
            continue
        if not re.fullmatch(r'PMC\d+|', item['pmc']):
            item['pmc'] = ''
        try:
            fetch(item, out, update)
        except (OSError, ValueError, KeyError) as exc:
            item['errors'].append('归档读取失败 ' + str(exc)[:170])
        if item['pmc']:
            total += sum(p.stat().st_size for p in (out/'sources'/item['pmc']).glob('*') if p.is_file())
        collect.save(out/'collection.json', state)
    collect.save(out/'collection.json', state)
    return state
