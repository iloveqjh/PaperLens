"""Limited search for close *coverage*, never relaxed numeric equality."""
from collections import Counter, defaultdict, deque
from fractions import Fraction
from decimal import Decimal, ROUND_HALF_UP
import re

CHECKS = {
    "商值集中":"固定显示五位小数的探索性对照。先验原始商是否相等，再查共同分母、标化和单位，勿称严格恒比。",
    "局部恒差":"要求回到完整范围复算，标出每处例外。先排查基线、坐标、重复绘图和共同对照。",
    "局部恒比":"比值只统计 A 非零的位置。先查单位、归一化、分母、定标系数和文件版本。",
    "同尾配对":"按原坐标核对存储值和显示精度，区分整个数相等、整数不同和补零。检查分度与共同分母。",
    "同值异序":"核对样本 ID、分组、排序与重复值的重数。不要靠重排制造逐行一致。"
}
AXIS = re.compile(r"(?i)time\b|seconds?\b|wavelength|index|dose\b|normalized|时间|序号|浓度|归一|温度|波长|频率|坐标")

def monotone(s):
    return all(a<=b for a,b in zip(s,s[1:])) or all(a>=b for a,b in zip(s,s[1:]))

def signal(a,b):
    n=len(a)
    # Exact transforms of the entire run are evaluated by the independent full-run pass.
    offset,hit=Counter(y-x for x,y in zip(a,b)).most_common(1)[0]
    if hit==n:
        return
    if hit*10>=9*n and hit>=8:
        exc=[i for i,(x,y) in enumerate(zip(a,b),1) if y-x!=offset]
        return "局部恒差",f"{hit}/{n} 对满足 B − A = {offset}",dict(delta=str(offset),exceptions=exc,matched=hit,denominator=n)
    if Counter(a)==Counter(b):
        return "同值异序",f"{n} 个值及其重数一致，原序不同",dict(equal=sum(x==y for x,y in zip(a,b)))
    valid=[(i,x,y) for i,(x,y) in enumerate(zip(a,b),1) if x]
    m=len(valid)
    if m>=6 and len({x for _,x,y in valid})>=5:
        # Boyer-Moore selection followed by exact rational cross-products.
        vote=0
        for _,x,y in valid:
            if vote==0:
                den,num,vote=x,y,1
            elif num*x==den*y:
                vote+=1
            else:
                vote-=1
        exc=[i for i,x,y in valid if num*x!=den*y]
        if not exc and all(y==0 for x,y in zip(a,b) if x==0):
            return
        if m>=9 and num and (m-len(exc))*10>=9*m:
            coef=str(Fraction(num)/Fraction(den))
            return "局部恒比",f"{m-len(exc)}/{m} 对非零分母满足 B/A = {coef}，另有 {n-m} 对 A 为零",dict(
                ratio=coef,exceptions=exc,matched=m-len(exc),denominator=m,
                zero_a=[i for i,x in enumerate(a,1) if not x])
        # Detect a concentration at one fixed precision. Never relabel it as exact.
        if 6<=m<=240:
            grid=Decimal("0.00001")
            shown=[(i,(y/x).quantize(grid,rounding=ROUND_HALF_UP)) for i,x,y in valid]
            value,numer=Counter(q for _,q in shown).most_common(1)[0]
            if numer>=6 and numer*5>=4*m and Decimal('0.01')<=abs(value)<=Decimal('100'):
                excluded=[i for i,q in shown if q!=value]
                return "商值集中",f"{numer}/{m} 对非零分母的 B/A 四舍五入到五位小数后为 {value}，未据此判定精确相等",dict(
                    ratio_rounded=str(value),ratio_places=5,exceptions=excluded,denominator=m,matched=numer,
                    zero_a=[i for i,x in enumerate(a,1) if not x])
    if n<10:
        return
    d=max(-v.normalize().as_tuple().exponent for v in a+b)
    if not 1<=d<=8:
        return
    scale=10**d
    ax=[int(abs(v)*scale)%scale for v in a]
    bx=[int(abs(v)*scale)%scale for v in b]
    if min(len(set(ax)),len(set(bx)))<4:
        return
    exc=[i for i,(x,y) in enumerate(zip(ax,bx),1) if x!=y]
    distinct=sum(p==q and int(abs(x))!=int(abs(y)) for p,q,x,y in zip(ax,bx,a,b))
    if len(exc)*10<=n and distinct>=5:
        same=sum(x==y for x,y in zip(a,b))
        return "同尾配对",f"{n-len(exc)}/{n} 对在 {d} 位小数网格上小数部分相同，其中 {distinct} 对整数部分不同，{same} 对整值相等",dict(
            places=d,exceptions=exc,matched=n-len(exc),denominator=n,equal=same,different_integer=distinct)

class Nearby:
    def __init__(self,emit,info):
        self.rows=defaultdict(lambda:deque(maxlen=5))
        self.emit=emit
        self.info=info
        self.total=0
        self.comparisons=0
        self.limited=False

    def add(self,loc,seq):
        n=len(seq)
        if not 6<=n<=1200 or monotone(seq) or self.limited:
            return
        recent=self.rows[loc["axis"],n]
        for prev,old in recent:
            if self.total+n>1500000:
                self.info["limits"].append("局部配对达到 150 万位置预算，精确全段检索另计")
                self.limited=True
                return
            self.total+=n
            self.comparisons+=1
            hit=signal(old,seq)
            if not hit:
                continue
            name,fact,data=hit
            rank=2 if name in {"同值异序","同尾配对","商值集中"} else 3
            if AXIS.search(prev["label"]+" "+loc["label"]):
                rank=1
            exc=data.get("exceptions",[])
            if exc:
                fact+="。段内例外序号 "+", ".join(map(str,exc[:8]))+(" 等" if len(exc)>8 else "")
            self.emit(name,rank,fact,[prev,loc],dict(n=n,A=list(map(str,old)),B=list(map(str,seq)),**data))
        recent.append((loc,seq))
