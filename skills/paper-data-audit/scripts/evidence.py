"""Coordinate-preserving audit. CSV runs on Python 3.11+ without any packages."""
from __future__ import annotations
import argparse
import csv
import hashlib
import json
import posixpath
import re
import sys
import zipfile
from collections import Counter, defaultdict
from decimal import Decimal
from fractions import Fraction
from pathlib import Path
from urllib.parse import unquote

CELL = re.compile(r"\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6})\Z")
VALUE = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[Ee][+-]?[0-9]{1,3})?\Z")
MAX_POSITIONS = 100000

def col(n):
    letters = ""
    while n:
        n, j = divmod(n-1, 26)
        letters = chr(65+j)+letters
    return letters

def cell(text):
    m = CELL.fullmatch(text)
    if not m:
        raise ValueError("无效坐标 "+text[:40])
    x = 0
    for char in m[1].upper():
        x = x*26 + ord(char)-64
    y = int(m[2])
    if x > 16384 or y > 1048576:
        raise ValueError("坐标超出 Excel 范围")
    return y, x

class Area:
    def __init__(self, text):
        self.name = text
        sheet, _, coords = text.rpartition("!")
        self.sheet = sheet[1:-1].replace("''", "'") if sheet.startswith("'") and sheet.endswith("'") else sheet
        first, _, last = coords.partition(":")
        y, x = cell(first)
        v, u = cell(last or first)
        if y > v or x > u or (v-y+1)*(u-x+1) > MAX_POSITIONS:
            raise ValueError("每个区间必须从左上到右下，最多 100000 格")
        self.shape = v-y+1, u-x+1
        self.coords = [(r, j) for r in range(y,v+1) for j in range(x,u+1)]

def number(s):
    t = str(s).strip()
    if len(t) > 70 or not VALUE.fullmatch(t):
        return None
    d = Decimal(t)
    if abs(d.adjusted()) > 100 or not (-140 <= d.as_tuple().exponent <= 140):
        return None
    return Fraction(d)

def coefficient(expr):
    a, _, b = expr.partition("/")
    x, y = number(a), number(b or "1")
    if x is None or not y or expr.endswith("/"):
        raise ValueError("系数须为有限小数或分数，分母不能为零")
    return x/y

def render(q):
    """Supply a terminating decimal if possible, otherwise an exact fraction."""
    if q is None:
        return None
    a, b = q.numerator, q.denominator
    n = 0
    while b % 2 == 0:
        b //= 2
        n += 1
    m = 0
    while b % 5 == 0:
        b //= 5
        m += 1
    if b != 1:
        return str(q)
    k = max(n,m)
    if not k:
        return str(a)
    s = str(abs(a)*2**(k-n)*5**(k-m)).zfill(k+1)
    return ("-" if a < 0 else "")+s[:-k]+"."+s[-k:]

def rounded(q,d):
    # Nearest, ties away from zero, using exact rationals throughout.
    s = 10**d
    return (-1 if q < 0 else 1)*Fraction((2*abs(q)*s+1)//2, s)

def text_cells(path, wanted):
    if any(wanted):
        raise ValueError("CSV、TSV 的范围不写工作表名")
    points = wanted[""]
    ymax = max(y for y,x in points)
    values = {}
    with path.open(encoding="utf-8-sig", newline="") as f:
        for y,row in enumerate(csv.reader(f,delimiter="\t" if path.suffix.lower()==".tsv" else ",", strict=True),1):
            if y > ymax:
                break
            for x,raw in enumerate(row,1):
                if (y,x) in points:
                    values["",y,x] = {"raw": raw[:200], "type": "text" if len(raw)>200 else "n"}
    return values

def workbook_cells(path, wanted):
    # Read only the selected worksheet XML. Never open external links, run macros or calculate formulas.
    from defusedxml import ElementTree as XML
    if "" in wanted:
        raise ValueError("工作簿需要指定工作表，例如 Day 1!A3:A12")
    result = {}
    with zipfile.ZipFile(path) as z:
        if len(z.infolist()) > 10000 or len(z.namelist()) != len(set(z.namelist())):
            raise ValueError("工作簿成员数量过大或存在重名")
        def fetch(name):
            if z.getinfo(name).file_size > 5000000:
                raise ValueError("工作簿目录过大")
            return XML.fromstring(z.read(name))
        rels = {r.get("Id"):r.get("Target") for r in fetch("xl/_rels/workbook.xml.rels")
                if r.get("TargetMode","Internal")=="Internal" and r.get("Type","").endswith("/worksheet")}
        sheets = {}
        for row in fetch("xl/workbook.xml").findall(".//{*}sheet"):
            rid = next((val for key,val in row.attrib.items() if key.endswith("}id")),None)
            if rid in rels:
                sheets[row.get("name")] = posixpath.normpath(posixpath.join("xl",unquote(rels[rid]))).lstrip("/")
        total = 0
        for title,points in wanted.items():
            if title not in sheets:
                raise ValueError("未找到工作表 "+title+"，请核对大小写和空格")
            name = sheets[title]
            if not name.startswith("xl/worksheets/"):
                raise ValueError("不支持的工作表路径")
            total += z.getinfo(name).file_size
            if total > 600000000:
                raise ValueError("选中的工作表展开后超过 600 MB")
            with z.open(name) as stream:
                stack = []
                for ev,el in XML.iterparse(stream,events=("start","end")):
                    tag = el.tag.split("}")[-1]
                    if ev=="start":
                        stack.append(el)
                        continue
                    if tag=="c":
                        if not el.get("r"):
                            raise ValueError("发现无显式坐标的单元格，请导出带完整坐标的副本")
                        y,x = cell(el.get("r"))
                        if (y,x) in points:
                            if (title,y,x) in result:
                                raise ValueError("发现重复单元格坐标")
                            f = el.find("{*}f")
                            val = el.findtext("{*}v",default="") or ""
                            if len(val)>200 or (f is not None and len(f.text or "")>8192):
                                raise ValueError("所选单元格值或公式超出可记录范围")
                            data = dict(raw=val, type=el.get("t","n"), style=el.get("s","0"))
                            if f is not None:
                                data["formula"] = "="+(f.text or "")
                                data["attributes"] = dict(f.attrib)
                            result[title,y,x] = data
                        el.clear()
                    if tag=="row":
                        stack[-2].remove(el)
                        el.clear()
                    stack.pop()
    return result

def read(path, areas, cached):
    if path.stat().st_size > 300000000:
        raise ValueError("单个文件上限为 300 MB")
    with path.open("rb") as src:
        digest = hashlib.file_digest(src,"sha256").hexdigest()
    wanted = defaultdict(set)
    for box in areas:
        wanted[box.sheet].update(box.coords)
    kind = path.suffix.lower()
    if kind in {".csv",".tsv"}:
        data = text_cells(path, wanted)
    elif kind in {".xlsx",".xlsm"}:
        data = workbook_cells(path, wanted)
    else:
        raise ValueError("支持 xlsx、xlsm、UTF-8 csv 或 tsv")
    def entry(sheet, y, x):
        record = dict(data.get((sheet,y,x),{"raw":"","type":"blank"}))
        record["ref"] = (sheet+"!" if sheet else "")+col(x)+str(y)
        if "formula" in record and not cached:
            reason = "公式已留存，未用缓存"
        elif record["type"] not in ("n","blank"):
            reason = "非数值类型"
        elif not record["raw"].strip():
            reason = "公式没有数值缓存" if "formula" in record else "空白或缺格"
        elif number(record["raw"]) is None:
            reason = "超限或非数值"
        else:
            return record,number(record["raw"])
        record["skip"] = reason
        return record,None
    return digest, [[entry(box.sheet,y,x) for y,x in box.coords] for box in areas]


def monotone(values):
    return len(values)>1 and (all(a<=b for a,b in zip(values,values[1:])) or
                              all(a>=b for a,b in zip(values,values[1:])))

def modes(values):
    return [{"value":render(val),"n":n} for val,n in Counter(values).most_common(3)]

def runs(lines,width):
    """Never bridge a missing position or wrap a matrix row."""
    output = []
    for start in range(0,len(lines),width):
        current=[]
        for row in lines[start:start+width]+[{}]:
            if row.get("status")=="match":
                current.append(row)
            else:
                if current:
                    output.append({"start":current[0]["a"]["ref"],"end":current[-1]["a"]["ref"],"n":len(current)})
                current=[]
    return output

def analyse(args):
    areas = [Area(args.a),Area(args.b)]+([Area(args.c)] if args.c else [])
    if len({x.shape for x in areas}) != 1:
        raise ValueError("区间形状必须相同。禁止把两组各自去空或排序后再对齐")
    if bool(args.c) != bool(args.weight):
        raise ValueError("第三个区间 --c 与其系数 --weight 必须一起使用")
    slope,offset,weight,tol = [coefficient(q) for q in (args.factor,args.offset,args.weight or "0",args.tolerance)]
    if tol < 0:
        raise ValueError("容差不可为负数")
    if args.round is not None and not 0<=args.round<=15:
        raise ValueError("舍入位数须为 0–15")
    if args.ratio_places is not None and not 0<=args.ratio_places<=15:
        raise ValueError("商的显示精度为 0–15 位")
    if args.tail is not None and args.digits is None:
        raise ValueError("--tail 需要同时给出 --digits")
    d = args.digits
    tail = d if args.tail is None else args.tail
    if d is not None and not (1<=tail<=d<=15):
        raise ValueError("需要 1 ≤ 截取位数 ≤ 小数位数 ≤ 15")
    digest,lists = read(args.file, areas, args.cached)
    notes = ["只记录文件里的关系。独立性、单位、共同分母和图注仍须核对。"]
    for i,box in enumerate(areas):
        for prev in areas[:i]:
            if prev.sheet==box.sheet and set(prev.coords).intersection(box.coords):
                notes.append("区间有同一单元格，注意自比较和错位窗口。")
    if args.cached:
        notes.append("使用了允许读取公式缓存的模式。缓存可能过期，未计算公式。")
    if args.file.suffix.lower().startswith(".xls"):
        notes.append("Excel 按 XML 数值核算。样式、隐藏行、日期序号及百分数显示需人工核对。文本单元格不转数字。")
    rows = []
    hist = [Counter(), Counter()]
    counts = Counter()
    av,bv = [],[]
    deltas,ratios,errors = [],[],[]
    omitted = Counter()
    for item in zip(*lists):
        line = {k:v[0] for k,v in zip("abc",item)}
        rows.append(line)
        values = [v[1] for v in item]
        x,y = values[:2]
        counts["formula_cells"] += sum("formula" in j[0] for j in item)
        for key,(entry,val) in zip("abc",item):
            if "skip" in entry:
                omitted[key+" "+entry["skip"]] += 1
        if None in values:
            line["status"]="unavailable"
            counts["unavailable"]+=1
            continue
        av.append(x)
        bv.append(y)
        z = values[2] if args.c else 0
        prediction = x*slope+z*weight+offset
        target = rounded(prediction,args.round) if args.round is not None else prediction
        error = y-target
        status = "match" if abs(error)<=tol else "exception"
        line.update(prediction=render(prediction),target=render(target),error=render(error),status=status,
                    delta=render(y-x),ratio=render(y/x) if x else None,equal=x==y)
        counts[status]+=1
        counts["exact_unrounded"]+=int(prediction==y)
        counts["exact_after_rounding"]+=int(target==y)
        counts["equal"]+=int(x==y)
        errors.append(abs(error))
        deltas.append(y-x)
        if x:
            ratios.append(y/x)
            if args.ratio_places is not None:
                line["ratio_shown"] = render(rounded(y/x,args.ratio_places))
        else:
            counts["zero_a"]+=1
            counts["both_zero"]+=int(y==0)
        if d is None:
            continue
        xx,yy = abs(x)*10**d,abs(y)*10**d
        if xx.denominator != 1 or yy.denominator != 1:
            line["tail_status"]="off_grid"
            counts["off_grid"]+=1
            continue
        counts["on_grid"]+=1
        left,right = int(xx) % 10**tail,int(yy) % 10**tail
        hist[0][int(xx)%10]+=1
        hist[1][int(yy)%10]+=1
        line["tail_a"],line["tail_b"]=str(left).zfill(tail),str(right).zfill(tail)
        if left!=right:
            label="different"
        elif x==y:
            label="same_number"
        elif int(abs(x))!=int(abs(y)):
            label="different_integer"
        else:
            label="other_same_tail"
        line["tail_status"]=label
        counts[label]+=1
        if left==right:
            counts["same_tail"]+=1
            counts["zero_suffix"]+=int(left==0)
    n=len(av)
    hs,ws=areas[0].shape
    same_bag = Counter(av)==Counter(bv) if n else None
    if monotone(av) or monotone(bv):
        notes.append("有单调序列，先查时间、浓度、序号或共用坐标。")
    if n and (len(set(av))<=2 or len(set(bv))<=2):
        notes.append("不同取值很少，重复本身信息量有限。")
    if n and counts["zero_a"]:
        notes.append("A 为零时不计算 B/A。零点仍参加所指定的等式检验。")
    if n and same_bag and av!=bv:
        notes.append("有效位置取值及重数相同，顺序不同。请核对样本标识，不擅自重排。")
    if not n:
        notes.append("没有可核算的位置。请读缺失原因。")
    summary = dict(total=len(rows),valid=n,match=counts["match"],exception=counts["exception"],
                   unavailable=counts["unavailable"],equal=counts["equal"],distinct_a=len(set(av)),
                   distinct_b=len(set(bv)),same_multiset=same_bag,formula_cells=counts["formula_cells"],
                   exact_unrounded=counts["exact_unrounded"],exact_after_rounding=counts["exact_after_rounding"],
                   maximum_absolute_error=render(max(errors,default=None)),zero_a=counts["zero_a"],
                   both_zero=counts["both_zero"],ratio_denominator=len(ratios),common_ratios=modes(ratios),
                   common_deltas=modes(deltas),missing_reasons=dict(omitted),
                   matched_runs=runs(rows,len(rows) if ws==1 else ws))
    if args.ratio_places is not None:
        displays=Counter(x["ratio_shown"] for x in rows if "ratio_shown" in x)
        summary["ratio_display"]={"places":args.ratio_places,"n":len(ratios),"distinct_exact":len(set(ratios)),
            "distinct_rounded":len(displays),"frequency":dict(displays.most_common())}
        notes.append("显示商按原始数值相除后四舍五入，与 JSON 中 status 记录的等式检验分开计算。并列频数保留全部值。")
    if d is not None:
        summary["suffix"]={k:counts[k] for k in ("on_grid","off_grid","same_tail","same_number",
                            "different_integer","other_same_tail","different","zero_suffix")}
        summary["suffix"].update(last_digit_a=[hist[0][i] for i in range(10)],last_digit_b=[hist[1][i] for i in range(10)])
        notes.append("仅按给定小数网格比较绝对值末位，短小数按位补零，超出网格的不舍入。末位频数没有预设均匀分布。")
    focus="ratios" if (args.ratio_places is not None and slope==1 and weight==0 and offset==0 and tol==0 and args.round is None) else "equation"
    return dict(version="2.0",focus=focus,file=args.file.name,sha256=digest,areas=[r.name for r in areas],
                shape=[hs,ws],rule=dict(factor=args.factor,weight=args.weight,offset=args.offset,
                decimals=args.round,tolerance=args.tolerance,digits=d,tail=tail,cached=args.cached),
                summary=summary,notes=notes,rows=rows)


def markdown(d):
    s = d["summary"]
    def safe(x):
        return re.sub(r'([\\<>&\[\]|\x60*_])',r'\\\1',str(x)).replace("\n"," ").replace("\r"," ")
    def loc(it):
        return "  /  ".join(safe(it[k]["ref"]) for k in "abc" if k in it)
    rule = d["rule"]
    desc = "B = "+rule["factor"]+" × A"
    if rule["weight"] is not None:
        desc+=" + "+rule["weight"]+" × C"
    desc+=" + ("+rule["offset"]+")"
    if rule["decimals"] is not None:
        desc+=f" ，预测值四舍五入至 {rule['decimals']} 位"
    items=["# 逐格复核", "", safe(d["file"]),"","SHA-256 "+d["sha256"],"",
           *[f"- {key.upper()} 区间　{safe(value)}" for key,value in zip("abc",d["areas"])],"",
           desc+"，绝对容差 "+rule["tolerance"]+"。","",
           f"共 {s['total']} 个位置，可算 {s['valid']} 个。符合 {s['match']} 个，反例 {s['exception']} 个，无法核算 {s['unavailable']} 个。",
           f"舍入和容差处理前精确符合 {s['exact_unrounded']} 个。公式单元格 {s['formula_cells']} 个。","",
           f"数值相等 {s['equal']} 对。A 为零 {s['zero_a']} 对。可计算 B/A 的有 {s['ratio_denominator']} 对。",""]
    if d["focus"]=="ratios":
        items=items[:items.index(desc+"，绝对容差 "+rule["tolerance"]+"。")]
        items+=[f"共 {s['total']} 个位置，A、B 可读取 {s['valid']} 对，缺失或不可用 {s['unavailable']} 对。其中 A 为零 {s['zero_a']} 对不计入 B/A。",""]
    if "ratio_display" in s:
        q=s["ratio_display"]
        items.extend(["## 比值按显示精度统计","",
            f"可算 {q['n']} 个原始商，其中 {q['distinct_exact']} 个不同。保留 {q['places']} 位小数后有 {q['distinct_rounded']} 个不同值。",""])
        items.extend(f"- {val}　{cnt} 对" for val,cnt in list(q["frequency"].items())[:10])
        top=list(q["frequency"].items())
        if top and (len(top)==1 or top[0][1]>top[1][1]):
            other=[r for r in d["rows"] if "ratio_shown" in r and r["ratio_shown"]!=top[0][0]]
            if other:
                items+=["","与出现最多的显示商不同的位置",""]+[f"- {loc(r)}　{r['ratio_shown']}" for r in other[:24]]
                if len(other)>24:
                    items+=[f"- 另有 {len(other)-24} 项，见同名 JSON 全表。"]
        if len(q["frequency"])>10:
            items.append("- 其余频数见同名 JSON。")
        items.append("")
    if "suffix" in s:
        z=s["suffix"]
        items.extend(["## 小数末位","",
                 f"按 {rule['digits']} 位小数比较末 {rule['tail']} 位。符合网格 {z['on_grid']} 对，其中末位一致 {z['same_tail']} 对，整值相等 {z['same_number']} 对，整数部分不同而末位一致 {z['different_integer']} 对，其他同尾 {z['other_same_tail']} 对。另有 {z['off_grid']} 对超出网格。",
                 "","|末位|"+"|".join(map(str,range(10)))+"|","|"+"---|"*11,
                 "|A|"+"|".join(map(str,z["last_digit_a"]))+"|","|B|"+"|".join(map(str,z["last_digit_b"]))+"|",""])
    for status,title in (("exception","反例"),("unavailable","无法核算")):
        if status=="exception" and d["focus"]=="ratios":
            continue
        cases=[line for line in d["rows"] if line["status"]==status]
        if not cases:
            continue
        items+=["## "+title,""]
        for x in cases[:24]:
            remark="残差 "+x["error"] if status=="exception" else "，".join(k.upper()+" "+x[k]["skip"] for k in "abc" if k in x and "skip" in x[k])
            items+=["- "+loc(x)+"　"+remark]
        if len(cases)>24:
            items+=[f"- 另有 {len(cases)-24} 项，见同名 JSON 全表。"]
        items+=[""]
    items+=["## 解释范围",""]+["- "+x for x in d["notes"]]
    return "\n".join(items)+"\n"

def parser():
    p = argparse.ArgumentParser(description="按原坐标核对 B = factor × A + weight × C + offset。CSV/TSV 只需 Python 标准库。")
    p.add_argument("file",type=Path)
    for name in ("a","b","c"):
        p.add_argument("--"+name,required=name!="c",help="矩形，例如 Data!A2:A17 或 A2:A17")
    p.add_argument("--factor",default="1",help="A 的系数，可用分数")
    p.add_argument("--weight",help="可选的 C 的系数")
    p.add_argument("--offset",default="0")
    p.add_argument("--tolerance",default="0",help="绝对容差，默认严格相等")
    p.add_argument("--round",type=int,help="比较前仅对预测值四舍五入，负数中点远离零")
    p.add_argument("--ratio-places",type=int,help="另算 B/A 保留指定位数时的频数，不代替原值检验")
    p.add_argument("--digits",type=int,help="另做固定小数位网格检查，不舍入")
    p.add_argument("--tail",type=int,help="取网格末几位，默认取全部小数位")
    p.add_argument("--cached",action="store_true",help="明确接受可能过期的 Excel 公式数值缓存")
    p.add_argument("--out",type=Path,required=True,help="新建 .json 文件，同时写同名 .md")
    return p

def main():
    p=parser()
    opts=p.parse_args()
    out=opts.out
    md=out.with_suffix(".md")
    if out.suffix.lower()!=".json" or out.exists() or md.exists():
        p.error("请使用尚未存在的 .json 输出名，同名 .md 也不能已存在")
    try:
        result=analyse(opts)
        summary=result["summary"]
        doc=markdown(result)
        out.parent.mkdir(parents=True,exist_ok=True)
        with out.open("x",encoding="utf-8") as dst:
            json.dump(result,dst,ensure_ascii=False,indent=2)
        with md.open("x",encoding="utf-8") as dst:
            dst.write(doc)
    except ImportError:
        p.error("工作簿读取需要 defusedxml。请通过 start.py --setup 安装后用 start.py --pair 运行")
    except (OSError,ValueError,KeyError,zipfile.BadZipFile,csv.Error,RuntimeError) as e:
        p.error(str(e))
    if result["focus"]=="ratios":
        q=summary["ratio_display"]
        print(f"可算比值 {q['n']}/{summary['total']}，不同原始商 {q['distinct_exact']}，舍入后不同商 {q['distinct_rounded']}")
    else:
        print(f"可算 {summary['valid']}/{summary['total']}，符合 {summary['match']}，反例 {summary['exception']}，无法核算 {summary['unavailable']}")
    print(md)
    return 0 if (summary["ratio_denominator"] if result["focus"]=="ratios" else summary["valid"]) else 3

if __name__=="__main__":
    sys.exit(main())
