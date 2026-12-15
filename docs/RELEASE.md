## ARK 更新助手 v0.7.4 · Windows x64

**无需在 Steam 预下载。** 下载 [Windows x64 免安装包](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.7.4/ARK-Update-Assistant-v0.7.4-win-x64.zip)，解压到新文件夹。退出游戏和 Steam，运行 `ARK-Update-Assistant.exe`，点 **登录并检查更新**。核对计划并备份存档后，点 **确认更新**。

- **下载并发**　自动模式按吞吐量和重试情况调节，避免首批请求慢导致连续降速。可在「网络设置」手动选择 4、8、12、16 路上限。内存不足时会降低并发。
- **低速切换 CDN**　默认开启。持续低于 1 MiB/s 且样本足够时，使用下一块所需数据比较备用 HTTPS 节点。实测速率高出 25% 以上才切换。可在「活动记录」查看结果。
- **进度估算**　下载速度采用最近 10 秒的数据，排除本地缓存。预计剩余时间仅覆盖下载阶段。
- **ARK-1109**　细分安装异常提示。遇到 StateFlags 1558，保持下载暂停，完全退出 Steam 和游戏，再用在线模式重新检测。请勿手动修改安装记录。

**请先备份存档。** 原地更新没有完整回滚副本。写入期间请勿关闭程序或启动 Steam。若旧版正在更新，请先完成原任务。程序使用临时自签名，Windows 可能提示未知发布者。请勿导入测试证书或关闭系统防护。[中文使用说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.7.4/README.md) · 咨询与反馈 QQ 群 1137902602

## English

**No Steam pre-download required.** Extract the Windows x64 ZIP to a fresh folder. Exit Steam and ARK, launch the EXE, then select **Sign in and check for updates**. Review the plan, back up your saves and confirm.

- Auto adjusts parallelism using throughput and retries. Network settings also offers manual limits of 4, 8, 12 or 16. Low memory can reduce either limit.
- Automatic CDN switching is on by default. When downloads stay below 1 MiB/s with enough samples, the next required chunk tests an alternate HTTPS server. A switch requires an improvement of over 25%. See Activity for results.
- Download speed uses a rolling 10-second window and excludes cache hits. The ETA covers downloads only.
- ARK-1109 now shows specific installation diagnostics. For StateFlags 1558, leave the download paused, exit Steam and ARK completely and rescan in online mode. Do not edit the installation record.

Back up saves before patching. In-place writes have no full rollback. Keep Steam and ARK closed until completion. The executable is temporarily self-signed. Do not import certificates or disable protection. [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.7.4/README.en.md)

### 验证范围 / Verification

135 项自动化测试、300 组随机调度、500 组跨文件样例、双语界面和独立 EXE 启动测试通过。实际写入测试使用临时文件，尚未用真实 Steam 账号完成在线补丁全流程。

135 automated tests passed, including 500 multi-file cases, alongside 300 randomized schedules, bilingual UI and portable startup checks. Disk writes used temporary fixtures. A live Steam patch has not been tested end to end.

`provenance.json` 是未签名的本地构建记录。此包由提交前的工作区生成，`sourceCommit` 指构建时的基础提交。The unsigned build record identifies the base commit before local changes were committed.

**ZIP SHA-256** · `d8ad032bf60e337abbb061b18834717419c1138d8dc7b2c7bdfe7c7d1b5868bc`
