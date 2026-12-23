# Office Viewer

Paseo 的 DOCX 和 PDF 只读文件面板。先打开 [中文报告](samples/report.docx) 或 [双栏论文](samples/paper.pdf)，在“打开方式”里选 **Office Viewer — paseo-office-viewer**。首次连接时，客户端可能要求允许此插件在应用内运行。

点击正文后用 Ctrl / ⌘ + F 查找，Enter 和 Shift + Enter 跳转，Esc 退出。可直接选中文字复制。页码框支持输入数字后回车，点击百分比恢复 100%，双向箭头恢复适合宽度。文件被替换后自动重读，若新版本无法打开，旧画面上方会显示原因。

预览内容仅在所选主机和客户端之间传递。插件使用 Paseo 的读取和文件监听接口，没有后端入口、写入功能或在线转换服务。原型限制单文件 64 MiB，不支持 OCR、解密、宏、编辑或旧版 DOC。自动分页受客户端字体影响，复杂 Word 文档请与原件核对。

[开发与验证说明](README.md) · [样本与对照](docs/samples.md)
