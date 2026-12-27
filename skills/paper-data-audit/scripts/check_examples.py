"""Local regression cases with synthetic numbers only."""
import csv
import json
import tempfile
from decimal import Decimal, localcontext
from fractions import Fraction
from pathlib import Path
from zipfile import ZipFile
from openpyxl import Workbook
from count_range import counts
from evidence import analyse,parser,render,rounded,markdown
from patterns import signal,Nearby

def verify(root):
    assert rounded(Fraction(-235,100),1)==Fraction(-24,10)
    assert render(Fraction(-1,400))=="-0.0025" and render(Fraction(3,11))=="3/11"
    def examine(f,a,b,*kw):
        return analyse(parser().parse_args([str(f),"--a",a,"--b",b,"--out","demo.json",*kw]))
    def table(values):
        f=root/"pairs.csv"
        with f.open("w",encoding="utf-8-sig",newline="") as dst:
            csv.writer(dst).writerows(values)
        return f
    f=Path(__file__).resolve().parents[1]/"examples"/"check.csv"
    d=examine(f,"A2:A8","B2:B8","--offset","0.40")
    s=d["summary"]
    assert (s["total"],s["match"],s["exception"],s["unavailable"])==(7,5,1,1)
    assert d["rows"][4]["error"]=="0.01" and "B6" in markdown(d) and "B8" in markdown(d)
    assert [v["n"] for v in s["matched_runs"]]==[4,1]
    f=table([["3.12","4.12"],["3.123","4.123"],["4.66","4.66"],["2.10","7.1"],["",""],["8","N/A"]])
    d=examine(f,"A1:A6","B1:B6","--digits","2")
    z=d["summary"]["suffix"]
    assert z["on_grid"]==3 and z["off_grid"]==1 and z["same_tail"]==3
    assert z["same_number"]==1 and z["different_integer"]==2 and z["last_digit_a"][0]==1
    assert d["summary"]["unavailable"]==2 and d["rows"][1]["tail_status"]=="off_grid"
    f=table([["5.123456","5.723456"],[0,0],[0,2]])
    s=examine(f,"A1:A3","B1:B3","--digits","6","--tail","5")["summary"]
    assert s["suffix"]["other_same_tail"]==1 and s["ratio_denominator"]==1 and s["both_zero"]==1 and s["zero_a"]==2
    f=table([[0,0],[3,1],[6,"2.000000001"],[9,4]])
    d=examine(f,"A1:A4","B1:B4","--factor","1/3","--tolerance","0.000000001")
    assert d["summary"]["match"]==3 and d["summary"]["exact_unrounded"]==2
    f=table([[1,"1.23454"],[2,"2.46906"],[3,"3.70356"],[0,6]])
    q=examine(f,"A1:A4","B1:B4","--ratio-places","4")["summary"]["ratio_display"]
    assert q["distinct_exact"]==3 and q["frequency"]=={"1.2345":3} and q["n"]==3
    f=table([[1,"1.25","1.50"],[3,"3.00","3.01"],[4,4,""]])
    d=examine(f,"A1:A3","B1:B3","--c","C1:C3","--factor","1/2","--weight","0.5","--round","2")
    assert [r["status"] for r in d["rows"]]==["match","exception","unavailable"]
    assert d["rows"][1]["target"]=="3.01"
    f=table([[3,2,2,3],[7,9,9,7]])
    s=examine(f,"A1:B2","C1:D2")["summary"]
    assert s["same_multiset"] and s["equal"]==0
    for aa,bb,args in [("A1:A2","A1:B1",[]),("A2:A1","B2:B1",[]),("A1","B1",["--factor","1/0"]),
                     ("A1","B1",["--tolerance","-0.01"]),("A1","B1",["--tail","3"])]:
        try:examine(f,aa,bb,*args)
        except ValueError:pass
        else:raise AssertionError((aa,bb,args))
    wb=Workbook()
    sh=wb.active
    sh.title="Set A"
    sh.append([1,2,3])
    sh.append(["=B1+1","=C1","N/A"])
    sh=wb.create_sheet("Set B")
    sh.append([3,3,1])
    tmp=root/"base.xlsx"
    wb.save(tmp)
    fixed=root/"from-disk.xlsx"
    with ZipFile(tmp) as source,ZipFile(fixed,"w") as result:
        for item in source.infolist():
            val=source.read(item)
            if item.filename=="xl/worksheets/sheet1.xml":
                from xml.etree import ElementTree as ET
                sheet=ET.fromstring(val)
                sheet.find(".//{*}c[@r='A2']/{*}v").text="3"
                val=ET.tostring(sheet)
            result.writestr(item,val)
    d=examine(fixed,"'Set A'!A2:C2","Set B!A1:C1")
    assert d["summary"]["valid"]==0 and d["summary"]["formula_cells"]==2 and d["rows"][0]["a"]["formula"]=="=B1+1"
    s=examine(fixed,"Set A!A2:C2","Set B!A1:C1","--cached")["summary"]
    assert s["valid"]==1 and s["match"]==1 and s["unavailable"]==2
    c=counts(2500,"2.0",1)
    assert c["exact_numerator"]==50 and (c["rounded_min"],c["rounded_max"])==(49,51)
    assert counts(3,"33.3",1)["choices"]==1 and counts(3,"33.3",1)["exact_numerator"] is None
    assert counts(3,"20.0",1)["choices"]==0
    for total in [1,3,17,80,205]:
        for places in [0,1,2]:
            for p in ["0","5","10","20","25","50","75","80","99","100"]:
                brute=[n for n in range(total+1) if rounded(Fraction(100*n,total),places)==int(p)]
                row=counts(total,p,places)
                assert row["choices"]==len(brute)
                if brute:assert row["rounded_min"]==brute[0] and row["rounded_max"]==brute[-1]
    with localcontext() as ctx:
        ctx.prec=320
        a=list(map(Decimal,["3.41","2.49","1.57","4.13","2.18","3.19","5.33","1.34","9.62","8.84"]))
        b=[v*3 for v in a]
        b[3]+=1
        name,_,rec=signal(a,b)
        assert name=="局部恒比" and rec["exceptions"]==[4]
        b=[v+(i%4)+1 for i,v in enumerate(a)]
        assert signal(a,b)[0]=="同尾配对"
        assert signal(a,a[2:]+a[:2])[0]=="同值异序"
        assert signal(a,[v*1000 for v in a]) is None
        a7=a[:7]
        b7=[v*(Decimal('1.335')+Decimal('0.0000001')*i) for i,v in enumerate(a7)]
        b7[2]+=1
        name,_,out=signal(a7,b7)
        assert name=="商值集中" and out["exceptions"]==[3] and out["matched"]==6
        samples=[]
        test=Nearby(lambda *k:samples.append(k),dict(limits=[]))
        test.add(dict(axis="列",label="Time"),sorted(a))
        test.add(dict(axis="列",label="Time"),sorted(b))
        assert not samples
    print("PASS paired ranges, counts (150 enumerations), rounding, cached and missing formulas, exceptions, suffixes, reordered series, axes")
if __name__=="__main__":
    with tempfile.TemporaryDirectory() as tmp:
        verify(Path(tmp))
