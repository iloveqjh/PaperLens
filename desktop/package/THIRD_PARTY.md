# PaperLens 桌面版使用的第三方组件

下表按随附发行包的元数据和许可文件整理。路径以应用的 `runtime` 目录为起点。分发便携版时，请连同许可原文及版权声明一起保留。

| 组件 | 用途 | 随附声明与许可原文 |
|---|---|---|
| [CPython 3.14.10](https://www.python.org/ftp/python/3.14.10/) Windows x64 嵌入包 | 执行本地分析脚本 | `LICENSE.txt`，含 PSF 许可与随附组件声明 |
| [NumPy 2.5.5](https://pypi.org/project/numpy/2.5.5/) | 数组与数值计算 | `packages/numpy-2.5.5.dist-info/licenses/`，主文件 `LICENSE.txt` 包括 BSD 与 OpenBLAS 等声明 |
| [OpenCV Python Headless 5.1.0.95](https://pypi.org/project/opencv-python-headless/5.1.0.95/) | 图像特征匹配 | `packages/cv2/LICENSE.txt` 和 `packages/cv2/LICENSE-3RD-PARTY.txt`，含 MIT、Apache 2.0 与第三方声明 |
| [Pillow 13.0.0](https://pypi.org/project/pillow/13.0.0/) | 图像读取与预览 | `packages/pillow-13.0.0.dist-info/licenses/LICENSE`，MIT-CMU |
| [openpyxl 3.1.5](https://pypi.org/project/openpyxl/3.1.5/) | Excel 文件读取 | `packages/openpyxl-3.1.5.dist-info/LICENCE.rst`，MIT |
| [et_xmlfile 2.0.0](https://pypi.org/project/et-xmlfile/2.0.0/) | XML 文件处理 | `packages/et_xmlfile-2.0.0.dist-info/` 中的 `LICENCE.rst`、`LICENCE.python` 与 `AUTHORS.txt` |
| [defusedxml 0.7.1](https://pypi.org/project/defusedxml/0.7.1/) | XML 解析 | `packages/defusedxml-0.7.1.dist-info/LICENSE`，PSF 许可 |
| [pypdfium2 5.16.0](https://pypi.org/project/pypdfium2/5.16.0/) 与 PDFium 161.0.8216.0 | PDF 解析和图像读取 | `packages/pypdfium2-5.16.0.dist-info/licenses/` 中的 `LICENSES` 和 `BUILD_LICENSES`。前者含 BSD-3-Clause、Apache-2.0 及文档许可，后者包含 PDFium 及依赖的声明 |

运行时保留嵌入包和原始 wheel 中的组件文件，按桌面版目录布局设置模块搜索路径，省去未使用的开发文件和部分独立工具。Windows、.NET 框架、本机 Codex CLI 和外部模型服务由使用者的系统或供应商提供。以上组件的许可不涵盖用户导入的论文、图表及第三方服务内容。
