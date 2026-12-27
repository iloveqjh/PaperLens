"""Build or verify the PaperLens Windows x64 runtime using only Python's stdlib."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from fnmatch import fnmatchcase
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
EXPECTED = "231c510dcbc3bae31571956a7fb83e64fe86aa1cc0117c680aec5d35c99b9234"
SEARCH_PATH = b"python314.zip\r\n.\r\npackages\r\n../engine\r\n../skills/paper-data-audit/scripts\r\n"


def file_hash(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def archive(record, cache, downloads, offline):
    name = record["file"]
    if not name or Path(name).name != name or name in {".", ".."}:
        raise ValueError("Invalid archive name")
    path = cache / name
    if not path.exists():
        if offline:
            raise FileNotFoundError(f"Missing offline archive: {name}")
        print(f"Downloading {name}", flush=True)
        temp = downloads / name
        with urlopen(record["url"], timeout=90) as stream, temp.open("xb") as f:
            shutil.copyfileobj(stream, f)
        if file_hash(temp) != record["sha256"]:
            raise ValueError(f"Downloaded archive failed SHA-256: {name}")
        if temp != path:
            shutil.copyfile(temp, path)
    if file_hash(path) != record["sha256"]:
        raise ValueError(f"Unexpected cache contents: {name}. Use a fresh --cache directory.")
    return path


def include(name):
    p = PurePosixPath(name)
    if p.parts[0] == "pypdfium2_cli" or "tests" in p.parts:
        return False
    return not any(fnmatchcase(p.name, pat) for pat in (
        "*.lib", "*.pyi", "*.pyc", "opencv_videoio_ffmpeg*.dll", "RECORD"
    ))


def unpack(path, root):
    wheel = path.suffix == ".whl"
    base = root / "packages" if wheel else root
    with ZipFile(path) as z:
        for entry in z.infolist():
            name = entry.filename
            if entry.is_dir() or (wheel and not include(name)):
                continue
            target = base / name
            if not target.resolve().is_relative_to(base):
                raise ValueError(f"Archive path outside package: {name}")
            target.parent.mkdir(exist_ok=True, parents=True)
            with z.open(entry) as source, target.open("xb") as out:
                shutil.copyfileobj(source, out)


def verify(root):
    files = sorted((p.relative_to(root).as_posix(), p) for p in root.rglob("*") if p.is_file())
    digest = hashlib.sha256()
    for name, path in files:
        digest.update(f"{file_hash(path)}  {name}\n".encode())
    if digest.hexdigest() != EXPECTED:
        raise ValueError(f"Unexpected runtime content: {digest.hexdigest()}. Check for modified or extra files.")
    print(f"Verified {len(files)} files, SHA-256 {EXPECTED}", flush=True)
    smoke = (
        "import sys, cv2, numpy, openpyxl, defusedxml, et_xmlfile, pypdfium2; "
        "from PIL import Image; "
        "cv2.SIFT_create(); pypdfium2.PdfDocument.new().close(); "
        "print('OK: CPython',sys.version.split()[0], 'OpenCV',cv2.__version__,"
        "'PDFium', pypdfium2.version.PDFIUM_INFO)"
    )
    subprocess.run([str(root / "python.exe"), "-B", "-X", "utf8", "-c", smoke], check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dest", type=Path, default=HERE.parent / "runtime",
                        help="New runtime directory, or existing directory with --verify-only")
    parser.add_argument("--cache", type=Path, help="Keep and reuse locked input archives here")
    parser.add_argument("--offline", action="store_true", help="Use cached archives only")
    parser.add_argument("--verify-only", action="store_true", help="Check existing files and imports offline")
    args = parser.parse_args()
    if os.name != "nt" or sys.version_info < (3, 11):
        parser.error("Run on Windows x64 with Python 3.11 or newer.")
    dest = args.dest.resolve()
    if args.verify_only:
        if not dest.is_dir():
            parser.error("Missing runtime directory.")
        verify(dest)
        return
    if dest.exists():
        parser.error("Destination already exists. Use --verify-only or a new --dest.")
    if args.offline and not args.cache:
        parser.error("Specify --cache when building offline.")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=dest.parent, prefix="lens-") as folder:
        temp = Path(folder)
        downloads = temp / "downloads"
        downloads.mkdir()
        cache = args.cache.resolve() if args.cache else downloads
        if cache.is_relative_to(dest):
            parser.error("Keep the archive cache outside the runtime.")
        if not args.offline:
            cache.mkdir(parents=True, exist_ok=True)
        records = json.loads((HERE / "runtime.lock.json").read_text(encoding="utf-8"))
        root = temp / "runtime"
        with ThreadPoolExecutor(max_workers=3) as pool:
            futures = [pool.submit(archive, item, cache, downloads, args.offline) for item in records]
            for future in futures:
                unpack(future.result(), root)
        (root / "python314._pth").write_bytes(SEARCH_PATH)
        verify(root)
        root.rename(dest)
    print(f"Runtime ready: {dest}")


if __name__ == "__main__":
    main()
