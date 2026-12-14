## Windows x64 · ARK 更新助手 v0.6.1

下载 **ARK-Update-Assistant-v0.6.1-win-x64.zip**（35.08 MiB），与 `SHA256SUMS.txt` 核对后解压。退出旧版，运行 `ARK-Update-Assistant.exe`（96.56 MiB）。无需安装 Node.js。

本版新增 **模组空间统计**。退出游戏后，在 DLC 列表下方点击 **开始检测**，无需登录 Steam。

- 查看游戏盘、系统盘余量，比较上次成功更新前后的可用空间。
- 核对模组目录和索引，检查未完成下载、补丁缓存与 Steam 暂存。
- 查看近期 CurseForge 日志的连接失败、超时和空间警告。点击 **遇到问题？** 查看可能原因和排查步骤。
- 在本机导出仅含版本、时间和汇总统计的 JSON 报告。助手不会上传报告或删除模组。

**使用限制** 这是未签名的第三方工具，仅处理 Steam 公开分支中已排队、清单完整且只修改已有文件的补丁。原地写入中断可能需要在 Steam 中修复或重新下载。存档副本无法回滚完整游戏。

[中文使用说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.6.1/README.md)

## Windows x64 · ARK Update Assistant v0.6.1

Download **ARK-Update-Assistant-v0.6.1-win-x64.zip** (35.08 MiB). Verify the download against `SHA256SUMS.txt`, extract it, close the previous version and run `ARK-Update-Assistant.exe` (96.56 MiB). No Node.js installation is required.

This release adds **Mod storage** below the DLC list. Close ARK and select **Check mods**. No Steam sign-in is required.

- Compare free space on both drives and see how game drive space changed during the last successful update.
- Compare mod folders with the index and check partial downloads, patch caches and Steam staging.
- Review recent CurseForge connection failures, timeouts and space warnings. Select **Having trouble?** for troubleshooting steps.
- Export a local JSON report with only the version, timestamps and aggregate statistics. The assistant never uploads the report or deletes mods.

**Limitations** This unsigned community tool supports queued public-branch updates with complete Steam manifests and changes to existing files only. Interrupting an in-place write may require a repair or fresh download. Save backups cannot roll back game files.

[English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.6.1/README.en.md)

### 测试范围 / Test coverage

已通过 41 项自动化测试、300 组随机调度、1,024 种地图安装组合、双语浏览器交互、本机扫描和免安装程序重启测试。本版本未使用真实 Steam 账号进行在线补丁更新。

Passed 41 automated tests, 300 randomized scheduling cases, 1,024 map installation combinations, bilingual browser checks, a local scan and a portable restart test. No live Steam sign-in or online game patch was performed for this version.
