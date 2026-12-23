## ARK 更新助手 v0.8.2 · Windows x64

**[下载 Windows x64 免安装包](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.8.2/ARK-Update-Assistant-v0.8.2-win-x64.zip)** · [SHA-256 校验值](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.8.2/SHA256SUMS.txt) · [中文使用说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.8.2/README.md) · [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.8.2/README.en.md)

- **低内存下保持下载并发**　独立下载根据可用内存和数据块大小调整并发，减少可用内存约 1 GiB 时退到单路下载的情况。默认客户端模式仍由 Steam 管理网络连接。
- **自动补齐坏块**　发现损坏的数据块时，助手会尝试单独重新获取。缓存写入后回读失败，会用已校验的数据重写一次。持续失败时停止，保留已通过校验的缓存。
- **缩短无响应等待**　Steam 客户端首块完全没有返回时，三轮等待从合计约 135 秒缩短到约 40 秒。命令执行、暂停和磁盘操作另计。
- **减少写入停顿**　连续搬移的块合并读取，可用内存低于 2 GiB 时提前刷盘。每组循环搬移所需的恢复副本全部准备好后，才开始改写这一组文件数据。

**升级方法**　等旧版任务完成，把 ZIP 解压到新文件夹，运行 `ARK-Update-Assistant.exe`。更新前请备份存档。本版使用临时自签名证书，请核对下载包的 SHA-256，无需安装证书。

**测试范围**　已测试模拟下载、Windows 原地写入、坏块重试和中断恢复。未实测完整线上游戏补丁，实际速度取决于 Steam 节点、网络和磁盘负载。

## English

- **Keep downloads moving with less available memory.** Independent downloads use available RAM and chunk sizes to adjust concurrency. This reduces unnecessary single-stream downloads around 1 GiB of free RAM. Steam still manages connections in the default client mode.
- **Repair damaged chunks.** The assistant can request an affected chunk again. If a cache write fails verification, the assistant tries one rewrite from verified memory. Persistent failures stop the update and preserve verified downloads.
- **Shorter waits for a missing first chunk.** When Steam returns no file, the three waits total about 40 seconds, down from about 135 seconds. Command execution, pauses and disk operations take additional time.
- **Fewer write stalls.** The writer reads adjacent moves together and flushes earlier below 2 GiB of available RAM. Each group of cyclic moves waits for all its recovery copies before overwriting data.

Finish active tasks before extracting the ZIP to a new folder. Run `ARK-Update-Assistant.exe` and back up saves before patching. This community build uses a temporary self-signed certificate. Check the ZIP against SHA256SUMS.txt. No certificate installation is required.

Testing covered simulated downloads, in-place writes on Windows, damaged chunks and interrupted updates. A full live patch remains untested. Actual speed depends on Steam servers, the network and disk load.

[查看与 v0.8.1 R2 的差异 / Compare with v0.8.1 R2](https://github.com/Sylvanysc/ARK-Update-Assistant/compare/v0.8.1-r2...v0.8.2)
