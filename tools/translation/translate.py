"""Local English → Simplified Chinese translation. UTF-8 JSON lines on stdin/stdout."""

import hashlib
import json
import os
from collections import Counter
from pathlib import Path
import re
import sys
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent
PACKAGE = "translate-en_zh-1_9"
SHA256 = "433e7c4f034d87fbe2353161e05f18646d7999452f801a4e1f0378522b9850ab"
MAX_ITEMS, MAX_CHARS, MAX_LINE = 32, 16000, 262144
MAX_TOKENS = 180
ABBR = re.compile(r"\b(?:e\.g|i\.e|al|vs|figs?|eqs?|dr|prof|ref|no|approx|[A-Za-z])\.$", re.I)
PROTECTED = re.compile(r"https?://\S+|10\.\d{4,9}/\S+|\S+@\S+|[A-Z\d_./+\-]{1,40}")
NUMBER = re.compile(r"\d+(?:\.\d+)?")
HAN = re.compile(r"[\u3400-\u9fff]")
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "runtime"))


def model_hash(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while chunk := stream.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def load_model():
    import ctranslate2
    import sentencepiece

    path = ROOT / (PACKAGE + ".argosmodel")
    if model_hash(path) != SHA256:
        raise ValueError("Model checksum mismatch")
    # Read only the four required files. The original archive stays intact.
    with ZipFile(path) as archive:
        tokenizer = sentencepiece.SentencePieceProcessor(
            model_proto=archive.read(PACKAGE + "/sentencepiece.model")
        )
        weights = {
            name: archive.read(PACKAGE + "/model/" + name)
            for name in ("model.bin", "config.json", "shared_vocabulary.json")
        }
    translator = ctranslate2.Translator(
        PACKAGE, files=weights, device="cpu", compute_type="auto",
        inter_threads=1, intra_threads=min(4, os.cpu_count() or 1)
    )
    return tokenizer, translator


def sentences(text):
    """Keep decimals and common scholarly abbreviations within the sentence."""
    start = 0
    for split in re.finditer(r"(?<=[.?!。！？])\s+", text):
        if not ABBR.search(text, start, split.start()):
            yield text[start:split.start()]
            start = split.end()
    if start < len(text):
        yield text[start:]


def chunks(pieces):
    while len(pieces) > MAX_TOKENS:
        cut = next((n for n in range(MAX_TOKENS, MAX_TOKENS // 2, -1)
                    if pieces[n - 1].endswith((",", ";", ":", "，", "；"))), None)
        if not cut:
            cut = next((n for n in range(MAX_TOKENS, MAX_TOKENS // 2, -1)
                        if pieces[n].startswith("▁")), MAX_TOKENS)
        yield pieces[:cut]
        pieces = pieces[cut:]
    if pieces:
        yield pieces


def clean_translation(tokens):
    text = "".join(tokens).replace("▁", " ").strip()
    # Punctuation between Chinese characters. Never replace decimal points.
    text = re.sub(r"(?<=[\u3400-\u9fff])([,:;])\s*(?=[\u3400-\u9fff])",
                  lambda m: {",": "，", ":": "：", ";": "；"}[m[1]], text)
    text = re.sub(r"(?<=[\u3400-\u9fff])\.$", "。", text)
    return text


def translate(texts, model):
    tokenizer, translator = model
    tokens, segments = [], []
    for text in texts:
        parts = []
        for line in text.splitlines(keepends=True):
            stripped = line.strip()
            if not re.search("[A-Za-z]", stripped) or PROTECTED.fullmatch(stripped):
                parts.append(line)
                continue
            for sentence in sentences(stripped):
                if not re.search("[A-Za-z]", sentence) or PROTECTED.fullmatch(sentence):
                    parts.append(sentence)
                    continue
                for piece in chunks(tokenizer.encode(sentence, out_type=str)):
                    parts.append(len(tokens))
                    tokens.append(piece)
            parts.append(line[len(line.rstrip("\r\n")):])
        segments.append(parts)
    if len(tokens) > 256:
        raise ValueError("分句过多，请拆成几批翻译")
    outputs = translator.translate_batch(
        tokens, beam_size=4, replace_unknowns=True, max_batch_size=12,
        max_input_length=MAX_TOKENS + 2, max_decoding_length=320,
        no_repeat_ngram_size=8
    ) if tokens else []
    translated = [clean_translation(o.hypotheses[0]) for o in outputs]
    results = ["".join(translated[p] if isinstance(p, int) else p for p in parts) for parts in segments]
    warnings = []
    for index, (source, result) in enumerate(zip(texts, results)):
        if Counter(NUMBER.findall(source)) != Counter(NUMBER.findall(result)):
            warnings.append({"index": index, "reason": "有数字未原样保留，请对照原文"})
        if re.search("[a-z]{3}", source) and not HAN.search(result) and not PROTECTED.fullmatch(source):
            warnings.append({"index": index, "reason": "未检测到中文译文，请对照原文"})
    return results, warnings


def process(request, model):
    if not isinstance(request, dict):
        raise ValueError("请求应为 JSON 对象")
    if not model:
        raise RuntimeError("离线引擎不可用，请检查本机依赖和模型文件")
    if request.get("ping") is True:
        return {"model": PACKAGE, "device": "cpu", "maxItems": MAX_ITEMS, "maxChars": MAX_CHARS}
    texts = request.get("texts")
    if not isinstance(texts, list) or not 1 <= len(texts) <= MAX_ITEMS or not all(isinstance(t, str) for t in texts):
        raise ValueError(f"texts 应为 1 至 {MAX_ITEMS} 段字符串")
    if sum(map(len, texts)) > MAX_CHARS:
        raise ValueError(f"每批最多 {MAX_CHARS} 个字符")
    results, warnings = translate(texts, model)
    return {"texts": results, **({"warnings": warnings} if warnings else {})}


def main():
    try:
        model = load_model()
    except Exception as exc:
        print(f"Offline translation initialization failed ({type(exc).__name__}). Check runtime and model.", file=sys.stderr)
        model = None
    stream = sys.stdin.buffer
    while data := stream.readline(MAX_LINE + 1):
        request_id = None
        try:
            if len(data) > MAX_LINE:
                while data and not data.endswith(b"\n"):
                    data = stream.readline(MAX_LINE + 1)
                raise ValueError("单行请求过长")
            request = json.loads(data.decode("utf-8-sig"))
            if isinstance(request, dict):
                request_id = request.get("id")
                if not isinstance(request_id, (int, str, type(None))):
                    request_id = None
                    raise ValueError("id 应为字符串或整数")
            response = {"id": request_id, "ok": True, **process(request, model)}
        except (UnicodeError, json.JSONDecodeError, RecursionError):
            response = {"id": request_id, "ok": False, "error": "请输入 UTF-8 JSON 行"}
        except (ValueError, RuntimeError) as exc:
            response = {"id": request_id, "ok": False, "error": str(exc)[:150]}
        except Exception as exc:
            print(f"Offline translation failed ({type(exc).__name__}).", file=sys.stderr)
            response = {"id": request_id, "ok": False, "error": "本地翻译失败，请缩短段落后重试"}
        line = json.dumps(response, ensure_ascii=False, separators=(",", ":")) + "\n"
        sys.stdout.buffer.write(line.encode("utf-8", errors="backslashreplace"))
        sys.stdout.buffer.flush()


if __name__ == "__main__":
    main()
