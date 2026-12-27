# 使用手册

## 从社区仓库使用

将 `skills/paper-data-audit` 整个目录复制到要使用它的项目下的 `.agents/skills/`，使入口位于 `.agents/skills/paper-data-audit/SKILL.md`。重新打开该项目，在 Codex 里输入 `$paper-data-audit` 和材料路径。若已有同名目录，先比对本地改动再决定是否替换。

从命令行运行时，先进入 `skills/paper-data-audit`。只检查两份合成稿可直接执行 `python -B -X utf8 scripts/check_integrity.py`。表格、图片和 PDF 需要额外依赖。可在独立虚拟环境运行 `python -m pip install -r requirements.txt` 后直接调用脚本。使用 `start.py` 启动器时，改用 `python scripts/start.py --setup` 创建启动器自己的环境，再执行 `python scripts/start.py --self-test`。安装依赖需要联网或已配置的本地缓存。

无需配置在线模型即可运行本地规则。真实材料和输出请放在仓库外，尤其不要把审稿文件、私有笔记、凭据和原始数据添加到示例目录。项目代码和文档采用 [PolyForm Noncommercial 1.0.0](../LICENSE)。第三方内容依其原有许可处理。

## 新增的综合复核

在 Skill 目录使用以下命令。系统 Python 3.11+ 可直接检查两份文字样例。旧版独立环境升级后，读取 PDF 前重跑一次 `python scripts/start.py --setup` 补齐依赖。已拿到 PaperLens 便携版，可在技能目录用 `..\..\runtime\python.exe -X utf8 -B` 替代命令开头的 `python` 运行具体脚本，无需额外安装。

```powershell
python scripts/integrity.py examples/模拟稿-A.md examples/模拟稿-B.md --out trial-text
python scripts/check_integrity.py
python scripts/start.py --integrity article.pdf article2.pdf --out text-batch
python scripts/jats_text.py article.xml --out work/article.txt
python scripts/integrity.py work/article.txt --out work/article-review
```

前两条命令使用虚构材料或本地自测，后面三条需提供文件。两份样稿有 124 个连续规范化字符重合，一份稿子把同一个虚构 DOI 列在两行。两个 t 检验中一个与显示精度相容，另一个待核对。看 `integrity.md` 和 `integrity.json`。手动指定的 JATS 提取只处理单篇 article，12 MB 以内，输出最多约 38 万字符。参考表按 XML 中顺序编号，忽略未读到结构化 DOI 的条目，正文不含图表、脚注和独立公式，核对时仍需回到原版。JATS 依赖 defusedxml。

[具体复核步骤](integrity.md) · [文字比对](text.md) · [引文与可选联网查询](citations.md)

## 随包例子

从技能目录运行 `python scripts/evidence.py examples/check.csv --a A2:A8 --b B2:B8 --offset 0.40 --out trial.json`。读 `trial.md`，用第 6 行验证反例，再检查第 8 行缺值。详细参数见[逐格说明](pairing.md)。

批量示例用 `python scripts/start.py --input examples/batch --out trial-batch`。打开 `trial-batch/report.html` 检查 `series.csv`，其中 B 等于 A，C 比 A 大 0.20，D 为 A 的两倍。E 循环重排，F 有一行不符合常数差，G 改变了整数部分。这里统计的关系有共同来源，不能把提示条数当成独立事件。

## 三个入口

**当前 Codex**　调用 `$paper-data-audit`，例如“检索 2024 年10 篇 Nature Communications 开放论文，按公开表格和图像批量筛查，逐项排除共同坐标、重复展示和已处理事项，给我能重算的证据。”在同一对话由当前模型解释，不用单独填写 GPT API Key。

**Windows 独立命令行版**　展开文件夹后双击 `start.cmd`，选检索、本地文件、DOI 清单或已下载批次，再选本机、Codex 或接口。输出在同目录的 audit-时间 子目录。不要直接在压缩包内运行。新电脑须有 Python 3.11+。首次安装写入用户本地应用目录 PaperDataAudit/venv。在新机器给 Codex 安装时把含 SKILL.md 的整个 paper-data-audit 文件夹放入用户技能目录。不要重复安装同名副本。[Codex Skills](https://developers.openai.com/codex/skills/)

**命令行**　从技能目录执行。可将脚本替换成完整路径，从其他目录启动。每次使用新输出目录，避免覆盖人工标注。下列命令按需选择。

```powershell
python scripts/start.py --setup
python scripts/start.py --limit 5 --out batch01
python scripts/start.py --query 'PUB_YEAR:2024 AND OPEN_ACCESS:y AND HAS_SUPPL:y AND JOURNAL:"Nat Commun"' --limit 10 --out batch02
python scripts/start.py --dois dois.txt --out batch03
python scripts/start.py --input D:\papers --out batch04
python scripts/start.py --reuse batch01 --provider codex --top 3 --with-images --out review01
```

- 默认检索 Europe PMC 中带附件的 Nature Communications 开放论文。用 --query 更换期刊、年份或主题。可加 --affiliation 加入署名词组，程序再按同一署名片段包含该词组复筛，忽略大小写。别名和译名可能漏检。署名仅限定检索范围。使用 [Europe PMC](https://europepmc.org/RestfulWebService) 和 [PMC OA 官方归档](https://pmc.ncbi.nlm.nih.gov/tools/pmcaws/)。检索样本依赖库的顺序，不代表随机抽样。
- --limit 1–100，默认 5，最多检索 30 页。--dois 接受 UTF-8 每行一条纯 DOI，最多 50 个，仅查该数据库。本机 --input 会把根目录直接包含的表图作为一篇，每个一级子文件夹各一篇，不递归。不要混放多篇论文。图片与表格尽量以图号命名。本地材料没有自动推定的 DOI 和期刊状态。
- --reuse 读取指定批次的 collection.json 与 sources 并校验 SHA-256，不刷新文献和通知状态。首次检索元数据写入 collection.json。重算输出目录本身不再复制原件。需更新状态时重新联网检索。默认模型关闭，但搜索与下载使用网络。纯离线用 --input 或 --reuse，不加 --provider。
- --provider codex 运行本机已登录的 `codex exec`，使用默认模型或 --model 的指定模型。启动单独的短时只读调用，禁用网页搜索、记忆读取、子代理，结构化校验返回编号。依赖支持这些参数的较新 CLI。它不读取当前对话，不承诺与当前聊天是同一模型、配额或配置。[Codex 非交互运行](https://developers.openai.com/codex/noninteractive/)

## 接其他模型

选择 `chat` 对接 [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)，选择 `responses` 对接 [Responses](https://developers.openai.com/api/docs/quickstart)。根地址包含服务商要求的版本前缀，程序自行追加 /chat/completions 或 /responses。支持 Bearer 鉴权与非流式 JSON。原生 Messages、特殊签名或其他协议需单独适配。可用 PowerShell 7 临时输入密钥，或直接走双击入口的隐藏输入。不要将真实密钥贴入聊天或示例文件。

```powershell
$env:PAPER_AUDIT_BASE_URL = 'https://api.openai.com/v1'
$env:PAPER_AUDIT_MODEL = '替换为实际可用的模型ID'
$env:PAPER_AUDIT_KEY = Read-Host -MaskInput '仅本进程使用的 Key'
try {
    python scripts/start.py --reuse batch01 --out review02 --provider responses --top 3
} finally {
    Remove-Item Env:PAPER_AUDIT_KEY
}
```

其他兼容服务原样替换根地址、模型与对应密钥，选择 --provider chat。局域网外仅接受 HTTPS。回环地址可用无密钥 HTTP，例如已启动且兼容的本地服务。

```powershell
python scripts/start.py --input D:\papers --out local01 --provider chat --base-url http://127.0.0.1:11434/v1 --model 本地模型ID
```

调用前确认 PAPER_AUDIT_KEY 属于所选服务，尤其在更换根地址前清除旧值。单次最多 15 条，默认 5 条优先项合并为一次请求，无优先项不调用。默认发送证据编号、关系、表名、坐标、每列前 8 个值、摘要指标及每条引用最多 480 字的图注等。带 --with-images 会额外发送前两组图片候选的局部与整图预览，须使用支持图片的模型。不会把整个工作簿交给模型。模型只写正常解释、缺失信息和复核问题，不修改客观数据或顺序。外部 API 涉及对方计费和数据处理，请只使用可交给该服务的材料。模型接口失败保留本地结果，并返回状态 2。没有可评估数据或图对返回 3。其他错误查看终端。

## 复核结果

编号只在批次内唯一。图片配对多、匹配点密集也可能是同一对象多视图。工具不会自动比较勘误前后版本。打开 report.html 可切换优先、背景、数值、图片，按 DOI 或编号查找。点逐篇覆盖查看未解析项。在 queue.csv 补人工判断。audit.json 保存所有被保留命中的数值、位置、原件哈希、图像局部对应点、变换矩阵及复核意见。图像框按原文件左上角为零，顺序 x、y、宽、高。矩阵从 A 裁片局部像素映射到 B 裁片，非整图坐标。模型得到的预览可能缩小。对外使用请自行核对各论文及图片授权，原件默认留在本地。

- 下载只取 PMC 已列出的开放出版版本 .1，未覆盖其他版本或订阅附件。每篇最多选 32 个直接附件，每个不超过 35 MB，ZIP 仅一层、800 个成员以内、内嵌表格合计不超过 70 MB。跳过不支持的文件并记录。此处指独立表图命令，不读 PDF、Word、旧式 XLS、图内数字和嵌入工作簿的图片。正文命令可读文字层 PDF，桌面还能提取部分 PDF 表图。遇到无 PMCID 或无文件，可从出版方取得已获授权的源文件后走本地入口。
- XLSX、XLSM、UTF-8 CSV/TSV。批量仅比对同篇内由连续数值构成、长度一致的行或列。至少 6 个连续数字及 5 个不同值。整段先按顺序归一化索引，再用十进制交叉相乘复核。Excel 批量以解析库读出的数值为准，针对原文件存储值的复算使用[逐格入口](pairing.md)。批量公式仅记录至少 5 行的同构引用及首尾表达式，不执行公式。统一有效小数位、长度 12–3000 的序列中，单尾数占比达到 80% 时给弱提示。
- 追加比较 6–1200 个非单调连续数的序列，候选为最近 5 条同方向同长度的非单调序列，每篇上限 150 万配对位置。检查相同取值与重数的异序、局部恒差和恒比、对位同尾、保留五位小数的商值集中。局部恒差要求至少 8 对相等且占 90% 以上，局部恒比至少 9 对非零分母且 90% 以上符合。对位同尾要求至少 10 对、1–8 位共同小数网格、末位组合有一定变化且至少 5 对整数部分不同。显示商集中检查 6–240 个非零分母，至少 6 个商、占 80% 以上且显示商绝对值在 0.01 至 100 之间。公式、坐标轴、比例和同尾均可能有正常解释。
- 上述探索仅定位候选，每对优先返回一种关系。断点、跨单元格偏移、未进入相邻候选组、精度或范围不同都可能漏检。用 [逐格核算](pairing.md) 检验指定矩形、三列组合、缺失、保留精度、常数和平移。百分数反推用 scripts/count_range.py。
- 标明坐标的表头、单调重复序列、标签不全的长重复列、等差和尾数先放背景。数值预算每篇 120 万个、每页 180 万格、单序列 15 万个，每类最多展示前 80 项。完全相同的多组数据只将后续序列与首个代表对照。统计量为扫描记录数，不是独立样本数。
- 图像支持 JPG、PNG、TIFF、WebP。按连通区域寻找矩形面板，再用 SIFT 特征与 RANSAC 拟合旋转、缩放和平移，另做整图间比对。[OpenCV 匹配说明](https://docs.opencv.org/4.5.5/d5/d6f/tutorial_feature_flann_matcher.html)。不保证识别翻转、胶带拼接、低纹理、非矩形或颜色改动。最多 48 子图/图、6000 对或 50 条命中/篇。低纹理未匹配不能判定无误。所有阈值为本工具的工程取舍，未进行盲测校准，不能换算造假概率。
- 自测运行 `python scripts/start.py --self-test`，包含本机回环模拟，不使用真实密钥。
