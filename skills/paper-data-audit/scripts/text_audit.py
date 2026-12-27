"""Local Chinese/English text overlap review. No network, model or web index.

The only optional dependency is pypdfium2 for text-layer PDFs. A caller may
pass a task-local cache to get_pages and audit_texts. It contains source text;
never serialize it or include it in reports.
"""
from __future__ import annotations

import argparse
from bisect import bisect_right
from contextlib import closing
from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
import re
import sys
import unicodedata

MAX_FILES = 50
MAX_TEXT = 4_000_000
MAX_PDF = 60_000_000
MAX_PAGES = 60
MAX_PAGE_CHARS = 32_000
MAX_DOCUMENT = 400_000
MAX_CORPUS = 2_000_000
MAX_BLOCKS = 20_000
MAX_SEEDS = 250_000
MAX_BUCKET = 18
MAX_PROBES = 100_000
MAX_CANDIDATES = 2000
MAX_EXTEND = 12_000_000
PREVIEW = 16
TEXT_TYPES = {".txt", ".md", ".markdown"}


def _pdf_pages(path, warnings):
    try:
        import pypdfium2 as pdfium
        from pypdfium2 import raw
    except (ImportError, OSError) as exc:
        raise ValueError("PDF 文字层需安装 pypdfium2，或使用桌面版随附的运行环境。") from exc
    try:
        document = pdfium.PdfDocument(path)
    except (ValueError, RuntimeError, OSError) as exc:
        raise ValueError("PDF 需要密码、已损坏或无法打开。") from exc
    pages, skipped, blank, clipped = [], [], [], []
    remaining = MAX_DOCUMENT
    with document as pdf:
        if not raw.FPDF_GetDocPermissions(pdf) & 16:
            raise ValueError("PDF 限制复制，未读取文字。")
        total = len(pdf)
        if total > MAX_PAGES:
            warnings.append(f"共 {total} 页，仅读取前 {MAX_PAGES} 页。")
        for i in range(min(total, MAX_PAGES)):
            if not remaining:
                warnings.append(f"文件文字已达 {MAX_DOCUMENT} 字符，第 {i+1} 页起未读取。")
                pages.extend([""] * (min(total, MAX_PAGES) - i))
                break
            try:
                with closing(pdf[i]) as page, closing(page.get_textpage()) as text:
                    n = text.count_chars()
                    take = min(n, MAX_PAGE_CHARS, remaining)
                    body = text.get_text_range(0, take, errors="replace") if take else ""
                    if take < n or len(body) > remaining or len(body) > MAX_PAGE_CHARS:
                        clipped.append(i+1)
                    body = body[:min(MAX_PAGE_CHARS, remaining)]
                    if not body.strip():
                        blank.append(i+1)
            except (RuntimeError, OSError, ValueError, OverflowError):
                skipped.append(i+1)
                body = ""
            pages.append(body)
            remaining -= len(body)
    for numbers, reason in ((skipped, "读取失败"), (blank, "没有可读文字"), (clipped, "文字截断")):
        if numbers:
            warnings.append("第 " + "、".join(map(str, numbers)) + " 页" + reason + "。")
    return pages, total


def _read(path, cache):
    src = Path(path)
    ext = src.suffix.lower()
    if ext not in TEXT_TYPES | {".pdf"}:
        raise ValueError("仅支持 TXT、Markdown 和有文字层的 PDF。")
    if not src.is_file() or src.is_symlink():
        raise ValueError("文件不存在或不是本地普通文件。")
    stat = src.stat()
    maximum = MAX_PDF if ext == ".pdf" else MAX_TEXT
    if stat.st_size > maximum:
        raise ValueError(f"文件超过 {maximum // 1_000_000} MB，请拆分后复核。")
    key = (src.resolve(), stat.st_size, stat.st_mtime_ns, stat.st_ino)
    if cache is not None and key in cache:
        return cache[key]
    notices = []
    if ext == ".pdf":
        pages, total = _pdf_pages(src, notices)
    else:
        try:
            body = src.read_text(encoding="utf-8-sig")
        except UnicodeError as exc:
            raise ValueError("请把文本另存为 UTF-8。") from exc
        if "\0" in body:
            raise ValueError("检测到二进制内容，请使用 UTF-8 纯文本。")
        if len(body) > MAX_DOCUMENT:
            notices.append(f"只读取前 {MAX_DOCUMENT} 个字符。")
        pages, total = [body[:MAX_DOCUMENT]], 1
    with src.open("rb") as stream:
        sha = hashlib.file_digest(stream, "sha256").hexdigest()
    final = src.stat()
    if (stat.st_size, stat.st_mtime_ns, stat.st_ino) != (final.st_size, final.st_mtime_ns, final.st_ino):
        raise ValueError("读取时文件发生变化，请保存后重新运行。")
    entry = (tuple(pages), total, tuple(notices), sha)
    if cache is not None:
        cache[key] = entry
    return entry


def get_pages(path, warnings=None, cache=None):
    """Return one string per page; splitlines() gives 1-based extracted lines.

    TXT and Markdown return one page. A failed PDF page retains an empty slot.
    Unsupported, protected or unreadable files raise ValueError or OSError.
    """
    try:
        pages, _, notes, _ = _read(path, cache)
    except (OverflowError, RuntimeError) as exc:
        raise ValueError("PDF 文字读取失败。") from exc
    if warnings is not None:
        warnings.extend(notes)
    return list(pages)


# Machine-recognized section labels are coarse context, never source text.
HEADINGS = {
    "摘要": r"摘要|abstract|summary|概要|研究摘要",
    "引言": r"引言|绪论|研究背景|背景|前言|introduction|background",
    "方法": (r"(?:材料与?|对象与?|资料与?|研究|实验|统计(?:学)?)?方法|方法与材料|"
             r"实验设计|数据采集|数据分析|统计(?:学)?分析|(?:subjects? and |materials? and |"
             r"patients? and |data and |experimental |online |research )?methods?|methodology|"
             r"materials? (?:&|and) methods?|methods? and materials?|experimental (?:procedures?|design)|"
             r"study design|statistical (?:analysis|analyses|methods?)|data (?:collection|analysis)"),
    "结果": r"研究结果|实验结果|结果(?:与讨论)?|结果与分析|results?(?: and discussion)?|findings",
    "讨论": r"讨论|分析与讨论|discussion|limitations?|局限性",
    "结论": r"结论(?:与展望)?|总结|conclusions?|concluding remarks",
    "参考文献": r"参考文献|引用文献|文献目录|参考资料|references?(?: and notes)?|bibliography|literature cited|works cited",
    "声明": (r"致谢|基金项目|资助信息|作者贡献|利益冲突(?:声明)?|伦理(?:声明|审批)|"
             r"数据可用性(?:声明)?|acknowledg(?:e)?ments?|funding|ethics(?: approval| statement)?|"
             r"author contributions?|conflicts? of interest|competing interests?|"
             r"data availability(?: statement)?|consent to participate|declarations?"),
    "补充材料": r"补充材料|附录|appendix(?: [a-z0-9])?|supplementary (?:information|material|materials)",
}
HEADING_PATTERNS = [(label, re.compile(v, re.I)) for label, v in HEADINGS.items()]
PREFIX = re.compile(r"^(?:(?:[0-9]+(?:\.[0-9]+)*|[一二三四五六七八九十]+|[IVXLCDM]+)[.\s、)）:：]+)")
VERSION = re.compile(
    r"预印(?:本|稿)|作者(?:接受稿|手稿)|已接受稿|pre[- ]?print|(?:bio|med)?rxiv|arxiv|"
    r"author(?:'s)? (?:accepted )?manuscript|accepted manuscript|working paper|version of record", re.I)
DOI_LABEL = re.compile(r"(?:^|\s)(?:doi\s*[:：]\s*|https?://(?:dx\.)?doi\.org/)(10\.\d{4,9}/[\w.()/-]+)", re.I)
CITATION = re.compile(
    r"[\[【]\s*\d{1,4}(?:[\s,;，—–-]+\d{1,4})*\s*[\]】]|"
    r"[(（][^()（）\n]{1,45}?(?:19|20)\d{2}[a-z]?[)）]|as (?:previously )?described|"
    r"引自|摘自|转引|引用自|转载自|改编自|见文献|据文献|et al\.", re.I)
ROUTINE = re.compile(
    r"in accordance with (?:the )?(?:manufacturer|standard)|according to (?:the )?manufacturer|"
    r"written informed consent|approved by the (?:ethics|institutional)|all statistical analyses|"
    r"按(?:照)?(?:试剂盒|生产商|厂家).{0,40}说明书|所有(?:研究)?对象均签署|经.{0,60}伦理委员会批准|"
    r"无利益冲突|所有作者均已阅读", re.I)
QUOTE = re.compile(r'“([^“”]+)”|「([^「」]+)」|‘([^‘’]+)’|«([^«»]+)»|"([^"]+)"')


def _heading(line):
    if len(line) > 100:
        return None
    value = line.strip("#* _\t：:")
    value = PREFIX.sub("", value, count=1)
    for section, pattern in HEADING_PATTERNS:
        if pattern.fullmatch(value):
            return section
    return "正文" if re.match(r"^#{1,6}\s+", line) else None


def _canonical(line):
    return "".join(ch for ch in unicodedata.normalize("NFKC", line).casefold() if ch.isalnum())


@dataclass
class _Block:
    item: dict
    page: int
    section: str
    body: str
    raw: list[str]
    starts: list[int]
    lines: list[int]

    def locate(self, lo, hi):
        first = bisect_right(self.starts, lo)-1
        last = bisect_right(self.starts, hi-1)-1
        return dict(id=self.item["id"], file=self.item["file"], page=self.page,
                    line=self.lines[first], end_line=self.lines[last], section=self.section,
                    normalized_start=lo-self.starts[first]+1, normalized_end=hi-self.starts[last],
                    excerpt="")


def _blocks(item, pages):
    section, fence = "正文", None
    section_level = 0
    for page, body in enumerate(pages, 1):
        rows, marks, numbers, text, size, label = [], [], [], [], 0, ""
        for number, raw in enumerate(body.splitlines()+[""], 1):
            stripped = raw.strip()
            heading = None
            inline = False
            if stripped.startswith(("\x60\x60\x60", "~~~")):
                if fence is None:
                    fence = stripped[:3]
                elif fence == stripped[:3]:
                    fence = None
                stripped = ""
            if stripped and not fence:
                heading = _heading(stripped)
                if not heading:
                    parts = re.split(r"[:：]", stripped[:80], maxsplit=1)
                    if len(parts) == 2 and parts[1].strip():
                        heading = _heading(parts[0])
                        inline = bool(heading)
                if heading:
                    level = len(stripped) - len(stripped.lstrip("#"))
                    if not (heading == "正文" and section_level and level > section_level):
                        section, section_level = heading, level
            kind = ("代码" if fence else "引语" if stripped.startswith(">") else section)
            if rows and (not stripped or heading or kind != label):
                yield _Block(item, page, label, "".join(text), rows, marks, numbers)
                rows, marks, numbers, text, size = [], [], [], [], 0
            if not stripped or (heading and not inline):
                continue
            normalized = _canonical(raw)
            if not normalized:
                continue
            label = kind
            rows.append(raw)
            marks.append(size)
            numbers.append(number)
            text.append(normalized)
            size += len(normalized)


def _signals(item, pages):
    # A bare DOI in a reference list should never identify a document.
    header = []
    for raw in pages[0].splitlines() if pages else ():
        if _heading(raw.strip()) in ("参考文献", "摘要", "引言", "方法", "结果", "讨论"):
            break
        if raw.strip():
            header.append(raw[:240])
        if len(header) == 6:
            break
    top = "\n".join(header)
    item["version_hint"] = bool(VERSION.search(item["file"].replace("_", " ")) or VERSION.search(top))
    doi = DOI_LABEL.search(top)
    item["doi_hint"] = doi[1].casefold().rstrip(".,;") if doi and len(doi[1]) <= 150 else ""


def _context(block, start, length):
    first = bisect_right(block.starts, start)-1
    last = bisect_right(block.starts, start+length-1)-1
    raw = "\n".join(block.raw[first:last+1])
    if block.section in ("引语", "代码"):
        return [block.section]
    hints = []
    if block.section in ("方法", "声明", "参考文献"):
        hints.append(block.section)
    fragment = block.body[start:start+length]
    for match in QUOTE.finditer(raw):
        quote = _canonical(match[0])
        # Do not lower a paragraph just because it contains a quoted word.
        if fragment in quote or (len(quote) >= .8 * length and quote in fragment):
            hints.append("引语")
            break
    if len(raw) < 3*length and ROUTINE.search(raw):
        hints.append("常用表述")
    if CITATION.search(raw):
        hints.append("引用线索")
    return hints


def _make_finding(a, b, i, j, size):
    same = a.item["id"] == b.item["id"]
    hints = []
    if not same:
        if a.item["sha256"] == b.item["sha256"]:
            hints.append("同一文件副本")
        if a.item["doi_hint"] and a.item["doi_hint"] == b.item["doi_hint"]:
            hints.append("首页 DOI 线索相同")
        if a.item["version_hint"] or b.item["version_hint"]:
            hints.append("预印本或版本线索")
    hints += _context(a, i, size) + _context(b, j, size)
    segment = a.body[i:i+size]
    if len(set(segment)) < 8:
        hints.append("字符种类少")
    elif size > 96 and segment.count(segment[:16]) >= max(3, size // 64):
        hints.append("同一短串反复出现")
    hints = list(dict.fromkeys(hints))
    priority = not any(x != "引用线索" for x in hints)
    review = []
    if any(t in hints for t in ("预印本或版本线索", "同一文件副本", "首页 DOI 线索相同")):
        review.append("先核对题名、作者、DOI、版本关联和期刊政策，确认是否为同一成果的不同版本。")
    if any(t in hints for t in ("引语", "引用线索", "参考文献")):
        review.append("回到原页核对引号、引注所指、页码和引用范围，确认是否只是书目或明示引语。")
    if any(t in hints for t in ("方法", "声明", "常用表述", "代码")):
        review.append("检查是否沿用标准方法、既有方案、通用声明或公开模板，并查找来源说明。")
    review.append("查看两处上下文、段落用途和作者说明，不由文字相同推断数据来源、先后或责任。")
    where = "文内" if same else "跨文档"
    return dict(kind=where+"文字重合", chars=size, priority=priority, reasons=hints,
                left=a.locate(i, i+size), right=b.locate(j, j+size),
                detail=f"规范化后，两处连续 {size} 个字符相同。",
                review="".join(review))



def _scan(blocks, minimum, warnings):
    """Index every 12th 16-character window, probe *every* character.

    Even a 32-character match includes an aligned seed on its left side.
    Candidates are expanded against normalized text itself. Do not compare
    overlapping positions within a single block. Caps are visible to callers.
    """
    width, step = 16, 12
    index = {}
    dropped = positions = probes = extended = context_chars = 0
    found = []
    for k, block in enumerate(blocks):
        for i in range(0, len(block.body)-width+1, step):
            key = block.body[i:i+width]
            bucket = index.setdefault(key, [])
            if len(bucket) < MAX_BUCKET:
                bucket.append((k, i))
                positions += 1
            else:
                dropped += 1
            if positions >= MAX_SEEDS:
                warnings.append("索引位置达到上限，末尾部分可能漏检。")
                break
        if positions >= MAX_SEEDS:
            break
    if dropped:
        warnings.append(f"高频短串有 {dropped} 个索引位置未保留，重复模板可能不完整。")
    for k, b in enumerate(blocks):
        covered = {}
        for j in range(len(b.body)-width+1):
            bucket = index.get(b.body[j:j+width])
            if not bucket:
                continue
            for n, i in bucket:
                if n > k or (n == k and j-i < minimum):
                    break
                diagonal = (n, j-i)
                if j < covered.get(diagonal, -1):
                    continue
                a = blocks[n]
                probes += 1
                if probes > MAX_PROBES or extended >= MAX_EXTEND or context_chars > MAX_EXTEND:
                    warnings.append("文字配对或扩展预算已用完，后续位置未全部核查。")
                    return found
                # Copy neither string. Expand to the longest exact non-overlapping run.
                span = j-i if n == k else max(len(a.body), len(b.body))
                left = 0
                while left < min(i, j, span-width) and a.body[i-left-1] == b.body[j-left-1]:
                    left += 1
                right = width
                end = min(len(a.body)-i, len(b.body)-j, span-left)
                while right < end and a.body[i+right] == b.body[j+right]:
                    right += 1
                size = left+right
                extended += size
                covered[diagonal] = j+right-width+1
                if size < minimum:
                    continue
                for block, pos in ((a, i-left), (b, j-left)):
                    lo = bisect_right(block.starts, pos)-1
                    hi = bisect_right(block.starts, pos+size-1)
                    context_chars += sum(map(len, block.raw[lo:hi]))
                hit = _make_finding(a, b, i-left, j-left, size)
                found.append((hit, a, b))
                if len(found) >= MAX_CANDIDATES:
                    warnings.append("达到候选数量上限，未继续枚举。")
                    return found
    return found


def _excerpt(block, where):
    # Locate the first letter in the normalized line, but preserve spaces in
    # the hint. Limit the excerpt to this line and the actual matched range.
    row = bisect_right(block.lines, where["line"])-1
    text = unicodedata.normalize("NFKC", block.raw[row])
    offset = where["normalized_start"]
    count = 0
    for i, ch in enumerate(text):
        count += sum(c.isalnum() for c in ch.casefold())
        if count >= offset:
            return " ".join(text[i:i+PREVIEW].split())
    return ""


def audit_texts(paths, *, min_chars=100, max_hits=100, include_background=True, cache=None):
    """Return JSON-safe findings for local texts. No corpus is retained here."""
    if isinstance(paths, (str, Path)):
        paths = [paths]
    paths = list(paths)
    if not 1 <= len(paths) <= MAX_FILES:
        raise ValueError(f"请提供 1–{MAX_FILES} 个本地文件。")
    if not 32 <= min_chars <= 5000 or not 1 <= max_hits <= 500:
        raise ValueError("最短重合长度需在 32–5000 之间，报告条数需在 1–500 之间。")
    warnings, items, blocks = [], [], []
    seen = set()
    read_chars = 0
    for number, name in enumerate(paths, 1):
        path = Path(name)
        item = dict(id=f"T{number:03}", file=path.name, sha256="", pages=0, total_pages=0,
                    chars=0, blocks=0, warnings=[], version_hint=False, doi_hint="")
        items.append(item)
        notes = item["warnings"]
        if read_chars >= MAX_CORPUS or len(blocks) >= MAX_BLOCKS:
            notes.append("批次文字或段落预算用完，未读取。")
            continue
        try:
            key = path.absolute()
            if key in seen:
                notes.append("同一路径重复输入，已跳过。")
                continue
            seen.add(key)
            pages, total, messages, sha = _read(path, cache)
        except ValueError as exc:
            notes.append(str(exc)[:150])
            continue
        except (OSError, RuntimeError, OverflowError):
            notes.append("文件读取失败，请确认格式、路径和访问权限。")
            continue
        notes.extend(messages)
        item.update(total_pages=total, sha256=sha)
        _signals(item, pages)
        selected = []
        for page in pages:
            remaining = MAX_CORPUS-read_chars
            if len(page) > remaining:
                notes.append("已到批次字符上限，后续文字未比较。")
                if remaining:
                    selected.append(page[:remaining])
                    read_chars += remaining
                break
            selected.append(page)
            read_chars += len(page)
        item["pages"] = len(selected)
        for block in _blocks(item, selected):
            item["chars"] += len(block.body)
            if len(block.body) < min_chars:
                continue
            if len(blocks) >= MAX_BLOCKS:
                notes.append("达到批次段落上限，后续未比较。")
                break
            blocks.append(block)
            item["blocks"] += 1
        if not item["blocks"]:
            notes.append("没有达到最短长度的可比文字段。")
    candidates = _scan(blocks, min_chars, warnings)
    candidates.sort(key=lambda x: (not x[0]["priority"], -x[0]["chars"]))
    findings, excerpt_count = [], {}
    background = sum(not h["priority"] for h, a, b in candidates)
    for hit, a, b in candidates:
        if not hit["priority"] and not include_background:
            continue
        if len(findings) == max_hits:
            warnings.append(f"按复核顺序展示前 {max_hits} 条，其余位置未列出。")
            break
        hit["id"] = f"TX{len(findings)+1:04}"
        for label, block in (("left", a), ("right", b)):
            key = block.item["sha256"]
            if excerpt_count.get(key, 0) < 2:
                hit[label]["excerpt"] = _excerpt(block, hit[label])
                excerpt_count[key] = excerpt_count.get(key, 0) + 1
        findings.append(hit)
    if not include_background and background:
        warnings.append(f"已按选项隐藏 {background} 条背景重合。")
    if any(it["warnings"] for it in items):
        warnings.append("部分文件存在覆盖限制，请逐篇查看。")
    if len(blocks) < 2 and (not blocks or len(blocks[0].body) < 2*min_chars):
        summary = "可比文字不足，尚不能判断。"
    elif not candidates:
        summary = "在已比较文字中没有找到达到阈值的连续重合。"
    else:
        summary = (f"找到 {len(candidates)} 处文字重合，其中 {background} 处带有背景提示。"
                   f"本次列出 {len(findings)} 处。请逐条核对版本、出处和段落用途。")
    return dict(version="1.0", items=items, findings=findings, summary=summary, warnings=warnings,
                limits=dict(min_chars=min_chars, max_hits=max_hits, include_background=include_background,
                            files=MAX_FILES, text_bytes=MAX_TEXT, pdf_bytes=MAX_PDF,
                            pdf_pages=MAX_PAGES, page_chars=MAX_PAGE_CHARS, document_chars=MAX_DOCUMENT,
                            corpus_chars=MAX_CORPUS, blocks=MAX_BLOCKS, seeds=MAX_SEEDS, bucket=MAX_BUCKET,
                            candidates=MAX_CANDIDATES, probes=MAX_PROBES, extension_chars=MAX_EXTEND),
                stats=dict(read_chars=read_chars, blocks=len(blocks), candidates=len(candidates),
                           background=background, priority=len(candidates)-background))


def _escape(text):
    return re.sub(r"([\\\x60~*_\[\]()<>#|!$&])", r"\\\1", " ".join(text.split()))


def _where(side):
    pages = f"第 {side['page']} 页 · " if side["file"].lower().endswith(".pdf") else ""
    return (f"{side['id']} · {_escape(side['file'])} · {pages}{side['section']} · "
            f"第 {side['line']} 行第 {side['normalized_start']} 字至"
            f"第 {side['end_line']} 行第 {side['normalized_end']} 字")


def markdown(result):
    params = result["limits"]
    lines = ["# 论文文字复核", "", result["summary"], "",
             f"最短 {params['min_chars']} 个规范化字符。仅比较本次提交的本地材料。"
             "页码从 PDF 第一页开始，行号按提取文本计，行内位置按规范化文字计。"
             "匹配不代表内容来源或责任认定。", ""]
    lines.extend("- " + _escape(msg) for msg in result["warnings"])
    lines.extend(["", "## 材料与覆盖", ""])
    for item in result["items"]:
        pages = (f"纳入 {item['pages']}/{item['total_pages']} 页（含空页），"
                 if item["file"].lower().endswith(".pdf") and item["total_pages"] else "")
        lines.append(f"- **{item['id']}**　{_escape(item['file'])}　"
                     f"{pages}规范化 {item['chars']} 字，"
                     f"可比 {item['blocks']} 段。")
        if item["sha256"]:
            lines.append(f"  - SHA-256　{item['sha256']}")
        lines.extend("  - " + _escape(s) for s in item["warnings"])
    for hit in result["findings"]:
        status = "优先核对" if hit["priority"] else "背景复核"
        lines += ["", f"## {hit['id']}　{hit['kind']} · {status}", "", hit["detail"], "",
                  "- " + _where(hit["left"]), "- " + _where(hit["right"])]
        excerpt = hit["left"]["excerpt"] or hit["right"]["excerpt"]
        if excerpt:
            lines.append("- 定位短语　" + _escape(excerpt))
        if hit["reasons"]:
            lines.append("- 上下文　" + "、".join(hit["reasons"]))
        lines.extend(["", hit["review"]])
    return "\n".join(lines) + "\n"


def write_report(result, out):
    """Write a new JSON/Markdown pair; never overwrite an existing report."""
    path = Path(out)
    if path.suffix.lower() != ".json":
        raise ValueError("输出路径须以 .json 结尾。")
    md = path.with_suffix(".md")
    if path.exists() or md.exists():
        raise FileExistsError("报告已存在，请换一个新的输出文件名。")
    path.parent.mkdir(parents=True, exist_ok=True)
    made = []
    try:
        for filename, body in ((path, json.dumps(result, ensure_ascii=False, indent=2)+"\n"),
                               (md, markdown(result))):
            with filename.open("x", encoding="utf-8") as stream:
                made.append(filename)
                stream.write(body)
    except OSError:
        for filename in made:
            filename.unlink(missing_ok=True)
        raise
    return path, md


def main():
    arg = argparse.ArgumentParser(description="对比本地 TXT、Markdown 或 PDF 文字层，输出重合位置及复核建议。")
    arg.add_argument("paths", nargs="+", type=Path)
    arg.add_argument("--out", type=Path, required=True)
    arg.add_argument("--min-chars", type=int, default=100)
    arg.add_argument("--max-hits", type=int, default=100)
    arg.add_argument("--priority-only", action="store_true")
    opt = arg.parse_args()
    try:
        result = audit_texts(opt.paths, min_chars=opt.min_chars, max_hits=opt.max_hits,
                             include_background=not opt.priority_only)
        _, md = write_report(result, opt.out)
    except (OSError, ValueError) as exc:
        arg.error(str(exc))
    print(result["summary"])
    print(md.name)
    return 0 if result["stats"]["blocks"] else 3


if __name__ == "__main__":
    sys.exit(main())
