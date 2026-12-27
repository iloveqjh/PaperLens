"""Extract a local, licensed JATS article for offline integrity checks."""
import argparse
import hashlib
from pathlib import Path
import re

from defusedxml import ElementTree as ET
from defusedxml.common import DefusedXmlException

MAX_BYTES = 12_000_000
MAX_CHARS = 380_000
EXCLUDE = {
    'fig','fig-group','caption','table-wrap','table-wrap-group','table','graphic',
    'inline-graphic','media','supplementary-material','inline-supplementary-material',
    'disp-formula','disp-formula-group','inline-formula','math','tex-math','alt-text',
    'fn','fn-group','ref-list','boxed-text','sub-article','floats-group','alternatives',
}


def text_of(node):
    """Keep inline text and tails, excluding nested non-prose structures."""
    pieces = [node.text or '']
    for child in node:
        if child.tag in EXCLUDE or child.tag == 'break':
            pieces.append(' ')
        else:
            pieces.append(text_of(child))
        pieces.append(child.tail or '')
    return ''.join(pieces)


def prose(node):
    if node.tag in EXCLUDE:
        return
    if node.tag in ('title','p','article-title'):
        yield ' '.join(text_of(node).split())
        return
    if node.tag == 'abstract' and (node.text or '').strip():
        yield ' '.join(node.text.split())
    for child in node:
        yield from prose(child)


def identifiers(ref):
    seen = set()
    for el in ref.iter():
        if el.tag in ('pub-id','object-id') and (
            el.get('pub-id-type') or el.get('object-id-type') or '').lower() == 'doi':
            value = ''.join(el.itertext()).strip()
        elif el.tag == 'ext-link':
            value = el.get('{http://www.w3.org/1999/xlink}href') or ''.join(el.itertext()).strip()
            if not re.match(r'(?i)^https?://(?:dx\.)?doi\.org/', value):
                continue
        else:
            continue
        value = re.sub(r'(?i)^(?:https?://(?:dx\.)?doi\.org/|doi:\s*)', '', value)
        if (len(value) <= 255 and re.fullmatch(r'10\.[0-9]{4,9}/[-._;():+/A-Za-z0-9]+',value)
                and value.casefold() not in seen):
            seen.add(value.casefold())
            yield value


def extract(path, out, expected=''):
    """Write a new UTF-8 text file. No network access or mutation of the input."""
    src, dst = Path(path), Path(out)
    if dst.suffix.lower() != '.txt' or dst.is_symlink() or dst.exists():
        raise ValueError('请指定新的 .txt 文件。')
    if not src.is_file() or src.is_symlink():
        raise ValueError('请选择本地 XML 文件。')
    with src.open('rb') as stream:
        raw = stream.read(MAX_BYTES+1)
    if len(raw) > MAX_BYTES:
        raise ValueError('JATS XML 超过 12 MB。')
    if expected and hashlib.sha256(raw).hexdigest() != str(expected).strip().lower():
        raise ValueError('XML 文件与预期的 SHA-256 不一致。')
    try:
        root = ET.fromstring(raw,forbid_entities=True,forbid_external=True)
    except (ET.ParseError,DefusedXmlException,LookupError,RecursionError) as exc:
        raise ValueError('XML 无法解析，或包含不支持的实体。') from exc
    stack = [(root,1)]
    nodes = 0
    while stack:
        el, depth = stack.pop()
        nodes += 1
        if depth > 100 or nodes > 220_000:
            raise ValueError('XML 层数或元素数超过限制。')
        el.tag = el.tag.rsplit('}',1)[-1]
        stack.extend((child,depth+1) for child in el)
    if root.tag != 'article':
        raise ValueError('需要一篇以 article 为根节点的 JATS 文献。')
    lines = []
    chars = 0
    clipped = False
    blocks = [root.find('front/article-meta/title-group/article-title')]
    blocks.extend(root.findall('front/article-meta/abstract'))
    blocks.append(root.find('body'))
    for block in blocks:
        if block is None or clipped:
            continue
        for line in prose(block):
            if not line:
                continue
            if chars+len(line)+1 > MAX_CHARS-250:
                clipped = True
                break
            lines.append(line)
            chars += len(line)+1
    refs, missing, included = [], 0, 0
    for i,ref in enumerate(root.iterfind('./back//ref-list/ref'),1):
        if i > 5000:
            clipped = True
            break
        dois = list(identifiers(ref))
        if not dois:
            missing += 1
            continue
        line = f'[{i}] ' + ' '.join(dois)
        if chars+len(line)+1 > MAX_CHARS-200:
            clipped = True
            break
        chars += len(line)+1
        included += 1
        refs.append(line)
    if not lines and not refs:
        raise ValueError('未读到可用的标题、段落或结构化参考 DOI。')
    lines.append(f'〔提取范围〕正文段落与标题共 {len(lines)} 行，未含图表、公式及脚注。')
    lines.append(f'〔参考表〕依 XML 顺序编号，录入 {included} 条，另 {missing} 条未读出结构化 DOI。')
    if root.find('body') is None:
        lines.append('〔缺失〕未找到正文。')
    if clipped:
        lines.append('〔上限〕部分段落或参考条目未纳入。')
    if refs:
        lines.extend(['References',*refs])
    dst.parent.mkdir(parents=True,exist_ok=True)
    with dst.open('x',encoding='utf8',newline='\n') as stream:
        stream.write('\n'.join(lines)+'\n')
    return dst


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('path',type=Path)
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--expected',default='',help='可选原件 SHA-256')
    opts = parser.parse_args()
    try:
        print(extract(opts.path,opts.out,opts.expected))
    except (ValueError,OSError) as exc:
        parser.error(str(exc))
