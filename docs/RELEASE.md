## ARK 更新助手 v0.9.5 · Windows x64

**[下载免安装包 / Download ZIP](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.9.5/ARK-Update-Assistant-v0.9.5-win-x64.zip)** · [SHA-256](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.9.5/SHA256SUMS.txt) · [中文说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.5/README.md) · [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.5/README.en.md)

**建议在下一次更新前升级到 v0.9.5，尤其是 Steam 更新中断过的用户。** v0.9.0 和 v0.9.1 可能重复下载并高估空间需求，请停用这两个版本。正在写入或提交时，请等任务结束，切勿强制退出。

之前部分版本在中断更新后重复下载、高估所需空间，给大家带来了额外等待和流量消耗。对此我们很抱歉。感谢大家提供现场截图和复现步骤。

- **更快确认更新**　安装记录正常、文件长度符合预期时，可先确认备份选择。首次使用仍会在下载前核对补丁涉及的文件。上次更新已校验的文件，如果清单、文件身份和时间戳都匹配，可复用校验结果。发现额外下载或空间需求会再次提示。
- **减少 Steam 命令等待**　首块快速返回且内存充足时，助手合并后续请求，减少启动命令次数。遇到丢块或响应过慢会缩小批次，保留已验证的缓存。实际速度取决于 Steam、网络和磁盘。
- **写入中断后尽量少重下**　缓存丢失或损坏时，先检查已经写入的目标块。文件被截短时尝试复用剩余内容。缺失、锁定和部分暂存的安装仍先自检。若两份数据都坏了，需要联网补齐。

**升级方法**　先备份存档，退出空闲的旧版，将 ZIP 完整解压到新文件夹，运行 `ARK-Update-Assistant.exe`。如果 Steam 更新中断，请暂停 Steam 里的 ARK 更新，等待磁盘操作停止，保留 Steam 暂存和助手缓存，按助手提示重新检测。

[模拟测试记录](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.5/docs/TEST-v0.9.5.md)　未用完整的线上 ARK 补丁做端到端测试。临时自签名可能触发 Windows 未知发布者提示，请核对 SHA-256，无需安装证书。

## ARK Update Assistant v0.9.5

Please replace v0.9.0 and v0.9.1 before starting another update. We’re sorry for the extra downloads and inflated space estimates some users encountered after an interruption. Thank you for the reports that helped us reproduce these issues.

- **Review sooner.** Routine installs with matching file sizes can reach the backup choice before reading large archives. The first run still checks affected files before downloading. Later patches can reuse verified results when the manifest, file identity and timestamps match. Extra downloads or disk space require renewed consent.
- **Fewer Steam commands.** When the first chunk arrives quickly and memory permits, the assistant groups more requests per command. Slow or missing deliveries reduce the batch size. Verified caches are retained. Throughput depends on Steam, your connection and your drive.
- **Recover completed writes.** If the cache is missing or damaged, the assistant checks chunks already written to the target and salvages usable data from truncated files. Missing, locked or partially staged installations still go through preflight checks. If both copies are damaged, reconnect to fetch missing chunks.

**Upgrading.** Back up your saves, close the idle assistant, extract the entire ZIP into a new folder and run `ARK-Update-Assistant.exe`. If Steam stopped mid-update, pause ARK in Steam, wait for disk activity to stop and keep both caches. Follow the assistant’s prompts to rescan.

[Local simulation results (Chinese)](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.5/docs/TEST-v0.9.5.md). A complete live patch has yet to be tested end to end. Windows may show an unknown publisher for this temporarily self-signed build. Verify the SHA-256 checksum. No certificate installation is required.
