## Windows x64 · ARK 更新助手 v0.6.0

下载 **ARK-Update-Assistant-v0.6.0-win-x64.zip**（35.07 MiB），与 `SHA256SUMS.txt` 核对后解压。退出旧版，运行 `ARK-Update-Assistant.exe`（96.53 MiB）。无需安装 Node.js。

- **备份存档** 支持单独使用，无需登录。退出游戏后选择安装目录外的本机文件夹，每次创建新副本并逐文件校验。副本可能包含私人配置，请妥善保存。
- **确认更新** 在 Steam 授权成功后出现。建议先备份，也可以明确选择跳过。无论使用扫码、账号密码还是已保存的授权，都要点击确认才开始更新。
- **实时终端** 在新标签页显示阶段、文件名、进度和速度。关闭终端页不影响更新，请保留主程序窗口。
- **DLC 识别** 区分已安装、未安装、需要更新及其他内容，使用 Steam 元数据补充新地图名称。助手不会安装或卸载 DLC。

**使用限制** 这是未签名的第三方工具，仅处理 Steam 公开分支中已排队、清单完整且只修改已有文件的补丁。原地写入中断可能需要在 Steam 中修复或重新下载。存档副本无法回滚完整游戏。

[中文使用说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.6.0/README.md)

## Windows x64 · ARK Update Assistant v0.6.0

Download **ARK-Update-Assistant-v0.6.0-win-x64.zip** (35.07 MiB). Verify the download against `SHA256SUMS.txt`, extract it, close the previous version and run `ARK-Update-Assistant.exe` (96.53 MiB). No Node.js installation is required.

- **Save backups** work without Steam sign-in. Close ARK and choose a local folder outside the installation. Each backup gets a new folder and per-file verification. Keep the copies private because they may include personal settings.
- **Update confirmation** is required after every sign-in, including saved sessions. Back up your saves or explicitly skip, then select **Confirm update**.
- **Live terminal** shows the file, stage, progress and speed in a separate tab. Closing that tab leaves the update running. Keep the main app open.
- **DLC detection** separates installed, missing, pending and other content. Steam metadata helps identify new maps. Installation and removal stay in Steam.

**Limitations** This unsigned community tool supports queued public-branch updates with complete Steam manifests and changes to existing files only. Interrupting an in-place write may require a repair or fresh download. Save backups cannot roll back game files.

[English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.6.0/README.en.md)

### 测试范围 / Test coverage

已通过 37 项自动化测试、300 组随机调度、1,024 种地图安装组合、双语浏览器交互、本机扫描和免安装程序重启测试。本版本未使用真实 Steam 账号进行在线补丁更新。

Passed 37 automated tests, 300 randomized scheduling cases, 1,024 map installation combinations, bilingual browser checks, a local scan and a portable restart test. No live Steam sign-in or online game patch was performed for this version.
