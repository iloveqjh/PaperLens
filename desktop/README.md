# PaperLens Windows 桌面版

桌面版用 Windows 原生界面导入本地表格、图片和论文。点击「试跑示例」即可看到两条合成线索，并查看对应单元格、图像位置和复核建议。试跑不需要注册账号、配置 API 或连接社区网站。

## 从源码启动

在 Windows 10 / 11 x64 上准备 .NET Framework 4.8、PowerShell 7 和 Python 3.11 或更新版本。请保留仓库中的 [共用 Skill](../skills/paper-data-audit/SKILL.md) 和 [LICENSE](../LICENSE)。以下命令在仓库根目录执行。

```powershell
Set-Location desktop
python -B package/build_runtime.py
pwsh -NoProfile -File .\build.ps1
.\runtime\python.exe -B -X utf8 engine\bridge_test.py
.\PaperLens.exe
```

首次准备运行时需要联网下载锁定的 CPython 嵌入包和第三方依赖。脚本验证下载文件与完整目录的哈希，不会向全局 Python 安装包。已有 `runtime` 目录时请用 `python -B package/build_runtime.py --verify-only` 检查。离线缓存和版本锁见[运行时构建说明](package/README.md)。

源码布局下，桌面程序和引擎直接读取上一级的 `skills/paper-data-audit`。请勿单独复制 EXE 去另一台电脑。若只想使用脚本或 Codex Skill，可跳过桌面构建，按[独立安装说明](../skills/paper-data-audit/references/run.md)操作。

## 用合成材料核对安装

1. 启动后点「试跑示例」。12 对数值里有 11 对满足 B = A − 2。第 9 行中 A9 为 2.54，按这个关系推算 B9 为 0.54，实际为 0.55。点开线索应看到差值 +0.01。
2. 查看另一条图像线索。两张纹理图由同一份合成素材生成，像素相同。实际论文还要核对图注、对照组和来源。
3. 把 [demo.pdf](docs/demo.pdf) 拖入窗口试读 PDF。另开一次复核，拖入 [模拟稿 A](../skills/paper-data-audit/examples/模拟稿-A.md) 和 [模拟稿 B](../skills/paper-data-audit/examples/模拟稿-B.md)，在「全部线索」中找段落重合、参考文献重复和一处需重算的 t 检验。

测试脚本 `engine/bridge_test.py` 使用环回地址上的临时模型响应，不发送材料到外部服务。它检查引擎输入、合成样本、文件处理与两种 API 格式，无法验证真实供应商权限或外部检索可用性。

## 分发便携版

构建成功后，在 `desktop` 目录执行以下命令。

```powershell
python -B package/portable.py --out .\PaperLens-Windows-x64.zip
```

打包器只选择清单内的引擎、共用 Skill、程序、示例、使用说明与许可，加上校验通过的运行时。完整解压后，程序从包内 `skills/paper-data-audit` 读取规则。操作和数据保存位置见[便携版快速上手](docs/快速上手.txt)。

## 使用边界

- 本机规则可以离线使用。按关键词、DOI 或期刊查找公开论文时，会向 Europe PMC 和 PMC 请求题录或开放材料。PDF 依赖文字层和可提取对象，不提供 OCR。请在报告中核对读取范围。
- 连接模型是可选操作。可用本机已登录的 Codex CLI，或配置个人 API。模型测试和真实调用可能收费。引擎只把选中的表图候选摘要及按需勾选的图片发给所选服务，正文比对、引文和 t 检验在本机执行。使用前请确认材料允许发送。
- 项目代码与文档采用 [PolyForm Noncommercial 1.0.0](../LICENSE)。源码树不含第三方运行时。自行打包分发时请保留[第三方组件说明](package/THIRD_PARTY.md)、对应许可原文和版权声明。公开方法索引只收录方法概括和出处链接，不包含原始媒体。
