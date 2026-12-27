# 逐格核算

同一个文件可跨工作表。工作表区分大小写，保留空格。两端必须具有相同的行列形状，按原顺序从左到右逐行对应，不删空、不排序。每次选择未占用的输出名，程序写同名 JSON 和 Markdown。下面从技能目录运行，示例中只有 `examples/check.csv` 是随包文件，其他名字代表使用者自己的文件。

## 最快验证

```powershell
python scripts/evidence.py examples/check.csv --a A2:A8 --b B2:B8 --offset 0.40 --out check01.json
python scripts/count_range.py 2500 2.0 --places 1
```

第一条应返回 7 个位置、6 个可算、5 个符合、1 个反例、1 个无法计算。第 6 行残差为 +0.01，第 8 行缺 B。第二条按精确值推得 50，按显示值允许 49 至 51。CSV 与 TSV 用 UTF-8 编码，列按 A、B、C 编号，表头也占一行。

## 常用命令

读取 Excel 需要 defusedxml。已有合适的 Python 可以直接使用 `scripts/evidence.py`，也可在首次执行 `python scripts/start.py --setup` 后调用独立环境。

```powershell
python scripts/start.py --pair data.xlsx --a "Day 1!C2:C33" --b "Day 2!F2:F33" --out same.json
python scripts/start.py --pair data.xlsx --a "Tab!B4:D18" --b "Tab!G4:I18" --factor 5/4 --out factor.json
python scripts/start.py --pair data.xlsx --a "Tab!B4:B18" --b "Tab!C4:C18" --ratio-places 5 --out ratios.json
python scripts/start.py --pair data.xlsx --a "Tab!B4:B18" --b "Tab!C4:C18" --digits 6 --tail 5 --out tail.json
python scripts/start.py --pair data.xlsx --a "Tab!A2:A16" --b "Tab!D2:D16" --c "Tab!B4:B18" --factor 1/2 --weight 1/2 --offset=-0.12 --round 3 --out lag.json
```

|参数|计算口径|
|---|---|
|`--a`、`--b`|默认检验 B=A。A、B 是两块矩形。在同一文件内可跨表。|
|`--factor`、`--offset`|检验 B=factor × A + offset。系数可用分数。默认 1 和 0。负分数用 `--factor=-1/3`。|
|`--c` 和 `--weight`|成对提供，在右端加入 weight × C。第三段可从不同起始行开始。末尾缺输入仍保留对应位置。|
|`--round`|仅对预测结果按指定位数四舍五入，恰好一半时远离零。保留未舍入的预测结果。|
|`--tolerance`|比较舍入后预测值与 B 的绝对差，默认 0。不得为凑齐全段调整容差。|
|`--ratio-places`|另算所有可算的 B/A，记录舍入前后不同商数量和完整显示商频数。A=0 时不计商。未指定其他变换时，报告以商为主。|
|`--digits D --tail K`|在 D 位小数网格比较绝对值最后 K 位，默认 K=D。短小数补零。不能精确落在网格的值记为 off_grid，不自行舍入。|
|`--cached`|允许用公式单元格中保存的数值缓存，公式仍另列。未启用时跳过公式值。空缓存不补算。|

## 如何读输出

- JSON 的 `areas` 和 `shape` 是提交的原范围，`rows` 中每格带工作表、坐标、存储文本、类型、样式编号和可用的公式信息。数值比例必要时保留分数。非数值型工作簿单元格的 `raw` 可能是共享字符串编号，查文字请回到原工作簿。
- `status` 只针对指定等式。`match` 代表满足给定比较口径，`exception` 代表超差，`unavailable` 代表至少一格不可用。`exact_unrounded` 与 `exact_after_rounding` 另计。`error` 为 B 减去最终预测值。比值和末位是独立统计。
- `summary.matched_runs` 列出连续符合区间。二维区间按行断开，单列按纵向延续。`same_multiset` 仅指所有可算位置上的数值及重数一致，不能用它证明行与行的对应关系。
- `summary.suffix` 中，`same_tail` 由 `same_number`、`different_integer` 和 `other_same_tail` 三个互斥计数组成。`zero_suffix` 与这三者交叉。`last_digit_a` 和 `last_digit_b` 按 0 至 9 排列。它们仅统计同一对均可用且都符合网格的位置。需要单列直方图时可把同一列同时传给 A 与 B，只读直方图，忽略自比较。
- 原始 Excel 数字可能以长小数保存。直接读 XML 时，视觉上一致的值也可能存在很小的存储差异。明确选择精度需要依据实验记录或显示规则。比较屏幕可见的末位时，应单独保存从原表导出的显示值文件和导出方法，并与存储值的结果并列。
- 逐格入口每块最多 100000 个位置，文件最多 300 MB，目标 Excel 工作表展开合计最多 600 MB。保留隐藏行，日期序号、百分数格式、共享公式和合并单元格须回看原表。遇到不支持的旧格式先导出只读副本并保留原件。该入口不从 PDF 或图像抄数。
- 不把模型结论写回原表。`count_range.py` 只接受百分数，例如 2.0 表示 2.0%，`--places` 是百分数的小数位数，可加 `--json`。
