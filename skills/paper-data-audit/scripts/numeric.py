"""Numeric evidence. Coordinates are 1-based. No formula evaluation or imputations."""
from collections import Counter,defaultdict
from decimal import Decimal,InvalidOperation,localcontext
import csv,zipfile,re,hashlib
from openpyxl import load_workbook
from openpyxl.utils import get_column_letter as col
from openpyxl.formula.translate import Translator
from itertools import chain
from patterns import CHECKS, Nearby

D=Decimal
NOTE={**CHECKS,
'平移':'先排除基线扣除、传感器校正及同一组的派生列。核对两个标签是否声称独立测量。',
'重复':'先核对共享对照、同一批样本重新绘图、重复导出、时间轴与技术重复。',
'比例':'先排除单位转换、面积归一化、标准曲线和百分比换算。',
'线性变换':'查明是否为标准曲线、校正或单位换算。两列的因果方向不能单靠拟合确定。',
'等差':'先查时间、梯度、坐标轴和模拟值，孤立等差不升级。',
'同尾':'检查保留位数、取整、计量步长和固定分母。数值尾数不等于仪器精度。',
'公式引用':'先读公式。归一化、单位换算和统计汇总都可产生合法引用。检查该列是否被称为独立原测量。'}
def parse(x):
    if isinstance(x,bool) or x is None:return
    t=str(x).strip()
    if len(t)>48 or not re.fullmatch(r'[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d{1,3})?',t):return
    try:
        n=D(t)
        if n.is_finite() and abs(n.adjusted())<=60 and len(n.as_tuple().digits)<=24:return n
    except InvalidOperation:pass

def sheets(path,info):
    if path.stat().st_size>35_000_000:raise ValueError('表格超过 35 MB')
    if path.suffix.lower() in {'.csv','.tsv'}:
        with path.open(encoding='utf-8-sig',newline='') as f:
            yield '文本',csv.reader(f,delimiter='\t' if path.suffix.lower()=='.tsv' else ',',strict=True)
        return
    with zipfile.ZipFile(path) as z:
        if len(z.filelist)>6000 or sum(x.file_size for x in z.filelist)>150_000_000:raise ValueError('工作簿展开超限')
    a=load_workbook(path,read_only=True,data_only=False,keep_links=False)
    try:
        for sh in a.worksheets:
            if (sh.max_column or 0)>2500 or (sh.max_row or 0)>300000:
                info['limits'].append(sh.title+' 超出行列上限');continue
            yield sh.title,sh.iter_rows(values_only=True)
    finally:a.close()

def inspect_tables(paths,add):
    info=dict(sheets=0,values=0,runs=0,axis_like=0,formulas=0,limits=[],table_files=0)
    signatures={};per_kind=Counter()
    def emit(key,score,reason,refs,details):
        per_kind[key]+=1
        if per_kind[key]<=80:
            add(dict(kind=key,rank=score,fact=reason,check=NOTE[key],refs=refs,detail=details))
    near=Nearby(emit,info)
    def run(seq,name,sheet,axis,k,start,head):
        n=len(seq)
        if n<6:return
        info['runs']+=1
        if len(set(seq))<5:return
        def cell(i):return col(k)+str(i) if axis=='列' else col(i)+str(k)
        loc=dict(file=name,sheet=sheet,area=cell(start)+':'+cell(start+n-1),label=head,axis=axis)
        diff=seq[1]-seq[0]
        if all(y-x==diff for x,y in zip(seq,seq[1:])):
            info['axis_like']+=1
            if n<=60 and diff%1 and not re.search(r'(?i)time|dose|index|no\.?|编号|时间|浓度|梯度|min\b|wavelength|frequency',head):
                emit('等差',1,f'{n} 个连续数，公差 {diff}',[loc],dict(n=n,A=list(map(str,seq))))
            return
        if n>=12 and n<=3000:
            places=Counter(-v.normalize().as_tuple().exponent for v in seq)
            place,num=places.most_common(1)[0]
            if 1<=place<=6 and num==n:
                digits=Counter(int(abs(v).scaleb(place))%10 for v in seq)
                d,f=digits.most_common(1)[0]
                if f/n>=.8:
                    emit('同尾',2,f'{f}/{n} 个数的小数第 {place} 位为 {d}',[loc],dict(n=n,histogram=dict(digits),A=list(map(str,seq))))
        if n>150000:
            info['limits'].append(f'{sheet} {loc["area"]} 超过 150000 个连续值');return
        near.add(loc,seq)
        # Index by normalized order. A candidate must pass an exact Decimal cross-product check.
        anchor=next(x for x in seq if x!=seq[0])-seq[0]
        key=(n,hashlib.blake2b(','.join(str(round(float((seq[t]-seq[0])/anchor),9)) for t in range(n)).encode(),digest_size=16).digest())
        if key not in signatures:
            signatures[key]=(loc,seq,anchor);return
        orig,xs,den=signatures[key]
        if not all((x-xs[0])*anchor==(y-seq[0])*den for x,y in zip(xs,seq)):return
        offset=seq[0]-xs[0]
        if anchor==den:kind='重复' if offset==0 else '平移'
        elif seq[0]*den==xs[0]*anchor:kind='比例'
        else:kind='线性变换'
        # Exact coefficients are recorded as fractions, avoiding decimal truncation.
        from fractions import Fraction
        m=Fraction(anchor)/Fraction(den);b=Fraction(seq[0])-m*Fraction(xs[0])
        why={'重复':'B = A','平移':f'B − A = {offset}','比例':f'B = ({m}) × A','线性变换':f'B = ({m}) × A + ({b})'}[kind]
        rank=3 if n<8 or kind=='比例' else 5
        if re.search(r'(?i)time\b|temp\b|nm\b|wavelength|wavenumbers?\b|δ\s*\(ppm\)|frequency|normalized|index|时间|序号|编号|浓度|温度|波长|频率|归一',head+' '+orig['label']):rank=1
        if kind=='重复' and (all(x<=y for x,y in zip(seq,seq[1:])) or all(x>=y for x,y in zip(seq,seq[1:]))):
            rank=1;why+='，单调序列，先查共用坐标'
        elif kind=='重复' and not (head and orig['label']) and n>=64:
            rank=2;why+='，长列缺少标签，先核对数据布局'
        elif rank==1:why+='，表头提示坐标或派生量'
        emit(kind,rank,f'{n}/{n} 对数据满足 {why}',[orig,loc],
             dict(n=n,A=list(map(str,xs)),B=list(map(str,seq)),slope=str(m),intercept=str(b)))
    def handle(rows,name,title):
        info['sheets']+=1; active={};heads={};form={};seen=0
        def end(j):
            if j in active:
                start,seq,h=active.pop(j)
                run(seq,name,title,'列',j,start,h)
        def stop_formula(j):
            if j in form:
                ini,last,shape,first,final,h=form.pop(j)
                if last-ini+1>=5:
                    emit('公式引用',2,f'{last-ini+1} 行沿用同一相对引用公式，未执行公式',
                        [dict(file=name,sheet=title,area=f'{col(j)}{ini}:{col(j)}{last}',label=h,axis='列')],
                        dict(first=first,last=final,n=last-ini+1))
        for i,row in enumerate(rows,1):
            seen+=len(row)
            if seen>1800000 or info['values']>=1200000 or len(row)>2500:
                info['limits'].append(title+' 超出单页或批次数值上限');break
            line=[];h='';present=set();formcols=set()
            for j,v in enumerate(chain(row,[None]),1):
                val=parse(v)
                if val is not None:
                    present.add(j);info['values']+=1;line.append(val)
                    if j not in active:active[j]=(i,[],heads.get(j,''))
                    active[j][1].append(val)
                else:
                    if len(line)>=6:run(line,name,title,'行',i,j-len(line),h)
                    line=[]
                    if isinstance(v,str) and v.strip():
                        if v.startswith('='):
                            info['formulas']+=1
                            if len(v)<350 and re.search(r'(?i)\$?[A-Z]{1,3}\$?\d+',v):
                                pos=f'{col(j)}{i}'
                                try:shape=Translator(v,origin=pos).translate_formula('DZZ400000')
                                except Exception:shape=v
                                if j in form and form[j][2]!=shape:stop_formula(j)
                                if j not in form:form[j]=[i,i,shape,v,v,heads.get(j,'')]
                                form[j][1]=i;form[j][4]=v;formcols.add(j)
                        else:
                            h=v.strip()[:100];heads[j]=h
            for j in sorted(active.keys()-present):end(j)
            for j in sorted(form.keys()-formcols):stop_formula(j)
        for j in list(active):end(j)
        for j in list(form):stop_formula(j)
    with localcontext() as ctx:
        ctx.prec=320
        for path in paths:
            try:
                pre=info['sheets']
                for title,rows in sheets(path,info):
                    handle(rows,path.name,title)
                    if info['values']>=1200000:break
                info['table_files']+=int(info['sheets']>pre)
            except Exception as e:info['limits'].append(path.name+' '+str(e)[:250])
            if info['values']>=1200000:
                info['limits'].append('达到 120 万数值预算，余表未查');break
    info['nearby_pairs']=near.comparisons
    info['nearby_positions']=near.total
    info['candidates']=dict(per_kind)
    for key,count in per_kind.items():
        if count>80:info['limits'].append(f'{key} 仅保留前 80/{count} 条')
    return info
