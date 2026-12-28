# 第三方组件、内容和数据

[项目许可](LICENSE)仅覆盖可由项目授权的原创部分。依赖、外部内容和商标保留各自权利。运行脚本下载的依赖和权重请按上游许可使用，分发自己的运行包时请保留相应声明。

## 软件

| 名称 | 用途 | 许可和出处 |
| --- | --- | --- |
| Nodemailer 11.4.1 | 注册与订阅验证码、站长邮件通知 | [npm 包](https://www.npmjs.com/package/nodemailer/v/11.4.1) 标注 MIT-0。安装后见 `node_modules/nodemailer/LICENSE` |
| @hyzyla/pdfium 2.1.13 | PDF 文字提取、图页渲染和嵌入位图筛查 | [封装库](https://github.com/hyzyla/pdfium) 使用 MIT。[PDFium](https://pdfium.googlesource.com/pdfium/+/refs/heads/main/LICENSE) 与其第三方组件另有声明。WebAssembly 由 npm 安装时获取 |
| pypinyin | 校名的拼音检索数据 | [上游项目](https://github.com/mozillazg/python-pinyin)，仓库保留 [MIT 原文](data/LICENSE-pypinyin.txt) |
| Python、OpenCV、NumPy、Pillow、openpyxl 等 | Windows 运行时和独立 Skill | [桌面组件与许可](desktop/package/THIRD_PARTY.md) · [Skill 依赖范围](skills/paper-data-audit/requirements.txt) |
| CTranslate2、SentencePiece、OPUS-MT | 可选的英译中引擎 | [CTranslate2 许可](tools/translation/LICENSE-CTranslate2.txt) · [SentencePiece 许可](tools/translation/LICENSE-SentencePiece.txt) · [模型署名与原版 CC BY 4.0 说明](tools/translation/OPUS-MT-README.md)。未捆绑模型权重 |

## 检索和示例

Web 2.6.3 社区快照含 48 条 OpenAlex 题录、48 条配套中文题名、88 种期刊的 221 条中文题录、3,386 条学校记录和 147 个文字校标。985、211、双一流分类分别为 39、115、147 条，可重叠。中文题名为项目配套译文，请以来源页原题为准。部分出版方下载链接会失效，请通过 DOI 或来源页重新定位。

- [OpenAlex](https://openalex.org/) 提供公开索引、机构匹配和示例记录。[广场样本](data/plaza.json)含采集时间、来源标识与原始 DOI，保留题录和公开位置，移除了原始摘要索引。中文题名用于辅助阅读。实时结果和示例可能不同。
- 联网流程还会按任务访问 [Europe PMC](https://europepmc.org/) 与 [Crossref](https://www.crossref.org/)。可读摘要、全文或缩略图受各自的访问和使用条件约束。仓库不提供出版商 PDF 集合。
- [中文题录](public/cnki-feed.js) 是期刊门户的公开书目信息选编，逐条附出版页面，项目未接入知网付费全文库。名称只用于指明来源。需核对原文时请使用合法访问渠道。
- 学校目录结合公开名称、机构编号和分类，用于筛选和消歧。参见 [985 名单](https://www.moe.gov.cn/srcsite/A22/s7065/200612/t20061206_128833.html)、[211 名单](https://www.moe.gov.cn/srcsite/A22/s7065/200512/t20051223_82762.html)和[第二轮双一流建设通知](https://www.moe.gov.cn/srcsite/A22/s7065/202202/t20220211_598710.html)。标签可同时存在，部分办学地独立列出。社区目录仅供检索参考，未覆盖完整名单。
- 校名标识和题名封面由文字排版。社区包不附校徽或论文封面文件。使用自备标识时应有相应权限，界面中的机构名称不表示认证或合作。
- [复核方法卡](data/video-cases.md)注明原发布页与时间。卡片由本项目独立整理，不含原片、音轨、整套字幕和逐字稿。作者没有为本项目背书。
- 旧版高清图册的检索界面展示公开题录和程序排版的题名封面。演示表、纹理、PDF 与两篇模拟稿为教学材料。公开论文和作者没有被用于演示异常。
- 共享与个人 API 均需自行取得服务权限。接口兼容性、数据保留和费用依所选服务而定。仓库不附模型权重、访问凭据或生产配置。

如发现来源链接、归属或许可标注有误，请按[贡献说明](CONTRIBUTING.md)提供文件路径、出处和建议修正。
