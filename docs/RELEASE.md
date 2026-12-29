## ARK 更新助手 v0.9.4 · Windows x64

**[下载免安装包 / Download ZIP](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.9.4/ARK-Update-Assistant-v0.9.4-win-x64.zip)** · [SHA-256](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.9.4/SHA256SUMS.txt) · [中文说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.4/README.md) · [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.4/README.en.md)

**建议在下一次更新前升级到 v0.9.4，尤其是 Steam 更新中断过的用户。** v0.9.0 和 v0.9.1 可能重复下载并高估空间需求，请停用这两个版本。正在写入或提交时，请等任务结束，切勿强制退出。

- **减少重复下载**　接管 Steam 中断更新时，助手会分段查找错位的数据，并尝试从同一内容库的其他相关暂存文件补齐缺块。通过校验的块无需再次下载或另存一份缓存。
- **修复中断后的漏检**　Steam 报告缺失或损坏时，助手在恢复写入前会复查上次核对过的未改版文件。对中断期间出现的缺失、截短或同长度损坏，尝试只补缺块。如果提示需要联网补齐，请保留缓存，按提示登录 Steam 并暂停 ARK 更新。
- **防止误报成功**　提交安装记录前再次检查已核验但未重写的文件。检测到变化就停止提交并保留恢复记录。正常更新仍按补丁范围检查。

**升级方法**　先备份存档，退出空闲的旧版，将 ZIP 完整解压到新文件夹，运行 `ARK-Update-Assistant.exe`。如果 Steam 更新中断，请暂停 Steam 里的 ARK 更新，等待磁盘操作停止，保留 Steam 暂存和助手缓存，按助手提示重新检测。

**本地验证**　304 项回归测试通过。在两组 32 MiB 模拟文件中，分段错位时下载量由 24 MiB 降至 0，五个采样位置损坏时由 32 MiB 降至 5 MiB。实际节省量取决于可用数据。尚未测试完整线上游戏补丁。临时自签名可能触发 Windows 未知发布者提示，请核对 SHA-256，无需安装证书。

## ARK Update Assistant v0.9.4

- **Reduce repeat downloads.** The assistant follows shifts that vary across a staged file and checks other relevant staged files in the same Steam depot for misplaced chunks. Verified matches save both a download and a separate cache copy.
- **Recheck files on resume.** When Steam flags missing or corrupt files, the assistant rechecks previously audited files whose manifest content stayed the same. It attempts to repair deletions, truncation and same-size corruption that occurred during the interruption. If more data is needed, sign in to Steam when prompted, pause ARK in Steam and keep the cache.
- **Avoid false completion.** Before committing the installation record, the assistant checks that audited files outside the write plan have stayed unchanged. If they have changed, it stops and preserves recovery information. Routine patches still use targeted checks.

**Upgrading.** Back up your saves, close the idle assistant, extract the entire ZIP into a new folder and run `ARK-Update-Assistant.exe`. If Steam stopped mid-update, pause ARK in Steam, wait for disk activity to stop and keep both caches. Follow the assistant’s prompts to rescan.

**Local verification.** All 304 regression tests passed. In two 32 MiB simulations, downloads fell from 24 MiB to zero with two shifts, and from 32 MiB to 5 MiB with five damaged sample positions. Savings depend on the data available. A complete live game patch has yet to be tested end to end. Windows may show an unknown publisher for this temporary self-signed build. Verify the SHA-256 checksum. No certificate installation is required.
