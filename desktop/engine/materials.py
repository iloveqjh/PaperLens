"""Prepare local materials as independent source groups. Never modify the originals."""
import csv
import hashlib
from collections import Counter
from decimal import Decimal
from pathlib import Path

import numpy as np
from PIL import Image
import collect
import evidence
from catalog import now

SUPPORTED = collect.TABLE | collect.PIC | {'.pdf'}


def checksum(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()


def article(folder, title, paths):
    files, skipped = {}, []
    for path in paths:
        if path.is_symlink() or path.suffix.lower() not in collect.TABLE | collect.PIC:
            skipped.append(path.name)
            continue
        size = path.stat().st_size
        if size > 35_000_000 or len(files) >= 256:
            skipped.append(path.name + '（文件大于 35 MB 或本组已达 256 个文件）')
            continue
        files[path.name] = dict(sha256=checksum(path), bytes=size, url='', caption='')
    return dict(title=title, journal='本地', doi='', pmc='', status='本地输入，待核版本', files=files,
                skipped=skipped, errors=[], local=str(folder))


def demo(out):
    """A small fixed fixture with a known arithmetic rule and two copies of a generated test pattern."""
    folder = out / 'sources' / 'demo'
    folder.mkdir(parents=True)
    path = folder / '示例表.csv'
    values = [213, 247, 226, 268, 231, 285, 262, 279, 254, 239, 283, 217]
    with path.open('x', encoding='utf-8-sig', newline='') as f:
        writer = csv.writer(f)
        for i, val in enumerate(values, 1):
            writer.writerow([format(Decimal(val) / 100, '.2f'), format(Decimal(val - 200 + (i == 9)) / 100, '.2f')])
    args = evidence.parser().parse_args([str(path), '--a', 'A1:A12', '--b', 'B1:B12', '--offset=-2',
                                        '--out', str(out/'demo.json')])
    check = evidence.analyse(args)
    collect.save(out/'demo.json', check)
    (out/'demo.md').write_text(evidence.markdown(check), encoding='utf8')
    y, x = np.mgrid[:330, :540]
    phase = np.hypot(x-220, (y-145)*1.32) + 32*np.sin(x/58+y/90) + 16*np.sin(y/36)
    texture = 25 + 194 * ((np.cos(phase*.133)+1)/2)**3
    texture += 22 * np.random.default_rng(483).uniform(size=texture.shape)
    im = Image.fromarray(np.uint8(texture))
    for label in 'AB':
        im.save(folder / f'纹理 {label}.png')
    item = article(folder, '示例表与两张纹理图', sorted(folder.iterdir()))
    item.update(status='已知答案的合成样本，仅供体验', journal='模拟样本')
    return dict(time=now(), query='本机示例 · 12 行数值与两份相同的合成纹理', items=[item])


def pdf_article(path, folder):
    from pdf_input import extract_pdf
    result = extract_pdf(path, folder)
    files = [Path(s) for s in result['files']]
    if any(p.parent.resolve() != folder.resolve() for p in files):
        raise ValueError('PDF 提取输出路径异常。')
    item = article(folder, path.name, files)
    item['pdf'] = {k:v for k,v in result.items() if k != 'files'}
    item['status'] = 'PDF 提取 · ' + result['note']
    for name, meta in item['files'].items():
        loc = result['locations'][name]
        kind = '数字重排' if 'baselines' in loc else '图片区域'
        meta['caption'] = f"原 PDF 第 {loc['page']} 页 · {kind}。请回到原页核对。"
        if 'bounds' in loc:
            meta['caption'] += '页内边界 ' + ', '.join(map(str,loc['bounds']))
    return item


def local(raw_paths, out, emit):
    if not isinstance(raw_paths, list) or not raw_paths:
        raise ValueError('请选择表格、图片、PDF 或材料文件夹。')
    folders, papers, pdfs, texts = {}, [], [], []
    seen = set()
    deeper = unsupported = 0
    for value in raw_paths:
        path = Path(value)
        if not path.is_absolute() or not path.exists() or path.is_symlink():
            raise ValueError('本地文件不存在或不可读取，请重新选择。')
        path = path.resolve()
        if path.is_dir():
            if out.is_relative_to(path):
                raise ValueError('保存位置需放在材料目录之外，请单独选择要检查的文件。')
            for directory in [path] + sorted(p for p in path.iterdir() if p.is_dir() and not p.is_symlink() and p.resolve().is_relative_to(path)):
                for p in sorted(directory.iterdir()):
                    if p.is_file() and not p.is_symlink():
                        folders.setdefault(directory, []).append(p)
                    elif p.is_dir() and directory != path:
                        deeper += 1
        else:
            folders.setdefault(path.parent, []).append(path)
    for folder, file_list in folders.items():
        normal = []
        for p in file_list:
            if p in seen:
                continue
            seen.add(p)
            if p.suffix.lower() == '.pdf':
                pdfs.append(p)
            elif p.suffix.lower() in {'.txt','.md','.markdown'}:
                texts.append(p)
            else:
                normal.append(p)
        if any(p.suffix.lower() in SUPPORTED for p in normal):
            title = normal[0].name if len(normal) == 1 else folder.name or '本地材料'
            papers.append(article(folder, title, normal))
        else:
            unsupported += len(normal)
    if len(texts) + len(pdfs) > 50:
        raise ValueError('同一批最多比较 50 份 PDF 和文字稿，请分批导入。')
    if len(texts) + len(pdfs) + len(papers) > 100:
        raise ValueError('一次最多检查 100 组材料，请分批导入。每份 PDF 单独计算。')
    duplicates = Counter(p.name.casefold() for p in pdfs)
    for i,pdf in enumerate(pdfs, 1):
        emit(8 + int(42*(i-1)/len(pdfs)), f'提取 PDF {i}/{len(pdfs)} · {pdf.name}')
        target = out/'sources'/f'pdf-{i:03d}'
        target.mkdir(parents=True)
        item = pdf_article(pdf, target)
        item['_docpath'] = str(pdf)
        if duplicates[pdf.name.casefold()] > 1:
            item['title'] = pdf.parent.name + ' / ' + pdf.name
        papers.append(item)
    for path in texts:
        item = article(path.parent, path.name, [])
        item.update(status='本地文字稿 · 版本待核', _docpath=str(path))
        papers.append(item)
    if not papers:
        raise ValueError('未找到支持的材料。可导入 PDF、TXT、Markdown、XLSX、XLSM、CSV、TSV 或独立图片。')
    gaps = []
    if deeper:
        gaps.append(f'{deeper} 个较深目录未展开，可单独导入。')
    if unsupported:
        gaps.append(f'{unsupported} 个不支持的文件未纳入。')
    return dict(time=now(), query='本地导入 · 表图按所在目录分组，每份 PDF 和文字稿另作一组。' + ''.join(gaps),
                gaps=gaps, items=papers)
