## ARK 更新助手 v0.9.1 · Windows x64

**[下载免安装包 / Download ZIP](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.9.1/ARK-Update-Assistant-v0.9.1-win-x64.zip)** · [SHA-256](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.9.1/SHA256SUMS.txt) · [中文说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.1/README.md) · [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.1/README.en.md)

- **自动补取缺块**　Steam 偶尔漏传数据块时，助手会继续下载其他内容，再补取缺块。暂停时间不计入下载超时。
- **中断后少做重复校验**　同一补丁再次预检时，助手会复用未变化的原文件和缓存的校验记录。文件被替换、清单变化、记录不可用或已开始写入时，仍会检查必要内容。
- **加快大文件读取**　读取下一段数据时同步校验上一段。修复受损文件时，如果新旧数据块边界一致，同一段只计算一次块摘要。
- **写入前检查缓存**　下载完所有 DLC 后，助手会再检查本体和 DLC 缓存。Steam 客户端模式可自动补取少量损坏的缓存块，反复损坏时会在写入前停止。

**遇到 ARK-3304 时**，保持 Steam 登录，暂停 Steam 下载页中的 ARK 更新。保留缓存，在助手中点击「重新检测并续传」，核对备份选择后继续。若持续失败，可按提示切换独立下载。

**升级前**请等旧版当前任务结束，退出助手并备份存档。把 ZIP 完整解压到新文件夹，运行 `ARK-Update-Assistant.exe`。本版使用临时自签名，Windows 可能显示未知发布者。请核对 ZIP 的 SHA-256，无需安装证书。

## What’s new in v0.9.1

- **Automatic retries** If Steam misses an occasional chunk, the assistant keeps downloading other content and retries the missing chunk later. Paused time no longer counts toward download timeouts.
- **Fewer repeat checks** When you resume the same patch, the assistant reuses verification records for unchanged game files and cached chunks. It rechecks affected data if files or manifests change, records are unavailable, or patching has already started.
- **Faster reads** The assistant reads the next buffer while hashing the previous one. When repairing a file with matching old and new chunk boundaries, it computes each chunk hash once.
- **A final cache check** After all DLC downloads finish, the assistant checks the base game and DLC caches together. Steam client mode can fetch a small number of damaged chunks again. Repeated corruption stops the task before patching.

**If you see ARK-3304**, stay signed in to Steam, pause ARK in Steam Downloads and keep the cache. Select **Rescan and resume** in the assistant and confirm your backup choice. If the problem persists, follow the prompts to switch to independent mode.

**Before upgrading**, finish any active task, exit the assistant and back up your saves. Extract the entire ZIP into a new folder and run `ARK-Update-Assistant.exe`. This build uses a temporary self-signed certificate. Windows may show an unknown publisher. Verify the ZIP against SHA256SUMS.txt. No certificate installation is required.

[测试记录 / Test notes](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.9.1/docs/TEST-v0.9.1.md) · [版本对比 / Compare with v0.9.0](https://github.com/Sylvanysc/ARK-Update-Assistant/compare/v0.9.0...v0.9.1)

267 项自动化测试和 300 组随机调度测试通过。下载中断和恢复采用本地模拟，尚未实测完整线上游戏补丁。

All 267 automated tests and 300 randomized scheduling cases passed. Download interruptions and recovery were simulated locally. A full live game patch has yet to be tested.
