## ARK 更新助手 v0.9.3 · Windows x64

**[下载免安装包 / Download ZIP](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.9.3/ARK-Update-Assistant-v0.9.3-win-x64.zip)** · [SHA-256](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.9.3/SHA256SUMS.txt) · [中文说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.3/README.md) · [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.3/README.en.md)

**建议在下一次更新前升级到 v0.9.3，尤其是 Steam 更新中断过的用户。** v0.9.0 和 v0.9.1 可能重复下载并高估空间需求，请停用这两个版本。正在写入或提交时，请等任务结束，切勿强制退出。

- **减少重复下载和临时占用**　接管中断的 Steam 更新时，先检查缺块所在位置。即使暂存文件开头损坏、数据位置偏移，也会尝试从中段和尾部找回可用数据，减少重新下载和缓存。
- **修复缺失与损坏并存时的漏检**　Steam 报告文件缺失或损坏时，助手会扩大检查范围，避免补完一个文件却漏掉其他同长度的坏文件。这类安装首次检查可能更久。正常更新仍按补丁范围检查。
- **写入前检查备用副本**　需要搬移的数据块损坏时，会尝试同一内容库里的其他副本，减少写入阶段因找不到可用数据而中断的情况。
- **优化下载和写入**　根据 Steam 返回数据的速度调整请求批次，独立下载在连接稳定时更快增加并发。连续写入时，助手可同时预读并校验下一批数据。实际速度取决于网络和磁盘。

**升级方法**　先备份存档，退出空闲的旧版，将 ZIP 完整解压到新文件夹，运行 `ARK-Update-Assistant.exe`。如果 Steam 更新中断，请暂停 Steam 里的 ARK 更新，等待磁盘操作停止，保留 Steam 暂存和助手缓存，按助手提示重新检测。

**本地验证**　291 项回归测试、300 组随机调度和 307 组差量对照通过。在 64 MiB 暂存文件偏移且前两块损坏的模拟中，补取量从 64 MiB 降到 2 MiB。尚未用完整的线上游戏补丁做端到端测试。临时自签名可能触发 Windows 未知发布者提示，请核对 SHA-256，无需安装证书。

## ARK Update Assistant v0.9.3

**Upgrade to v0.9.3 before your next patch, especially if a Steam update was interrupted.** Stop using v0.9.0 and v0.9.1 because they can download duplicate data and overestimate disk space. If the assistant is already writing files or committing an update, let it finish before closing it.

- **Smaller downloads and less temporary storage.** When resuming a Steam update, the assistant checks the expected locations of missing chunks first. If the beginning of a staged file is damaged, it also samples the middle and end to locate shifted data.
- **More complete repairs.** When Steam reports missing or corrupt files, the assistant also checks for damage in other files whose sizes still match. This can take longer on the first scan. Routine updates still check only the files and ranges involved in the patch.
- **Fallback copies before writing.** If a source chunk fails verification, the assistant looks for a valid copy in the same depot before starting the write. This reduces interruptions during patching.
- **Faster transfers and writes.** The assistant adjusts request batches to Steam’s response time. Independent downloads ramp up sooner on stable connections. During consecutive writes, the assistant reads and verifies the next batch in parallel. Speeds depend on the network and disk.

**Upgrading.** Back up your saves, close the idle assistant, extract the entire ZIP into a new folder and run `ARK-Update-Assistant.exe`. If Steam stopped mid-update, pause ARK in Steam, wait for disk activity to stop and keep both caches. Follow the assistant’s prompts to rescan.

**Local verification.** All 291 regression tests, 300 randomized scheduling cases and 307 delta comparisons passed. In a simulation with a shifted 64 MiB staging file and two damaged leading chunks, the assistant downloaded 2 MiB instead of 64 MiB. A complete live game patch has yet to be tested end to end. Windows may show an unknown publisher for this temporary self-signed build. Verify the SHA-256 checksum. No certificate installation is required.

[测试记录 / Test notes](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.3/docs/TEST-v0.9.3.md) · [版本对比 / Compare with v0.9.2](https://github.com/Sylvanysc/ARK-Update-Assistant/compare/v0.9.2...v0.9.3)
