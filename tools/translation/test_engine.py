"""Run the actual CLI in an isolated subprocess using synthetic English test text."""

from pathlib import Path
import json
import re
import subprocess
import sys
from time import perf_counter

ROOT = Path(__file__).resolve().parent
sample = (
    "Compared with the baseline, our method reduced the mean absolute error "
    "from 3.1 to 2.4 and improved accuracy by 12.5%."
)
inputs = [
    {"id": 0, "ping": True},
    {"id": "标题", "texts": ["A new framework for evaluating scientific evidence", sample]},
    {"id": 2, "texts": ["", "原文保留", "10.1000/test", "https://example.org/"]},
    {"id": 3, "texts": []},
    {"id": 4, "texts": ["failure"] * 33},
    {"id": 5, "texts": ["x" * 16001]},
    {"id": 6, "texts": ["The results do not support a causal relationship.\n" + sample]},
]
payload = "invalid\n" + "x" * 262145 + "\n"
payload += "\n".join(json.dumps(item, ensure_ascii=False) for item in inputs) + "\n"
start = perf_counter()
completed = subprocess.run(
    [sys.executable, "-I", "-S", "-u", str(ROOT / "translate.py")], input=payload.encode(),
    stdout=subprocess.PIPE, timeout=90, check=True
)
answers = [json.loads(line) for line in completed.stdout.splitlines()]
assert answers[0]["ok"] is False and answers[1]["ok"] is False
answers = answers[2:]
assert len(answers) == len(inputs) and all(a["id"] == x["id"] for a, x in zip(answers, inputs))
assert [a["ok"] for a in answers] == [True, True, True, False, False, False, True], answers[0]
assert re.search("[\u3400-\u9fff]", answers[1]["texts"][0])
assert all(value in answers[1]["texts"][1] for value in ("3.1", "2.4", "12.5%"))
assert answers[2]["texts"] == inputs[2]["texts"]
assert "\n" in answers[6]["texts"][0] and re.search("[不无没未否]", answers[6]["texts"][0].splitlines()[0])
print("Offline translation checks passed in %.2f s" % (perf_counter() - start))
