## ARK 更新助手 v0.9.0 · Windows x64

**[下载 Windows x64 免安装包](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.9.0/ARK-Update-Assistant-v0.9.0-win-x64.zip)** · [SHA-256](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.9.0/SHA256SUMS.txt) · [中文说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.0/README.md) · [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.0/README.en.md)

**升级前请先完成旧版任务、退出助手并备份存档。** 将 ZIP 解压到新文件夹，运行 `ARK-Update-Assistant.exe`。首次从 v0.8.2 或更早版本升级需手动下载。

- **独立窗口和迷你模式**　启动后直接打开完整面板。迷你模式置顶显示当前阶段、进度和速度，支持暂停和继续下载。WebView2 无法启动时自动改用浏览器。
- **接续中断的更新**　部分锁定或安装记录异常的情况可以先自检。目标版本匹配时，助手尝试复用 Steam 暂存数据和受损文件中的有效块，补齐缺失文件。
- **下载和写入**　根据 Steam 命令响应调整请求批次，合并相邻小块写入。预估空间请看「建议预留」，原地写入量表示处理的数据量。
- **存档和外观**　在「存档管理」中选择外部存档并核对恢复范围。主题可选孤岛、焦土或自定义图片和配色。
- **助手版本提醒**　点击累计下载次数右侧的「检查更新」可查看新版。助手也会定期检查，发现新版后提供下载链接，由你决定何时升级。

Steam 更新中断后，先暂停 ARK 下载并等待磁盘操作停止。保留暂存文件，按提示重新检测。仍在写入、清单无法核实或异常范围不明确时，可能需要 Steam 验证。

本版使用临时自签名，Windows 可能显示未知发布者。请核对 ZIP 的 SHA-256，无需安装证书。已测试桌面和浏览器界面、模拟下载、写入与中断恢复。未实测完整线上游戏补丁。

## What’s new in v0.9.0

- **Desktop and mini windows.** Open the full dashboard directly or keep a compact progress window on top with pause and resume controls. The default browser opens automatically if WebView2 cannot start.
- **Interrupted Steam updates.** Some locked or inconsistent installations can continue after a targeted check. When the target matches, the assistant can reuse verified Steam staging data and intact chunks from damaged files, then replace missing files.
- **Downloads and writes.** Steam request batches adapt to response times. Adjacent small writes are grouped. Use the recommended reserve to judge disk space. Write progress tracks the volume of data processed.
- **Saves and appearance.** Preview an external save restore in Manage saves. Choose The Island, Scorched Earth or a custom image and colors.
- **Version checks.** Select Check for updates next to the download count. Periodic checks also link to new releases. You decide when to upgrade.

Finish active tasks and back up saves before extracting the ZIP into a new folder. Run `ARK-Update-Assistant.exe`. After a Steam interruption, pause the game download and wait for disk activity to stop before rescanning. Keep staged files. Some cases still require Steam verification.

This community build uses a temporary self-signed certificate. Verify the ZIP against SHA256SUMS.txt. No certificate installation is required. Tests covered the desktop and browser interfaces, simulated downloads, writes and recovery. A full live game patch has yet to be tested.

[测试记录 / Test notes](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.0/docs/TEST-v0.9.0.md) · [与 v0.8.2 对比 / Compare with v0.8.2](https://github.com/Sylvanysc/ARK-Update-Assistant/compare/v0.8.2...v0.9.0)
