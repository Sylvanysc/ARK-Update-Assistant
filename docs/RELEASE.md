## ARK 更新助手 v0.7.3 · Windows x64

**无需在 Steam 预下载。** 下载 [Windows x64 免安装包](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.7.3/ARK-Update-Assistant-v0.7.3-win-x64.zip)，解压到新文件夹。退出游戏和 Steam，运行 `ARK-Update-Assistant.exe`，点 **登录并检查更新**。核对计划并备份存档后，点 **确认更新**。

- **在线计算补丁**　从 Steam 获取已安装本体和 DLC 的新旧官方清单，不依赖本地 `.delta`。保留 Steam 预下载备用方案。遇到 ARK-3207 时，请检查账号权限或切换备用方案。
- **网络与下载**　目录异常时查询其他 Steam 区域。临时故障时最多尝试 16 个候选节点，并根据网络和内存调整 1 至 16 路下载并发。登录与清单保持 HTTPS。直连模式的免令牌 HTTP 加密数据块备用通道默认关闭。
- **内存和磁盘**　取消 512 MiB 固定暂存上限，超出动态预算的数据块使用游戏盘临时缓存。磁盘余量随补丁规模在 256 MiB 至 2 GiB 之间调整。
- **大型补丁**　按区间记录数据块依赖，取消单个内容库的写入次数和依赖数量上限。支持含中文和括号的安装文件夹名。仍检查文件归属、路径安全和写入前后哈希。

**请先备份存档。** 原地更新没有完整回滚副本。写入期间请勿关闭程序或启动 Steam。若旧版正在更新，请先完成原任务。程序使用临时自签名，Windows 可能提示未知发布者。请勿导入测试证书或关闭系统防护。[中文使用说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.7.3/README.md) · 咨询与反馈 QQ 群 1137902602

## English

**No Steam pre-download required.** Extract the Windows x64 ZIP to a fresh folder. Exit Steam and ARK, launch the EXE, then select **Sign in and check for updates**. Review the plan, back up your saves and confirm.

- The assistant compares official Steam manifests for the installed base game and DLC. Steam pre-download remains available as a fallback.
- Regional directory fallback, up to 16 candidate servers and 1–16 parallel downloads adapt to connection and memory conditions. Sign-in and manifests use HTTPS. Optional HTTP fallback for encrypted, tokenless chunks is off by default.
- Dynamic block buffering replaces the fixed 512 MiB cap. Overflow uses temporary disk storage. The disk margin ranges from 256 MiB to 2 GiB.
- Range-based scheduling removes the operation and dependency count limits. Unicode installation folder names are supported.

Back up saves before patching. In-place writes have no full rollback. Keep Steam and ARK closed until completion. The executable is temporarily self-signed. Do not import certificates or disable protection. [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.7.3/README.en.md)

### 验证范围 / Verification

120 项自动化测试、300 组随机调度、500 组跨文件样例、双语界面和独立 EXE 启动测试通过。实际写入测试使用临时文件，尚未用真实 Steam 账号完成在线补丁全流程。

120 automated tests passed, including 500 multi-file cases, alongside 300 randomized schedules, bilingual UI and portable startup checks. Disk writes used temporary fixtures. A live Steam patch has not been tested end to end.

`provenance.json` 是未签名的本地构建记录。此包由提交前的工作区生成，`sourceCommit` 指构建时的基础提交。The unsigned build record identifies the base commit before local changes were committed.

**ZIP SHA-256** · `c5a2f973fc445c9fed060b38e5bd671805dd931d3ff287e37668e5058e8d0b9a`
