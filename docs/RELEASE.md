## ARK 更新助手 v0.9.2 · Windows x64

**[下载免安装包 / Download ZIP](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.9.2/ARK-Update-Assistant-v0.9.2-win-x64.zip)** · [SHA-256](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.9.2/SHA256SUMS.txt) · [中文说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.2/README.md) · [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.2/README.en.md)

> [!IMPORTANT]
> **v0.9.0、v0.9.1 用户请先升级到 v0.9.2，再开始新的更新。** 旧版在补建缺失文件、新增文件或文件改名后内容又有变化时，可能漏用本地已有的数据块，导致重复下载或高估空间需求。若已开始写入或提交，请等任务结束，切勿强制退出。

- **减少重复下载**　新增、补建和改名后又修改的文件可以复用同一内容库其他文件里的数据块。受损文件也会按新旧清单的分块位置检查错位数据。
- **接管暂停的 Steam 更新**　目标匹配后，先检查 Steam 暂存再估算空间。能直接读取的正确数据块无需另存下载缓存。确认页会显示复用量，重建文件本身仍需空间。
- **减少重复读写**　重试时复用未变化的暂存校验记录。写入中断后，已经完整组装的新增文件经核验后可跳过。新增文件改为批量写入，独立下载会根据上一内容库的传输情况和可用内存调整初始并发。

**升级方法**　退出空闲的旧版，备份存档，把 ZIP 完整解压到新文件夹，运行 `ARK-Update-Assistant.exe`。如果 Steam 更新中断，暂停 ARK 更新，等磁盘操作停止，保留 Steam 暂存和助手缓存。按提示退出 Steam 后重新检测。不要手动修改安装记录。

**验证范围**　278 项自动化测试和 300 组随机调度测试通过。中断恢复使用模拟游戏库测试，尚未实测完整线上补丁。临时自签名可能触发 Windows 未知发布者提示。请核对 SHA-256，无需安装证书。

## ARK Update Assistant v0.9.2

**Please upgrade from v0.9.0 or v0.9.1 to v0.9.2 before starting another update.** Older versions can miss reusable chunks when rebuilding missing files, adding files or handling files that were both renamed and edited. This can increase downloads or overestimate disk space. If patching or committing is in progress, let it finish. Do not force quit.

- **Smaller downloads.** New, missing and renamed-and-edited files can reuse matching chunks from other files in the same depot. Damaged archives are checked for misplaced chunks at known manifest boundaries.
- **Recovery after a paused Steam update.** When the target matches, the assistant checks Steam staging before estimating free space. It reads verified blocks directly, avoiding a second cache copy. Review shows reusable bytes. Rebuilding files still requires disk space.
- **Fewer repeated reads and writes.** Retries reuse checks for unchanged staging files. Completed additions can be verified and skipped after an interrupted write. New files use batched writes. Independent mode adjusts starting concurrency using the previous depot’s transfer performance and available memory.

**Upgrading.** Exit the idle assistant, back up your saves, extract the entire ZIP to a new folder and run `ARK-Update-Assistant.exe`. If Steam stopped mid-update, pause ARK in Steam, wait for disk activity to stop and keep both caches. Exit Steam when prompted and rescan. Leave the installation record intact.

**Verification.** All 278 automated tests and 300 randomized scheduling cases passed. Recovery was tested with simulated installations. A full live game patch has yet to be tested end to end. Windows may show an unknown publisher for this temporary self-signed build. Verify the SHA-256 checksum. No certificate installation is required.

[测试记录 / Test notes](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.2/docs/TEST-v0.9.2.md) · [版本对比 / Compare with v0.9.1](https://github.com/Sylvanysc/ARK-Update-Assistant/compare/v0.9.1...v0.9.2)
