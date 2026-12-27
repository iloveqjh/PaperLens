"""Infer feasible integer counts from a displayed percentage. No probability claim."""
import argparse
import json
import math
from fractions import Fraction
from evidence import number, render

def counts(total, percent, places):
    if not 1<=total<=10**12 or not 0<=places<=12:
        raise ValueError("总数应为 1 至 10^12，保留位数应为 0 至 12")
    p = number(percent)
    scale = 10**places
    if p is None or not 0<=p<=100 or (p*scale).denominator!=1:
        raise ValueError("请提供 0–100 的百分数，且精度不超过指定的小数位数")
    exact = p*total/100
    half = Fraction(1,2*scale)
    low = max(0, math.ceil((p-half)*total/100))
    high = min(total, math.ceil((p+half)*total/100)-1)
    return dict(total=total,percentage=render(p),places=places,
                exact_numerator=int(exact) if exact.denominator==1 else None,
                rounded_min=low if low<=high else None,rounded_max=high if low<=high else None,
                choices=max(high-low+1,0))

def main():
    parser=argparse.ArgumentParser(description="计算单个未加权计数对应百分数时的可行整数范围")
    parser.add_argument("total",type=int)
    parser.add_argument("percent",help="百分数，例如 12.5。不要输入百分号或比例小数")
    parser.add_argument("--places",required=True,type=int,help="百分数保留的小数位数")
    parser.add_argument("--json",action="store_true")
    a=parser.parse_args()
    try:
        r=counts(a.total,a.percent,a.places)
    except ValueError as err:
        parser.error(str(err))
    if a.json:
        print(json.dumps(r))
        return
    print("按精确值反推，计数为",r["exact_numerator"] if r["exact_numerator"] is not None else "无整数解")
    print(f"按四舍五入反推，计数可为 {r['rounded_min']} 至 {r['rounded_max']}，共 {r['choices']} 种" if r["choices"] else "按四舍五入反推，无整数解")
    print("限已知同一分母、单个整数计数和常规四舍五入。不适用于加权、均值、估计值或不同舍入规则。")
if __name__=="__main__":
    main()
