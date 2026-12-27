<div align="center">

# PaperLens · 论文复核助手

**找论文，核对原表，把每条疑问标到具体位置。**

[高清图解](docs/GALLERY.md) · [离线图册 PDF](docs/PaperLens-guide.pdf) · [六页示例 PPT](docs/PaperLens-demo.pptx) · [开发日志](docs/DEVELOPMENT.md) · [部署手册](docs/DEPLOY.md) · [非商业许可](LICENSE)

</div>

[![PaperLens 论文广场，支持按学校、类型、学科和时间浏览公开题录](docs/images/plaza.png)](docs/GALLERY.md)

PaperLens 帮学生、老师和审稿人核对论文。你可以从题名、学校或 DOI 开始，找到对应版本，再把表格、图片和原文放在一起检查。报告会留下位置、计算过程、例外和还缺的材料。

**先看一个能自己算的例子。** 合成表有 12 行，其中 11 行都满足 B = A − 2。第 9 行 A 是 2.54，按这个关系 B 应该是 0.54，原表却写着 0.55。**差了 0.01**。下一步要核对第 9 行是否用了同一条公式、相同精度和相同单位。仅凭这处差异，无法判断产生原因。

[![合成样本复算，定位第 9 行，显示预期值、实际值和差额](docs/images/recheck.png)](docs/images/recheck.png)

> 广场截图只演示检索。下文所有异常、图像和汇报示例都来自程序生成的合成材料，与截图里的论文、作者和学校无关。

## 选一个入口

| 你想做什么 | 从这里开始 | 需要准备 |
| --- | --- | --- |
| 先看看复核报告长什么样 | [六页可编辑 PPT](docs/PaperLens-demo.pptx) 或下方离线演示 | 下载现成 PPT 无需安装 |
| 按学校、期刊和日期找论文 | [Web 2.4](docs/DEPLOY.md) | Node.js 与 npm。浏览免登录，网站复核需注册 |
| 在 Windows 上核对本地文件 | [桌面版源码和构建说明](desktop/README.md) | Windows x64、.NET Framework、Python 和 PowerShell |
| 让 Codex 等支持 Skill 的工具按同一流程检查 | [paper-data-audit](skills/paper-data-audit/SKILL.md) · [安装和样例](skills/paper-data-audit/references/run.md) | 读方法无需依赖，运行脚本使用 Python 3.11+ |

### 三条命令跑出第一份报告

在仓库根目录打开终端。建议使用 Node.js 22 或 24，首次安装依赖需要访问 npm 或本地缓存。

```sh
npm ci --ignore-scripts
npm run demo
npm start
```

第二条命令在 `out/demo-*/` 生成 `review.json` 和 `PaperLens-demo.pptx`。它只读取内置合成数据，无需账号、邮箱或模型 Key。第三条命令启动 [本地论文广场](http://127.0.0.1:8787/)。默认可浏览，想在网站里上传材料和复核，请先按[部署手册](docs/DEPLOY.md)配置注册邮件。按 Ctrl+C 停止服务。

## 从找论文到做汇报

| 按学校浏览 | 按条件缩小范围 |
| --- | --- |
| [![高校目录与分类](docs/images/campuses.png)](docs/images/campuses.png) | [![检索条件](docs/images/filters.png)](docs/images/filters.png) |
| 选高校，按校名、简称或拼音定位。分类标签采用历史项目口径。 | 组合作者、院系、期刊和发表日期。同名作者还要核对署名单位或 ORCID。 |
| **中文题录** | **批量选择** |
| [![知网期刊门户公开题录](docs/images/cnki.png)](docs/images/cnki.png) | [![批量选择论文](docs/images/batch.png)](docs/images/batch.png) |
| 135 条期刊门户题录选编，支持导入个人题录。全文以出版方和合法访问权限为准。 | 勾选多篇，填写想核对的问题。AI 每批最多 10 篇，规则引擎可单独运行。 |

- **查数字**　检查固定差值、比例、重复数列、百分比和统计报告。保留比较范围和不满足规律的行。
- **看图像**　定位疑似重复区域，回到原图核对共用对照、裁剪和图注。扫描件、压缩图片和缺少原始数据都会影响判断。
- **比文字与版本**　对已提供的材料定位重合片段，分开处理引语、方法模板和参考文献。工具没有接入全网查重库。
- **做汇报**　从证据页查看原值和位置，导出可编辑 PPT。建议把能复算的事实和需要作者补充的信息分开讲。

[![合成案例 PPT 第四页，展示原值、算式和反例](docs/images/slides.png)](docs/PaperLens-demo.pptx)

## 方法从哪里来

整理方法时参考了[耿同学讲故事的公开讲解](https://space.bilibili.com/1732848825/upload/video)和可核对的访谈。项目筛过 201 条公开投稿目录，对其中 102 条做全段机器转写和画面文字比对，从 46 条中整理出 [58 张带时间码的方法卡](skills/paper-data-audit/references/video-cases.md)。转写有误识别的可能，可以点回原发布页核对。项目独立开发，原作者未参与或背书。

[16 项综合复核清单](skills/paper-data-audit/references/checklist.md)覆盖版本更正、研究设计、样本流向、统计、图表、文本、引用和伦理等问题。部分步骤需要人工阅读或索取原始材料。程序不会把缺少材料记成“通过”，也不输出个人造假概率。

## 读代码与参与开发

| 目录 | 适合从哪里读起 |
| --- | --- |
| [server.js](server.js) · [public/](public/) · [admin/](admin/) | Web 请求、论文广场、复核对话和独立管理界面 |
| [lib/](lib/) | [材料分析](lib/analyze.js)、[图像](lib/images.js)、[文本](lib/textaudit.js)、[模型输入](lib/model.js)、[报告](lib/pptx.js) |
| [desktop/](desktop/) · [skills/](skills/) | 原生桌面界面、Python 复核脚本与方法手册 |
| [test/](test/) · [tools/](tools/) | 合成测试、构建、离线示例和按需安装的翻译工具 |

Web 的可选模型接入固定为 DeepSeek-V4.1-Flash-1214。使用共享或个人 Key 都会把有限的复核信息交给配置的上游服务。敏感材料请先阅读[数据流与安全说明](SECURITY.md)，优先采用离线方案。

[详细开发日志](docs/DEVELOPMENT.md) · [本次版本与验证](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md) · [第三方来源](THIRD_PARTY.md)

## 使用许可

项目原创软件采用 [PolyForm Noncommercial 1.0.0](LICENSE)，**源码公开，限非商业使用**。允许在许可范围内学习、自用、修改和分发。再分发请附带许可文本或其网址及适用的声明。将代码用于收费代查、付费 SaaS 或商业产品前，请先核对许可范围并取得必要的单独授权。教育机构、公共研究组织等有专门的许可条款，详见[中文说明](docs/LICENSE.zh-CN.md)。

第三方依赖、论文、期刊、校名及标识的权利归各自权利人。请只提交有权处理的材料，不要在公开 Issue 中附上原始稿件、密钥或对具体个人的指控。
