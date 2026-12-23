# Linux 桌面端验证

2026-12-23 在 WSL2 Ubuntu 20.04.6 x86_64 中，使用 [Paseo 0.22.2 官方发行包](https://github.com/getpaseo/paseo/releases/tag/v0.22.2) 解包后的 Electron 桌面应用和同版本独立守护程序。桌面应用通过 `paseo://app/` 打开工作区，文件树及预览标签均由应用提供。Electron 44.12.2 内置 Chromium 152.0.7977.169。测试采用 Xvfb 和临时用户目录，关闭 GPU 加速。Windows 客户端未测试。

本轮 29 项检查全部通过。普通 Word 的三处页脚分别显示第 1、2、3 页，均为共 3 页。普通报告首次显示用时 1451 毫秒，双栏 PDF 为 943 毫秒，三张幻灯片为 555 毫秒。扫描件分 12 块传输。120 页 PDF 跳到末页后，页面内共保留 4 个画布。连续替换文件后用时 580 毫秒显示最终版本，删后重建仍保留第 2 页和 100% 缩放。整轮测试中，宿主页面 JavaScript 堆的采样峰值为 310 MiB。

## 如何复测

需要 Linux x86_64、Paseo CLI 0.22.2、Node 24、Xvfb、xauth、中文字体，以及 Debian 包所需的 GTK 等运行库。进入项目根目录后执行以下命令。若已有官方桌面版，可直接把 `PASEO_DESKTOP_BIN` 指向其可执行文件。

```bash
npm ci
tmp=$(mktemp -d)
curl -fLsS https://github.com/getpaseo/paseo/releases/download/v0.22.2/Paseo-0.22.2-amd64.deb -o "$tmp/paseo.deb"
echo "ba5e6e2dba43b0c151e37c8a5f12726a3bbdd71b50049d691fca2060f6901f8b  $tmp/paseo.deb" | sha256sum -c -
dpkg-deb -x "$tmp/paseo.deb" "$tmp/app"
PASEO_DESKTOP_BIN="$tmp/app/opt/Paseo/Paseo" xvfb-run -a -s "-screen 0 1600x1000x24" bash scripts/web.sh
```

[测试入口](../scripts/web.sh) 构建插件、运行类型检查、复制自制样本到临时目录并在本机回环地址启动独立守护程序。[桌面启动脚本](../scripts/desktop.sh) 打开官方客户端，用临时配置文件及本机调试端口连接 Playwright。[公共测试脚本](../scripts/web.mjs) 仅在插件名称及主机 ID 与本次测试匹配时接受插件授权。该流程会覆盖 `evidence/desktop-*` 中的旧测试结果。

## 留存证据

| 检查 | 证据 |
| --- | --- |
| 普通 Word 手动分页、页脚、图表、简单表格 | [第 1 页](../evidence/desktop-report-1.png) · [第 3 页](../evidence/desktop-report-3.png) · [窄分栏](../evidence/desktop-report-narrow.png) |
| 双栏 PDF 的文本层、放大与页面切换 | [第 1 页](../evidence/desktop-paper-1.png) · [第 3 页](../evidence/desktop-paper-3.png) · [窄分栏](../evidence/desktop-paper-narrow.png) |
| PPTX 中文标题、嵌入图像和原生表格 | [第 1 张](../evidence/desktop-briefing-1.png) · [第 2 张](../evidence/desktop-briefing-2.png) · [第 3 张](../evidence/desktop-briefing-3.png) |
| 本地批注、旧版对比与新版定位 | [审阅](../evidence/desktop-review.png) · [文字对比](../evidence/desktop-changes.png) |
| 跨页表、公式、脚注、分节 | [复杂报告首页](../evidence/desktop-complex-1.png) · [末页](../evidence/desktop-complex-last.png) |
| 6,109,397 字节扫描 PDF | [无文字提示](../evidence/desktop-scan.png) |
| 分块、页数、耗时、查找、复制、快速改写、异常 | [逐项结果](../evidence/desktop-results.json) |

普通样本的截图显示 100% 缩放，文件面板宽 1024 CSS 像素。验收使用鼠标框选标题，再按 Ctrl+C、Ctrl+F、Ctrl+V，将内容粘贴至阅读器查找框。尚未实测粘贴到聊天输入框或多栏跨列复制顺序。文件切换检查是在同一个预览标签中连续打开不同文件。复杂文档检查了关键文本和页数，未逐格核对所有数据或与 Microsoft Word 逐页比对。

`readyMs` 从自动化操作文件树开始，至阅读器显示并报告页数，包含宿主加载时间。`peakHostJsHeapMiB` 每 100 毫秒采样一次宿主页面的 JavaScript 堆，只能估算这次运行的堆使用情况，不能代表整个桌面程序的内存峰值。首屏数据与机器、缓存和测试负载有关。
