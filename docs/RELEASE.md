## ARK 更新助手 v0.9.6 · Windows x64

**[下载免安装包 / Download ZIP](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.9.6/ARK-Update-Assistant-v0.9.6-win-x64.zip)** · [SHA-256](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.9.6/SHA256SUMS.txt) · [中文说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.6/README.md) · [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.6/README.en.md)

- **更快进入写入阶段**　独立的 Windows 写入进程取代原来的 PowerShell 写入脚本。启动无响应时，助手会自动重试一次。短暂文件占用会自动等待，可取消。
- **接着写入**　Steam 客户端模式下，写入进程意外退出后，助手会重新核对安装、恢复记录、缓存和空间。目标一致且无需额外下载时，最多自动恢复一次。独立下载模式请重新检测。
- **更容易排查**　区分文件占用、只读或权限不足、进程启动失败和文件变化。可在解压目录运行 `.\ARK-Update-Assistant.exe --check-writer`，用临时文件测试写入，不修改游戏。

先备份存档，等待进行中的任务结束，退出旧版并完整解压到新目录。保留已有缓存。临时自签名可能显示未知发布者，请核对 SHA-256，无需安装证书或关闭防护。已做本地模拟，未实测完整线上补丁。

## English

- **Faster startup.** A dedicated Windows writer replaces the PowerShell write script. The assistant retries an unresponsive launch once and waits briefly for busy files. You can cancel the wait.
- **Automatic recovery.** If the writer exits unexpectedly in Steam client mode, the assistant rechecks the install, recovery record, cache and disk space. It can resume once when the target still matches and no extra download is needed. Rescan manually in independent mode.
- **Clearer diagnostics.** The assistant distinguishes locks, read-only files, access errors, startup failures and changed files. Run `.\ARK-Update-Assistant.exe --check-writer` in the extracted folder to test temporary files without changing the game.

**Upgrading.** Back up your saves, close the idle assistant, extract the entire ZIP into a new folder and run `ARK-Update-Assistant.exe`. If Steam stopped mid-update, pause ARK in Steam, wait for disk activity to stop and keep both caches. Follow the assistant’s prompts to rescan.

[Local simulation results (Chinese)](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.6/docs/TEST-v0.9.6.md). A complete live patch has yet to be tested end to end. Windows may show an unknown publisher for this temporarily self-signed build. Verify the SHA-256 checksum. No certificate installation is required.
