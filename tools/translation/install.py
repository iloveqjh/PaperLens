"""Install the project-local runtime, download the pinned model once, then verify offline."""

from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import urllib.request

ROOT = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT))
from translate import PACKAGE, SHA256, model_hash


def main():
    if sys.version_info < (3, 10):
        raise SystemExit("Use 64-bit CPython 3.10 or newer.")
    model = ROOT / (PACKAGE + ".argosmodel")
    runtime = ROOT / "runtime"
    with tempfile.TemporaryDirectory(prefix="setup-", dir=ROOT) as tempdir:
        stage = Path(tempdir)
        if not model.is_file():
            print("Downloading the original Argos package...", flush=True)
            staged_model = stage / model.name
            with urllib.request.urlopen("https://argos-net.com/v1/" + model.name, timeout=120) as reply:
                with staged_model.open("wb") as out:
                    shutil.copyfileobj(reply, out)
            if model_hash(staged_model) != SHA256:
                raise SystemExit("Downloaded model did not match the pinned SHA-256.")
            staged_model.rename(model)
        elif model_hash(model) != SHA256:
            raise SystemExit("Existing model checksum mismatch. Move that file aside and rerun.")

        if not runtime.is_dir():
            print("Installing CPU inference packages in ./runtime...", flush=True)
            subprocess.run([
                sys.executable, "-I", "-m", "pip", "--isolated", "--disable-pip-version-check",
                "install", "--no-cache-dir", "--no-input", "--only-binary=:all:",
                "--index-url", "https://pypi.org/simple", "--target", str(stage / "runtime"),
                "--no-compile", "-r", str(ROOT / "requirements.txt")
            ], check=True)
            (stage / "runtime").rename(runtime)
    subprocess.run([sys.executable, "-I", str(ROOT / "test_engine.py")], check=True)


if __name__ == "__main__":
    main()
