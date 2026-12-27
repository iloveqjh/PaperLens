# 英文论文离线翻译

用于快速浏览英文题名和摘要。结果仅供参考，请同时保留英文原文。抽测中出现了专业术语误译，例如将“三元润滑剂”错译为“毒性润滑剂”。科学结论、否定关系、单位和数值都需要对照原文核实。

## 运行

此目录只含源码与许可，需先按下方步骤运行 install.py 安装模型与依赖。Windows 使用 x64 CPython 3.14 完成了测试。从本目录启动进程即可。引擎只读标准输入，只往标准输出返回 UTF-8 JSON 行，不开启端口，不写入翻译历史，不需要 API Key。

~~~powershell
python -I -S -u translate.py
~~~

客户端每次写入一行请求，以换行符结束。保持进程常驻可以复用已载入的 CPU 模型。关闭标准输入即可退出。

~~~json
{"id":"ready","ping":true}
{"id":"paper1","texts":["A new framework for evaluating scientific evidence","The results do not support a causal relationship."]}
~~~

成功时返回相同的 id、ok 为 true 和对应顺序的 texts。探活请求返回模型名称、设备和输入上限。出错时 ok 为 false，error 给出简短说明。可选 warnings 中的 index 从 0 开始，指向需要对照原文的段落。数字检查只识别部分差异，不能判断译文正确性。

每批可传 1 至 32 段，合计最多 16,000 个字符和 256 个分句。单行最多 256 KiB，超限请拆成多批。建议单篇论文同时发送题名和摘要，批量加载时先翻译可见的题名。

## 首次安装或切换平台

Windows x64 和常见的 glibc Linux x86-64 可用带 pip 的 64 位 CPython 3.10 至 3.14。切换操作系统或 Python 小版本时，请在新目录仅复制脚本、requirements.txt、说明及许可文件，可以一并复制原始 .argosmodel。runtime 目录包含平台相关二进制依赖，需在目标环境生成。

~~~sh
python3 -I install.py
python3 -I -S -u translate.py
~~~

Windows 将 python3 换成 python。安装脚本只在缺少模型时下载 Argos 官方包，核对 SHA-256 后用 pip 把缺少的整套依赖安装在本目录 runtime。已有完整模型及依赖时会直接离线自检。安装后可独立运行 python -I test_engine.py。

引擎只负责本机推理。将进程放到远程服务器会让服务器接收待译文字。如需文字始终留在读者设备上，应在读者电脑上启动进程，或使用浏览器本机翻译。

## 模型与许可

使用 [Argos 官方索引](https://github.com/argosopentech/argospm-index/blob/main/index.json) 的[英译简体中文 1.9 原包](https://argos-net.com/v1/translate-en_zh-1_9.argosmodel)，保持模型参数、分词器和包内署名不变。SHA-256 为 433e7c4f034d87fbe2353161e05f18646d7999452f801a4e1f0378522b9850ab。引擎从压缩包读取 CTranslate2 权重和 SentencePiece 分词器，另行实现论文分句、批处理和提示。

按包内 [OPUS-MT 原始署名](OPUS-MT-README.md)，原 OPUS 模型采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。作者为 Jörg Tiedemann 和 Santhosh Thottingal，论文为 [OPUS-MT — Building open translation services for the World](https://aclanthology.org/2020.eamt-1.61/)，EAMT 2020。在分发原包时保留原作者、来源与许可说明。

CTranslate2 4.9.5 使用 [MIT 许可](LICENSE-CTranslate2.txt)，SentencePiece 0.2.3 使用 [Apache 2.0 许可](LICENSE-SentencePiece.txt)。NumPy、PyYAML 的许可位于 runtime 下对应的 .dist-info/licenses 目录。建议跨平台分发安装脚本，按目标 Python 版本从 PyPI 获取原版依赖。

## 验收范围

在中文 Windows 路径、CPython 3.14.10 x64 下已完成真实 CPU 推理、JSON 行交互、中文与 DOI 透传、异常输入后恢复和数字检查。另以公开论文题名和摘要做了试译。已核对 Linux x86-64 可用的 PyPI 二进制包，本机未运行 Linux 实测。
