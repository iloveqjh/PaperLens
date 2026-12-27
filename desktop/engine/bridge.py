"""One UTF-8 JSON request per process. Progress frames begin with @."""
import base64
import contextlib
from functools import lru_cache
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from decimal import Decimal, localcontext
from pathlib import Path
from urllib.error import HTTPError, URLError

HERE = Path(__file__).resolve().parent
BASE = HERE.parent.parent if (HERE.parent/'build.ps1').is_file() else HERE.parent
SKILL = BASE / 'skills' / 'paper-data-audit'
sys.path[:0] = [str(HERE), str(SKILL / 'scripts')]
import audit
import collect
import models
import report
from pictures import preview
from openpyxl.utils import get_column_letter, coordinate_to_tuple
import materials
import catalog

def frame(**values):
    sys.__stdout__.write('@' + json.dumps(values, ensure_ascii=False) + '\n')
    sys.__stdout__.flush()


def emit(percent, text):
    frame(percent=percent, text=text)


def explain(exc, key=''):
    if isinstance(exc, HTTPError):
        hint = {400:'请核对模型名称与接口协议。', 401:'请核对 API Key。',403:'请核对访问权限。',
                404:'请核对接口根地址及模型。',429:'请求过多或额度不足，请稍后再试。'}
        msg = f'HTTP {exc.code}。' + hint.get(exc.code, '请稍后重试。')
    elif isinstance(exc, (URLError, TimeoutError, subprocess.TimeoutExpired)):
        msg = '网络或服务暂时不可用，请检查连接后重试。'
    elif isinstance(exc, (json.JSONDecodeError, KeyError, IndexError, TypeError, AttributeError)):
        msg = '返回的格式不符合预期，请核对接口类型和模型输出。'
    elif isinstance(exc, (UnicodeError,)):
        msg = '编码不兼容，请使用 UTF-8 文本。'
    elif isinstance(exc, (ValueError, RuntimeError, OSError)):
        msg = str(exc)[:265]
    else:
        msg = type(exc).__name__ + '，请检查材料格式和运行组件。'
    return safe_message(msg.replace(key, '***') if key else msg)


def safe_message(message):
    """Parser exceptions may include a partial absolute filename or a user profile."""
    if 'cannot identify image file' in message:
        return message.split('cannot identify image file')[0] + '图片无法解码'
    return re.sub(r"(?i)(?:[a-z]:[\\/]|\\\\|/(?:users|home|var|tmp)/).*", '（省略本机路径）', message)


def safe_state(state):
    for paper in state['items']:
        paper['errors'] = [safe_message(message) for message in paper['errors']]
        for key in ('numbers','pictures'):
            limits = paper.get(key, {}).get('limits')
            if limits:
                paper[key]['limits'] = [safe_message(message) for message in limits]


class Progress(io.TextIOBase):
    def __init__(self, total):
        self.total = total

    def write(self, text):
        if re.fullmatch(r'P\d{3}', text):
            idx = int(text[1:])
            if 1 <= idx <= self.total:
                emit(58 + int((idx-1)*20/self.total), f'逐组检查表格与图片 · {idx}/{self.total}')
        return len(text)


def scan_materials(state, out, source):
    # The Skill normally saves an intermediate audit. Here we defer that write until
    # parser errors have been sanitised, then commit the model-independent evidence.
    save = audit.save
    try:
        audit.save = lambda path, state: None
        with contextlib.redirect_stdout(Progress(len(state['items']))):
            mapping = audit.scan(state, out, source)
    finally:
        audit.save = save
    safe_state(state)
    collect.save(out/'audit.json',state)
    return mapping


def configure(obj):
    cfg = dict(source='search', provider='none', key='', text='', journal='all', paths=[], limit=5,
               top=5, model='', base='', codex='', images=False, out='')
    cfg.update(obj)
    for name in ('source', 'provider', 'journal', 'key', 'model', 'codex', 'base', 'out', 'text'):
        cfg[name] = (cfg[name] or '').strip()
    if cfg['provider'] not in ('none','chat','responses','codex'):
        raise ValueError('不支持的模型接口。')
    if cfg['source'] not in ('local','search','doi','demo','test'):
        raise ValueError('不支持的材料来源。')
    if cfg['source'] == 'demo':
        cfg.update(provider='none', key='', images=False)
    if not 1 <= cfg['limit'] <= 100 or not 1 <= cfg['top'] <= 15:
        raise ValueError('检索篇数为 1–100，模型复核为 1–15 条。')
    if cfg['source'] == 'search' and re.match(r'(?i)^(?:https?://|doi[:：]|10\.\d{4,9}/|PMC\d+|PMID:)', cfg['text']):
        cfg['source'] = 'doi'
    return cfg


def run_model(cfg, chosen, root, imgs):
    provider = cfg['provider']
    if provider == 'none':
        raise ValueError('本机筛查无需连接模型。')
    if provider == 'codex' and cfg['codex']:
        file = Path(cfg['codex'])
        if not (file.is_absolute() and file.name.lower() == 'codex.exe' and file.is_file()):
            raise ValueError('请指定正确的 Codex CLI 可执行文件。')
        os.environ['PATH'] = str(file.parent) + os.pathsep + os.environ.get('PATH', '')
        if not shutil.which('codex') or Path(shutil.which('codex')).resolve() != file.resolve():
            raise ValueError('CLI 路径与所选文件不一致。')
    key = cfg['key'] if provider in ('chat', 'responses') else ''
    if key:
        if not key.isascii() or any(c.isspace() for c in key):
            raise ValueError('API Key 不应包含空格、换行或非 ASCII 字符。')
        os.environ['PAPER_AUDIT_KEY'] = key
    try:
        results = models.review(chosen, provider, cfg['model'], cfg['base'], root, imgs)
        if key and key in json.dumps(results, ensure_ascii=False):
            raise ValueError('已忽略含敏感字段的响应。')
        return results
    finally:
        os.environ.pop('PAPER_AUDIT_KEY', None)


def test_connection(cfg):
    item = dict(id='E00001', kind='平移', fact='模拟数据，A 减 2 与 B 一致。', refs=[],
                detail={'n':2,'A':['2.13','2.54'],'B':['0.13','0.54']})
    emit(15, '发送一条合成样本，检查接口和输出格式')
    with tempfile.TemporaryDirectory() as folder:
        run_model(cfg, [item], Path(folder), [])
    emit(100, '已收到可解析的复核意见')


def review(state, cfg, media, out):
    provider = cfg['provider']
    review = dict(provider=provider, count=0, mode='本机复核')
    state['review'] = review
    if provider == 'none':
        return
    chosen = [h for h in state['hits'] if h['rank'] >= 3][:cfg['top']]
    if not chosen:
        review['mode'] = '没有优先线索，未调用模型'
        return
    emit(83, f'请模型复核 {len(chosen)} 条线索')
    try:
        imgs = []
        if cfg['images']:
            for h in [v for v in chosen if v['kind']=='图片对齐'][:2]:
                sizes = next(p for p in state['items'] if p['paper']==h['paper'])['pictures']['sizes']
                seen = set()
                for i,r in enumerate(h['refs']):
                    path = media[h['paper']] / r['file']
                    imgs.append((h['id']+' 位置'+'AB'[i],preview(path,r['xywh'])))
                    if path not in seen and r['mode'] != '全图':
                        imgs.append((h['id']+' 整图'+'AB'[i],preview(path,[0,0,*sizes[r['file']]])))
                        seen.add(path)
        review['previews'] = [name for name,_ in imgs]
        results = run_model(cfg, chosen, out, imgs)
        for h in chosen:
            h['review'] = results[h['id']]
        review.update(mode=f'模型已复核 {len(results)} 条，建议待确认', count=len(results), model=cfg['model'] or 'CLI 默认')
    except Exception as exc:
        review.update(failed=True, mode='模型未完成，本机结果已保留。' + explain(exc, cfg['key']))


def loc(ref):
    name = ref.get('member', ref['file'])
    if ref.get('caption','').startswith('原 PDF 第 '):
        name = ref['caption'].split('。',1)[0] + ' · ' + name
    if 'xywh' in ref:
        return name + ' · ' + ref['mode'] + ' ' + str(ref['xywh'])
    return name + ' · ' + ref['sheet'] + '!' + ref['area']


def relative_cell(ref, i):
    row, col = coordinate_to_tuple(ref['area'].split(':')[0])
    if ref['axis'] == '列':
        row += i
    else:
        col += i
    return get_column_letter(col) + str(row)


def discrepancy(hit):
    data = hit['detail']
    i = data['exceptions'][0] - 1
    a, b = (relative_cell(ref, i) for ref in hit['refs'])
    first, second = hit['refs']
    if first['file'] != second['file']:
        a = first['file']+' / '+first['sheet']+'!'+a
        b = second['file']+' / '+second['sheet']+'!'+b
    elif first['sheet'] != second['sheet']:
        a, b = first['sheet']+'!'+a, second['sheet']+'!'+b
    av, bv = Decimal(data['A'][i]), Decimal(data['B'][i])
    offset = Decimal(data['delta'])
    with localcontext() as ctx:
        ctx.prec = 320
        prediction = av + offset
        diff = bv - prediction
        title = f'{b} ' + ('多了 ' if diff > 0 else '少了 ') + str(abs(diff))
        sign = '−' if offset < 0 else '+'
        rule = 'B = A' if re.fullmatch(r'A\d+',a) and re.fullmatch(r'B\d+',b) else '后者 = 前者'
        detail = (f"{data['matched']}/{data['n']} 对满足 {rule} {sign} {abs(offset):f}。"
                  f"按此关系，{a} 为 {av}，{b} 应为 {prediction}，实际为 {bv}。")
    if len(data['exceptions']) > 1:
        detail += f"共 {len(data['exceptions'])} 个例外，以上显示首个。"
    sample = {'from':a, 'to':b, 'value':str(av), 'expected':str(prediction),
              'actual':str(bv), 'difference':format(diff, '+f')}
    return title, detail, sample


def finding(h, media, out, index):
    title, detail, images = h['kind'], h['fact'], []
    extra = {}
    if title == '局部恒差' and h['detail'].get('exceptions'):
        title, detail, extra['sample'] = discrepancy(h)
    elif 'A' in detail and 'B' in detail and len(h['refs']) == 2:
        detail += '。式中 A、B 分别指左、右两个范围。'
    if title == '图片对齐':
        if h['detail'].get('exact'):
            title = '两处图像的像素完全相同'
        if index < 100:
            folder = out/'previews'
            folder.mkdir(exist_ok=True)
            for j,ref in enumerate(h['refs']):
                path = folder / f"{h['id']}-{j}.png"
                uri = preview(media[h['paper']]/ref['file'], ref['xywh'])
                path.write_bytes(base64.b64decode(uri.split(',',1)[1],validate=True))
                images.append(path.relative_to(out).as_posix())
    advice = h['check']
    if 'review' in h:
        v = h['review']
        advice += '\n模型建议　' + v['explanation'] + '\n待核对　' + v['missing'] + '\n' + v['question']
    return dict(id=h['id'], title=title, kind=h['kind'], paper=h['paper'],
                location=' ↔ '.join(loc(r) for r in h['refs']), detail=detail,
                review=advice, priority=h['rank']>=3, images=images, **extra)


def display(state, cfg, media, out):
    hits, items = state['hits'], state['items']
    num = sum(p['numbers']['values'] for p in items)
    pairs = sum(p['pictures']['pairs'] for p in items)
    priority = sum(h['rank'] >= 3 for h in hits)
    records, warnings = [], list(state.get('gaps', []))
    xml = [p['extraction']['status'] for p in items if 'extraction' in p]
    if xml:
        if 'ok' in xml:
            warnings.append('XML 行号对应提取的 TXT 文件，不代表原文页码。')
        for code, reason in [('missing','未取得公开 XML'), ('failed','正文提取失败'), ('limit','超出前 50 份 XML 的处理范围')]:
            if code in xml:
                warnings.append(f'{xml.count(code)} 篇{reason}，见各篇记录。')
    for p in items:
        nums, pics = p['numbers'], p['pictures']
        info = [p['journal'], p.get('year'), p.get('version'), p.get('license'), p['status'],
                f"{nums['values']:,} 个数值 · {pics['images']} 张图 · {pics['pairs']:,} 对比对"]
        if p['errors'] and 'pdf' not in p:
            info.append('。'.join(p['errors'][:2])[:280])
        if p['skipped']:
            info.append(f"另有 {len(p['skipped'])} 个文件未解析")
        limits = nums['limits'] + pics['limits']
        if limits and 'pdf' not in p and cfg['source'] != 'demo':
            info.append(f'{len(limits)} 条覆盖说明见详报')
        if 'extraction' in p:
            info.append(p['extraction']['note'])
        records.append(dict(paper=p['paper'], title=p['title'], doi=p['doi'],
                            journal=p['journal'], note=' · '.join(str(e) for e in info if e)))
        if p.get('extraction', {}).get('file'):
            records[-1]['text_file'] = p['extraction']['file']
            records[-1]['note'] += ' · ' + records[-1]['text_file']
    if cfg['source']=='demo':
        title = '模拟样本 · 12 行数据与两张图'
        summary = '11 行符合 A − 2 = B。第 9 行相差 0.01，两张纹理图像素相同。'
    elif not items:
        title = '没有找到匹配的论文'
        summary = '可缩短关键词、换用英文题名或直接导入本地表格与图片。'
    else:
        section = cfg['journal'] if cfg['source']=='search' and cfg['journal']!='all' else '批量复核'
        title = items[0]['title'] if len(items)==1 else f"{section} · {len(items)} 组材料"
        summary = f'共 {len(hits)} 条可查关系，其中 {priority} 条建议先看。请结合定义、公式与图注判断。'
        if not hits:
            summary = '本次可读取的材料中未检出候选关系。请核对检查范围和缺失的材料。'
        uncovered = sum(not (p['status'].startswith('本地文字稿') or p['numbers']['runs'] or p['numbers']['formulas'] or p['pictures']['pairs']) for p in items)
        if uncovered:
            warnings.append(f'{uncovered} 组没有连续 6 个数值、公式或可比图对。请查看覆盖说明，或补充原始材料。')
        if uncovered == len(items):
            summary = '可用材料不足，尚不能判断。'
    if state.get('not_found'):
        warnings.append(f"有 {len(state['not_found'])} 个标识未匹配，详见报告。")
    if any(p.get('manuscript') for p in items):
        warnings.append('内含开放作者稿，需与期刊终版核对。')
    if len(hits)>250:
        warnings.append('窗口显示前 250 条，完整线索见详报。')
    order = sorted(hits, key=lambda h:h['kind']!='局部恒差') if cfg['source']=='demo' else hits
    return dict(title=title, papers=len(items), values=num, pairs=pairs, hits=len(hits), priority=priority,
                summary=summary, model=state['review']['mode'], warning=' '.join(warnings), items=records,
                findings=[finding(v,media,out,j) for j,v in enumerate(order[:250])])


def broaden(view, paths, out):
    import integrity
    ids = [view['items'][i]['paper'] for i in paths]
    result = integrity.analyze(paths.values(), ids)
    if all('text_file' in view['items'][i] for i in paths):
        for h in result['findings']:
            h['location'] = h['location'].replace('第 1 页 · 提取行', 'XML 提取行')
        for i, doc in zip(paths, result['documents']):
            doc['file'] = view['items'][i]['text_file']
            doc['warnings'].append('按 XML 提取文本定位。第 1 页表示单个 TXT 文件，行号不对应原刊页码。')
    integrity.write(result, out)
    for i, doc in zip(paths, result['documents']):
        record = view['items'][i]
        record['note'] += ' · ' + integrity.coverage(doc)
        if doc['warnings']:
            record['note'] += ' · ' + ' '.join(doc['warnings'][:3])
    s = result['summary']
    hits = result['findings']
    view['hits'] += len(hits)
    view['priority'] += s['priority']
    view['findings'] = sorted(view['findings']+hits, key=lambda v:not v['priority'])[:250]
    view['summary'] = (f"可读正文 {s['readable']}/{s['files']} 份。文字重合 {s['overlaps']} 处，"
                       f"重复 DOI 条目 {s['duplicates']} 组，识别 {s['checks']} 条 t 检验，"
                       f"{s['t_flags']} 条需回看原文。各类线索共 {view['hits']} 条。")
    if s['t_unchecked']:
        view['summary'] += f" 其中 {s['t_unchecked']} 条统计式未能计算。"
    if view['hits']>250 and '250' not in view['warning']:
        view['warning'] += ' 窗口显示前 250 条。'
    view['warning'] += ' 正文仅在本批文件内比对。范围和复算过程见报告目录内的 integrity.md。'
    if not (view['values'] or view['pairs']):
        view['model'] = '正文、引文与统计检查使用本机规则，未送往模型。'


def write_reports(state, cfg, media, out, paths=None):
    """Cache identical crops, externalising previews only for large multi-paper batches."""
    external = sum(h['kind']=='图片对齐' for h in state['hits']) > 100
    if external:
        (out/'previews').mkdir(exist_ok=True)

    @lru_cache(maxsize=48)
    def cached(path, rect):
        encoded = preview(path, rect)
        if not external:
            return encoded
        data = base64.b64decode(encoded.split(',',1)[1], validate=True)
        filename = 'previews/' + hashlib.sha256(data).hexdigest() + '.png'
        if not (out/filename).exists():
            (out/filename).write_bytes(data)
        return filename

    original, style = report.preview, report.STYLE
    report.preview = lambda path, rect: cached(path, tuple(rect))
    report.STYLE += """body{background:#f7f7f7;color:#171717}header{border-color:#111}
    b.tag,button{background:#171717;color:white}a{color:#111}.dim,small{color:#666}
    article,details.panel{border-color:#ddd;border-radius:14px}aside,.review{background:#f4f4f4;border-color:#555}
    input,select{color:#111;border-color:#ccc}h1{letter-spacing:0}"""
    try:
        report.render(state,out,media)
        view = display(state,cfg,media,out)
        if paths:
            try:
                broaden(view,paths,out)
            except (ValueError,RuntimeError,OSError,ArithmeticError) as exc:
                view['warning'] += ' 正文复核未完成。' + explain(exc)
        if external:
            view['warning'] += ' 图片较多，转发详报时请保留同目录的 previews 文件夹。'
        collect.save(out/'result.json',view)
    finally:
        report.preview, report.STYLE = original, style
        cached.cache_clear()


def main():
    os.environ.pop('PAPER_AUDIT_KEY', None)
    cfg = configure(json.load(sys.stdin))
    if cfg['source']=='test':
        test_connection(cfg)
        return
    if not cfg['out'] or not Path(cfg['out']).is_absolute():
        raise ValueError('请为报告指定新的完整保存路径。')
    out = Path(cfg['out']).resolve()
    out.mkdir(parents=True, exist_ok=False)
    emit(2, '准备复核材料')
    if cfg['source']=='demo':
        state = materials.demo(out)
    elif cfg['source']=='local':
        state = materials.local(cfg['paths'],out,emit)
    else:
        state = catalog.online(cfg,out,emit)
    emit(58, '核对表格、图像和文件校验值')
    paths = {i:p.pop('_docpath') for i,p in enumerate(state['items']) if '_docpath' in p}
    media = scan_materials(state,out,out/'sources' if cfg['source'] in ('search','doi') else None)
    emit(80, '整理单元格位置与图像坐标')
    review(state,cfg,media,out)
    if cfg['source'] in ('search', 'doi') and state['items']:
        emit(90,'校验公开 XML，提取正文与参考条目')
        paths = catalog.text_paths(state, out)
    emit(92, '生成复核报告')
    collect.save(out/'audit.json',state)
    if paths:
        emit(93,'比对正文、核对引文和统计量')
    write_reports(state,cfg,media,out,paths)
    emit(100,'报告已保存')


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        frame(error=explain(exc))
        raise SystemExit(1)
