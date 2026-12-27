"""Read-only, local PDF acquisition for PaperLens.

Image files are rendered page regions located by embedded bitmap objects.
CSV files contain aligned numeric text only. Their coordinates refer to the
derived CSV; the original page is authoritative. No OCR, scripting, forms,
attachments, macro evaluation, external programs, or network operations.
"""
from collections import Counter
from contextlib import closing
import csv
import ctypes
import hashlib
import math
from pathlib import Path
import re
import time
import unicodedata

MAX_PDF_BYTES = 60_000_000
MAX_PAGES = 60
MAX_IMAGES = 48
MAX_TABLES = 80
MAX_PIXELS = 44_000_000  # same aggregate cap as the Skill's image checker
MAX_CHARS = 16_000
MAX_OBJECTS = 8000
MAX_SECONDS = 50
NUMBER = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[Ee][+-]?[0-9]{1,3})?")
LIMIT_NOTE = "仅提取对齐的数字文本和内嵌位图所在区域。未做 OCR，未解析矢量图、复杂表格及附件。请对照 PDF 原页复核。"


def _numeric_line(chars):
    """Only complete numeric tokens can reach a CSV field."""
    cells = []
    token = ""
    left = right = 0.0
    for x, end, size, char in sorted(chars) + [(0, 0, 0, " ")]:
        if char.isspace() or x - right > max(1.4, size * .28):
            if token in ("-", "+", "±", "<", ">", "≤", "≥", "~", "≈", "×", "%"):
                # A separated sign/qualifier must not become a positive value.
                return []
            if 0 < len(token) <= 40 and NUMBER.fullmatch(token):
                cells.append((token, left, right))
            token = ""
        if char.isspace():
            continue
        if not token:
            left = x
        token += char
        right = end
    return cells


def _aligned(a, b, tolerance):
    # Accept left-, right- and center-aligned decimal columns.
    return len(a) == len(b) and all(
        min(abs(l1-l2), abs(r1-r2), abs(l1+r1-l2-r2)/2) <= tolerance
        for (_, l1, r1), (_, l2, r2) in zip(a, b)
    )


def _tables(glyphs):
    """Break a block when a row is missing a column. Never impute a cell."""
    lines = []
    for y, x, end, size, char in sorted(glyphs, key=lambda g: -g[0]):
        if not lines or lines[-1][0] - y > min(1.3, .12 * size):
            lines.append((y, []))
        lines[-1][1].append((x, end, size, char))
    block = []
    for y, chars in lines + [(0, [])]:
        cells = _numeric_line(chars)
        size = max((char[2] for char in chars), default=0)
        if block and (len(cells) < 2 or block[-1][0] - y > size * 3.1 or
                      (len(block) >= 2 and block[-1][0] - y > 1.75 * (block[-2][0] - block[-1][0])) or
                      not _aligned(block[0][1], cells, max(1.7, .31 * size))):
            if len(block) >= 3 or (len(block) == 2 and len(block[0][1]) >= 6):
                yield block
            block = []
        if 2 <= len(cells) <= 128:
            block.append((y, cells))


def _text(page, raw, skipped):
    """Collect glyph positions on horizontal, visible text baselines."""
    glyphs = []
    left, bottom, right, top = page.get_bbox()
    with closing(page.get_textpage()) as text:
        count = text.count_chars()
        if count > MAX_CHARS:
            skipped["文字过密的页"] += 1
            return []
        x, y = ctypes.c_double(), ctypes.c_double()
        for i in range(count):
            code = raw.FPDFText_GetUnicode(text, i)
            if code in (10, 13):
                continue
            # Limit normalization to full-width characters and the minus sign.
            char = chr(code).replace("−", "-") if 0 < code <= 0x10FFFF else "?"
            if 0xFF01 <= code <= 0xFF5E:
                char = unicodedata.normalize("NFKC", char)
            if not raw.FPDFText_GetCharOrigin(text, i, x, y):
                continue
            if not (left <= x.value <= right and bottom <= y.value <= top):
                continue
            if char.isspace():
                glyphs.append((y.value, x.value, x.value, 8, " "))
                continue
            obj = raw.FPDFText_GetTextObject(text, i)
            if not obj or raw.FPDFTextObj_GetTextRenderMode(obj) not in (0, 1, 2, 4, 5, 6):
                continue
            if abs(raw.FPDFText_GetCharAngle(text, i)) > .02:
                continue
            font = raw.FPDFText_GetFontSize(text, i)
            if not 3 <= font <= 60:
                continue
            _, _, end, _ = text.get_charbox(i)
            glyphs.append((y.value, x.value, end, font, char))
    return glyphs


def _regions(page, raw, skipped):
    """Clip the rendered page, honoring overlays, transformations and masks."""
    x0, y0, x1, y1 = page.get_bbox()
    rotation = page.get_rotation() // 90
    seen = set()
    for index, obj in enumerate(page.get_objects(max_depth=5)):
        if index >= MAX_OBJECTS:
            skipped["对象过密的页"] += 1
            break
        if obj.type != raw.FPDF_PAGEOBJ_IMAGE:
            continue
        width, height = obj.get_px_size()
        if min(width, height) < 48 or width * height > 24_000_000:
            skipped["过小或过大的图像"] += 1
            continue
        box = obj.get_bounds()
        parent = obj.container
        while parent is not None:
            box = parent.get_matrix().on_rect(*box)
            parent = parent.container
        l, b, r, t = max(x0, box[0]), max(y0, box[1]), min(x1, box[2]), min(y1, box[3])
        if r - l < 18 or t - b < 18:
            skipped["微小或页外图像"] += 1
            continue
        bounds = tuple(round(z, 2) for z in (l, b, r, t))
        if bounds in seen:  # several layers in one display area
            continue
        seen.add(bounds)
        crop = (l-x0, b-y0, x1-r, y1-t)
        crop = crop[rotation:] + crop[:rotation]
        area = (r-l)*(t-b)
        scale = min(4., max(1., math.sqrt(width*height/area)), math.sqrt(6_000_000/area))
        yield bounds, crop, scale, math.ceil((r-l)*scale)*math.ceil((t-b)*scale)


def _run(pdf, dst, result, raw):
    skipped = Counter()
    pixels = 0
    start = time.monotonic()
    result["total_pages"] = len(pdf)
    if not raw.FPDF_GetDocPermissions(pdf) & 16:
        result["warnings"].append("此 PDF 限制复制内容，未提取。请使用获准读取的版本。")
        return
    for number in range(1, min(len(pdf), MAX_PAGES) + 1):
        if time.monotonic() - start > MAX_SECONDS:
            result["warnings"].append("PDF 提取已达时间上限，后续页未处理。")
            break
        try:
            page = pdf[number-1]
        except (ValueError, RuntimeError):
            skipped["无法打开的页"] += 1
            continue
        with closing(page):
            result["pages"] += 1
            if any(not (8 <= v <= 12_000) for v in page.get_size()):
                skipped["页面尺寸异常的页"] += 1
                continue
            prefix = f"p{number:03d}"
            try:
                glyphs = _text(page, raw, skipped)
                if not any(c[-1].strip() for c in glyphs):
                    skipped["无可提取文字的页"] += 1
                for k, block in enumerate(_tables(glyphs), 1):
                    if result["tables"] >= MAX_TABLES:
                        skipped["表格超出数量限制的页"] += 1
                        break
                    target = dst / f"{prefix}-t{k:02d}.csv"
                    with target.open("x", encoding="utf-8", newline="") as file:
                        csv.writer(file).writerows([[cell[0] for cell in cells] for y, cells in block])
                    result["files"].append(str(target))
                    result["tables"] += 1
                    result["locations"][target.name] = {
                        "page": number, "kind": "数字文本重排",
                        "baselines": [round(y, 2) for y, cells in block],
                        "columns": [[round(v, 2) for v in cell[1:]] for cell in block[0][1]],
                    }
            except (ValueError, RuntimeError, OverflowError):
                skipped["文本提取不完整的页"] += 1
            try:
                for k, (bounds, crop, scale, npx) in enumerate(_regions(page, raw, skipped), 1):
                    if (result["images"] >= MAX_IMAGES or pixels + npx > MAX_PIXELS or
                            time.monotonic() - start > MAX_SECONDS):
                        skipped["图片提取达到上限的页"] += 1
                        break
                    target = dst / f"{prefix}-i{k:02d}.png"
                    with closing(page.render(scale=scale, crop=crop, may_draw_forms=False)) as bmp:
                        with bmp.to_pil() as image, target.open("xb") as file:
                            image.save(file, format="PNG", compress_level=2)
                    result["files"].append(str(target))
                    pixels += npx
                    result["images"] += 1
                    result["locations"][target.name] = {
                        "page": number, "kind": "位图所在页内区域", "bounds": list(bounds),
                        "scale": round(scale, 4),
                    }
            except (ValueError, RuntimeError, OverflowError):
                skipped["图片提取不完整的页"] += 1
    if len(pdf) > MAX_PAGES:
        result["warnings"].append(f"最多读取前 {MAX_PAGES} 页。")
    if skipped:
        result["warnings"].append("，".join(f"{k} {v}" for k, v in skipped.items()) + "。")


def extract_pdf(path, out_dir):
    """Use an empty, dedicated directory. Return only successfully written files."""
    result = dict(files=[], pages=0, total_pages=0, images=0, tables=0, warnings=[],
                  locations={}, sha256="")
    warnings = result["warnings"]
    src, dst = Path(path), Path(out_dir).absolute()
    try:
        import pypdfium2 as pdfium
        from pypdfium2 import raw
        if not src.is_file() or src.is_symlink() or src.suffix.lower() != ".pdf":
            warnings.append("需要本地 PDF 文件，不支持链接文件。")
        elif src.stat().st_size > MAX_PDF_BYTES:
            warnings.append("文件超过 60 MB，请拆分后重试。")
        elif dst.is_symlink() or (dst.exists() and (not dst.is_dir() or any(dst.iterdir()))):
            warnings.append("PDF 输出目录非空或不可用，请新建一次任务。")
        else:
            dst.mkdir(parents=True, exist_ok=True)
            with src.open("rb") as file:
                result["sha256"] = hashlib.file_digest(file, "sha256").hexdigest()
            with pdfium.PdfDocument(src) as pdf:
                _run(pdf, dst, result, raw)
    except ImportError:
        warnings.append("缺少 PDF 组件，请完整解压程序。")
    except OSError:
        warnings.append("PDF 或输出目录读写失败，请检查权限及可用空间。")
    except (ValueError, RuntimeError, OverflowError) as exc:
        if "password" in str(exc).lower():
            warnings.append("PDF 需要密码，请使用你有权限打开的无密码版本。")
        else:
            warnings.append("PDF 损坏、加密或格式不支持，未完成提取。")
    if not result["files"] and not warnings:
        warnings.append("未找到可提取的表格或图片，请尝试导入源文件。")
    if result["pages"]:
        result["note"] = (
            f"PDF 已读 {result['pages']}/{result['total_pages']} 页，"
            f"提取 {result['tables']} 组数字、{result['images']} 个图像区域。"
            + "".join(warnings) + LIMIT_NOTE
        )
    else:
        result["note"] = "".join(warnings)
    return result
