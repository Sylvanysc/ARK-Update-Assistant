## ARK 更新助手 v0.8.0 · Windows x64

**[下载 Windows x64 免安装包](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.8.0/ARK-Update-Assistant-v0.8.0-win-x64.zip)** · [中文使用说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.8.0/README.md) · [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.8.0/README.en.md)

- **默认由 Steam 客户端下载。** 保持 Steam 登录，退出 ARK，暂停 Steam 里的 ARK 更新。助手用本机公开版本缓存和新旧清单规划更新，无需在助手里再次扫码。若 Steam 已暂存游戏文件，请让它完成此次更新。
- **独立下载仍可用。** 缓存过期、缺少清单或客户端取不到数据块时，选择「备用 · 独立下载」，退出 Steam 并在助手中登录。助手的代理和并发设置只控制独立下载。
- **本体与已安装 DLC。** 处理所选安装记录中的全部内容库。下载权限由 Steam 决定。缺少必需内容时停止更新。
- **中断恢复。** 重新检测时会核验缓存和已写入的数据，并尝试恢复搬移时保留的副本。写入中断后请保持 Steam 和游戏关闭，不要删除缓存。若恢复计划与清单不匹配，请用 Steam 验证游戏。
- **界面修复。** 改进安全声明滚动到底后的按钮解锁，游戏目录和备份目录选择窗口会主动前置。

请先完成旧版任务，再将 ZIP 解压到新文件夹。**请先备份存档，并保存其他游戏的进度。** 确认更新并校验下载后，助手会请求 Steam 正常退出，再复核安装记录并原地写入。没有完整回滚副本，写入期间请勿强制退出或启动 Steam。

本机已通过自动化测试、模拟补丁及真实客户端小批量下载验证，尚未在完整线上补丁上验证全流程。使用临时自签名，Windows 可能显示未知发布者。请核对 SHA256SUMS.txt，勿安装测试证书或关闭系统防护。咨询与反馈 QQ 群 1137902602。

## English

- **Steam client downloads by default.** Stay signed in to Steam, exit ARK and pause any ARK download. The assistant uses cached public build information and manifests without a second sign-in. Let Steam finish if it has already staged files.
- **Independent downloads remain available.** If manifests are missing or stale, or the client cannot supply valid chunks, select **Fallback · Independent download**, exit Steam and sign in to the assistant. Proxy and concurrency controls apply to independent downloads.
- **Installed DLC and recovery.** The plan covers all installed depots in the selected installation. Steam controls access. Missing required content stops the update. After interrupted writes, keep Steam and ARK closed and rescan. The assistant checks cached blocks, saved move buffers and existing data. Use Steam verification if manifests no longer match.
- **Interface fixes.** Improved notice button unlocking and foreground handling for both folder pickers.

Finish pending work before extracting to a new folder. **Back up saves and save progress in other games.** After download verification, the assistant asks Steam to exit before patching in place. There is no full rollback copy.

Automated tests, simulated patches and a small live Steam client download passed. A full live update remains untested. This community build uses a temporary self-signed certificate. Check SHA256SUMS.txt. Do not install the certificate or disable Windows protections.
