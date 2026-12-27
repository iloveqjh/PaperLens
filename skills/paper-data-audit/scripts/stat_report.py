"""Conservative consistency checks. Never assign intent or estimate fraud prevalence."""
import argparse
from decimal import Decimal as D
import math
import re

# x is in [0, 1]. Continued fraction evaluated on the better-conditioned side.
def beta_fraction(a, b, x):
    def safe(value):
        return math.copysign(1e-280, value) if abs(value) < 1e-280 else value
    c, d = 1., 1. / safe(1 - (a + b)*x/(a + 1))
    f = d
    for m in range(1, 501):
        q = a + 2*m
        for term in (m*(b-m)*x/((q-1)*q), -(a+m)*(a+b+m)*x/(q*(q+1))):
            d = 1. / safe(1 + term*d)
            c = safe(1 + term/c)
            change = d*c
            f *= change
        if abs(change-1) < 3e-14:
            return f
    raise ArithmeticError('迭代未收敛，需另行复核')


def t_two_sided(t, df):
    if not 0 < df <= 100000 or not abs(t) <= 10000:
        raise ValueError('t 或自由度超出支持范围')
    if not t:
        return 1.
    a, b = df/2., .5
    x, y = df/(df+t*t), t*t/(df+t*t)
    front = math.exp(math.lgamma(a+b)-math.lgamma(a)-math.lgamma(b)+
                     a*math.log(x)+b*math.log(y))
    p = (front*beta_fraction(a, b, x)/a if x < (a+1)/(a+b+2)
         else 1-front*beta_fraction(b, a, y)/b)
    return max(0., min(1., p))


def bounds(text):
    if not re.fullmatch(r'[+-]?(?:\d{1,12}(?:\.\d{0,12})?|\.\d{1,12})', text):
        raise ValueError('只支持普通十进制数，整数和小数部分各至多 12 位')
    d = D(text)
    if not d.is_finite() or len(text)>28 or d.as_tuple().exponent < -12:
        raise ValueError('请输入有限小数，至多 12 位小数')
    margin = D(5).scaleb(d.as_tuple().exponent - 1)
    return d-margin, d+margin


def test_t(t, df, sign, p):
    """Check both directions of one-tail and two-tail p for an integer df."""
    a,b = map(float,bounds(t))
    lower,upper = map(float,bounds(p))
    if not 0<=D(p)<=1:
        raise ValueError('p 不在 [0, 1] 内，先回看原文')
    lo = t_two_sided(max(abs(a),abs(b)),df)
    hi = t_two_sided(0 if a<=0<=b else min(abs(a),abs(b)),df)
    tests = {'双侧':(lo,hi), '单侧较小尾':(lo/2,hi/2), '单侧较大尾':(1-hi/2,1-lo/2)}
    if sign in ('<','≤','<='):
        lower,upper = 0,float(p)
    elif sign in ('>','≥','>='):
        lower,upper = float(p),1
    elif sign!='=':
        raise ValueError('只支持等号或常见不等号')
    fits = [label for label,(x,y) in tests.items() if y+1e-8 >= lower and x-1e-8 <= upper]
    return dict(compatible=fits,two_sided=[lo,hi],alternatives=tests,
        detail=f't({df}) = {t}，p {sign} {p}。计入 t 的末位舍入，双侧 p 约在 {lo:.7g}–{hi:.7g}。'
        + ('显示值与'+'、'.join(fits)+'相容。' if fits else '按一般未校正 t 检验，单双侧均未对上。'))


FORM=re.compile(
    r'(?<![a-zA-Z0-9_])t\s*[(（]\s*(?P<df>\d{1,6})\s*[)）]\s*[=＝]\s*'
    r'(?P<t>[-+−]?(?:\d{1,5}(?:\.\d{1,9})?|\.\d{1,9}))\s*[,，;；]\s*'
    r'[pP]\s*(?P<sign><=|>=|[<>=≤≥])\s*(?P<p>(?:[01](?:\.\d{1,10})?|\.\d{1,10}))'
    r'(?![a-zA-Z0-9_%×]|\.\d|\s*[×x]\s*10)',re.I)


def scan(pages, limit=300):
    checks=[]
    for page, text in enumerate(pages,1):
        for line,body in enumerate(text.splitlines(),1):
            for m in FORM.finditer(body):
                if len(checks)>=limit:
                    return checks,True
                try:
                    result=test_t(m['t'].replace('−','-'),int(m['df']),m['sign'],m['p'])
                except (ArithmeticError,ValueError) as exc:
                    result=dict(compatible=None,detail=str(exc))
                checks.append(dict(page=page,line=line,column=m.start()+1,**result))
    return checks,False


def integer_mean(n, mean):
    if not 1<=n<=1_000_000_000:
        raise ValueError('样本量应为正整数且不超过十亿')
    a,b=bounds(mean)
    low,high=math.ceil(a*n),math.floor(b*n)
    return dict(n=n,mean=mean,possible=low<=high,
        detail=(f'整数总和的保守候选范围为 {low}–{high}，仍需核对边界舍入策略。' if low<=high else
        '显示精度内没有可能的整数总和。先核对实际分母、加权、插补及是否为多题平均。'))


if __name__=='__main__':
    import json
    p=argparse.ArgumentParser(description='统计量的显示精度核对')
    sub=p.add_subparsers(dest='cmd',required=True)
    tm=sub.add_parser('t')
    tm.add_argument('t')
    tm.add_argument('df',type=int)
    tm.add_argument('p')
    tm.add_argument('--sign',default='=')
    avg=sub.add_parser('mean')
    avg.add_argument('count',type=int)
    avg.add_argument('mean')
    args=p.parse_args()
    try:
        out=(integer_mean(args.count,args.mean) if args.cmd=='mean' else test_t(args.t,args.df,args.sign,args.p))
    except (ValueError,ArithmeticError) as exc:
        p.error(str(exc))
    print(json.dumps(out,ensure_ascii=False,indent=2))
