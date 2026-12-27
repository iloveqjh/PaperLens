# 复建 Windows x64 运行时

已拿到便携版的用户可以直接解压使用。以下步骤供从源码构建或核对发行内容的人使用。它们只会准备 `runtime` 目录。编译桌面程序和打包的步骤见[桌面版说明](../README.md)。

## 从源码准备

在 Windows x64 上使用 Python 3.11 或更高版本。在仓库的 `desktop` 目录执行以下命令。

```powershell
python -B package/build_runtime.py
```

脚本只依赖 Python 标准库，不会向系统环境安装包。初次联网从 python.org 和 PyPI 的文件站下载约 85 MB，核对每个压缩包的 SHA-256 后，在临时目录解压并测试。校验成功才把约 172 MB 的运行时放到仓库的 `desktop` 目录下。目标已存在时会停止，可用 `--dest` 指定一个尚不存在的新目录。

需要断网复建时，先在联网电脑上用 `--cache` 留下八个原始文件。将缓存目录完整转给离线电脑，和同一版本的源码配合使用。下面两条命令分别在联网和离线电脑上执行。

```powershell
python -B package/build_runtime.py --cache "$env:LOCALAPPDATA\PaperLens-Cache"
python -B package/build_runtime.py --offline --cache "$env:LOCALAPPDATA\PaperLens-Cache"
```

## 检查本地副本

```powershell
python -B package/build_runtime.py --verify-only
```

核对另一个目录时加 `--dest`。脚本会核验目录内所有文件内容，并实际导入依赖、创建 OpenCV SIFT 对象和空白 PDFium 文档。多余的本地缓存文件也会使校验失败。个人设置、Key、报告和论文附件都不应位于运行时目录。

[版本锁](runtime.lock.json) 记录原始包文件名、公开下载链接及 SHA-256。目录摘要按相对文件名以正斜杠排序，每个文件贡献一行 UTF-8 文本，依次为小写 SHA-256、两个空格、相对路径和 LF，最后对所有行求 SHA-256。空目录和时间戳不计入。当前版本包含 723 个文件，摘要为 `231c510dcbc3bae31571956a7fb83e64fe86aa1cc0117c680aec5d35c99b9234`。

运行时使用官方 CPython 嵌入包。`python314._pth` 仅列出标准库、解释器目录、`packages`、相邻的 `engine` 与 `skills/paper-data-audit/scripts`。程序运行不依赖全局 Python 包。为控制体积，未打入测试目录、类型存根、静态链接库、独立视频解码插件、PDF 命令行工具和安装清单 `RECORD`。上游发行包所含许可原文保留在运行时内，位置见[第三方说明](THIRD_PARTY.md)。
