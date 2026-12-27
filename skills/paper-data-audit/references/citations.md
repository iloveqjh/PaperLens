# DOI 引用与出版记录核验

先找出文中出现了哪些 DOI，再区分正文提及、参考表条目和单独清单。一篇作品在正文里被反复引用很常见。即使同一个 DOI 出现在参考表的两条记录里，也要先回原页排除版面重排、附录重复列示和不同章节独立编目的情况。

## 运行

在包含 `SKILL.md` 的技能目录中执行。默认离线，文本核对只需 Python 3.11 或更高版本。`--out` 指定新的 JSON 文件，同时生成同名 Markdown，两者任一已存在都会中止。

```powershell
python scripts/citation_audit.py references.txt --out run01/citations.json
python scripts/citation_audit.py article.pdf --out run02/citations.json
python scripts/citation_audit.py papers.tsv --online --limit 5 --out run03/citations.json
```

Windows 便携版可将命令开头的 `python` 换成 `..\..\runtime\python.exe -X utf8 -B`，仍在技能目录运行。读取 PDF 使用同目录的 `text_audit.py` 和可选依赖 `pypdfium2`。命令只读取可提取的文字层，遵守文件复制权限。最多读取 60 MB PDF 的前 60 页，每页最多 32,000 个字符，合计至多 400,000 个字符，读取警告见报告。图片扫描页请另行核对。已有提取文本可以直接用 UTF-8 保存，换页符 `\f` 划分页码。

## 选择输入格式

- **正文或书目。** 支持不超过 4 MB 的 UTF-8 纯文本。单独成行的 `References`、`Bibliography` 等标题或“参考文献”会进入参考表。优先使用 `[1]`、`1.`、`1)` 等编号分条，未编号时仅按空行或独立 DOI 行等明确边界划分。只有识别出不同参考条目才提示重复。缺少标题、双栏错序、断行、无编号混排、多个章节复用同一编号都可能漏掉或错分条目。
- **仅核 DOI。** 每行放一个普通 DOI、`doi:` 标识或 `doi.org`、`dx.doi.org` 解析器链接。裸编号按常见 ASCII 格式识别，统一小写，去除常见句末标点。对网址仅接受上面两个完整主机名，不访问原链接、跳转页或出版商页面。相似域名、带凭据的链接、路径不完整或异常字符均留给人核实。特殊旧式标识、Unicode 后缀、印刷换行和合法的末尾标点可能超出识别范围。[DOI 基金会手册](https://www.doi.org/doi-handbook/DOI_Handbook_Final.pdf)
- **核对给定题名和年份。** 使用三列 TSV，每行按“DOI、题名、年份”排列，列间用真实制表符，缺项留空。表头可省略。不会从普通参考文献的若干数字中猜测出版年。下面是演示格式的虚构条目，联网查询时请替换成自己的记录。

```text
DOI	title	year
10.1234/example-a	示例题名	2023
10.1234/example-b		2024
```

题名按 Unicode 兼容规范化、忽略大小写和标点后比较。请人工核对译名、修订版、上下标和副标题。年份分别查看 `published-online`、`published-print`、`published` 和 `issued`，任一吻合即记为匹配。登记日期和索引日期不作为出版年。给定字段为空不比较，未取得记录或对应元数据时为“无法判断”。

## 联网的范围

只有显式传 `--online` 才会向 [Crossref 官方 REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/) 查询。首次出现的 DOI 按顺序去重，单次默认最多 10 个，`--limit` 可取 1 至 50。查询只发编号和请求头，不发正文、题名或 PDF。可选 `--mailto` 会额外将联系邮箱交给 Crossref，若不想提供就省略，报告不含该参数。串行请求，遇到 403、429 或连续三次服务不可用时保留已完成的记录并停止继续查询。[访问规则](https://www.crossref.org/documentation/retrieve-metadata/rest-api/access-and-authentication/)

查不到记录可能与其他 DOI 注册机构、元数据尚未同步或编号抄录错误有关。重复提及、查无记录以及题名或年份差异均不直接支持造假判断。

## 读报告

1. 先看 `summary` 和 `issues`。`mentions` 统计全部提及，`unique` 按 DOI 去重，`repeated_mentions` 统计出现多次的不同 DOI 数，`duplicate_references` 统计分布在不同参考条目的 DOI 数。`missing` 为缺失提示数，含空 DOI 栏、空标记和未读到 DOI 的编号条目。文献本身可能没有 DOI。
2. 逐处看 `entries`。`page`、`line`、`column` 和 `end_column` 从 1 起算，列号含末列。按提取文本的字符定位，行号逐页重置。`section` 为 `body`、`reference` 或 `list`。`reference` 是识别出的条目序号，纸面标号另存为 `reference_label`。`duplicate_references[].locations` 只列各条目的第一处。PDF 坐标必须回原页确认。
3. `records` 按 DOI 汇总。`checked_at` 记录 UTC 查询时间，`url` 是查询接口，`response_sha256` 对应当次成功响应的原始字节。查询状态可为离线、未查、未返回、不可用或已匹配。`differences` 按出现差异的输入行计数，题名和年份同时不符也只记一行。
4. 查 `updates` 时必须区分方向。`updated-by` 表示另一条公告对当前条目作出更新，`update-to` 指当前条目对另一作品作出更新。公告自身不能因此被标记为已撤稿。`source` 可能是出版商或 Retraction Watch。按关联 DOI、更新类型、日期和方向复核出版方公告，同一公告可能被多方记录。其他 `relation.*` 字段按原关系名解释。[Crossref 更新登记](https://www.crossref.org/documentation/register-maintain-records/maintaining-your-metadata/registering-updates/) · [Retraction Watch 字段说明](https://www.crossref.org/documentation/retrieve-metadata/retraction-watch/)
5. 把引用版本和当时可见的公告日期放在一起核对。更正可能只影响某一处，公告也可能晚于引用。只看 Crossref 未检出更新不能证明没有更新。缺失、格式和更新提示均需人工复核。
