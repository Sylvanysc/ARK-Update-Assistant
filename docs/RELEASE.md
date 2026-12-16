## ARK 更新助手 v0.7.4 R2 · Windows x64

**2026-12-16 下载性能更新**　如果左上角只显示 v0.7.4，请在当前任务结束后重新下载并解压到新文件夹。新版显示 **v0.7.4 R2**。

**无需在 Steam 预下载。** 下载 [Windows x64 免安装包](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.7.4/ARK-Update-Assistant-v0.7.4-win-x64.zip)，解压到新文件夹。退出游戏和 Steam，运行 `ARK-Update-Assistant.exe`，点 **登录并检查更新**。核对计划并备份存档后，点 **确认更新**。

- **并发下载**　在「网络设置」选择自动、预设路数或自定义正整数。已取消固定 16 路上限。自动模式根据吞吐量和重试情况增减并发。可用内存不足或磁盘写入积压时会减少在途请求。
- **多节点与连接复用**　默认按节点速度和在途请求分配数据块，复用 HTTPS 连接与代理隧道。下载与缓存写入可同时进行，写入游戏前仍会检查全部所需缓存。
- **代理分流**　默认沿用现有线路。如果代理登录正常但下载慢，可在网络设置勾选「仅游戏数据块直连」。登录和清单继续使用原线路。直连会让下载节点看到直连 IP，线路不通时请取消勾选。
- **ARK-1109**　细分安装异常提示。遇到 StateFlags 1558，保持下载暂停，完全退出 Steam 和游戏，再用在线模式重新检测。请勿手动修改安装记录。

**请先备份存档。** 原地更新没有完整回滚副本。写入期间请勿关闭程序或启动 Steam。若旧版正在更新，请先完成原任务。程序使用临时自签名，Windows 可能提示未知发布者。请勿导入测试证书或关闭系统防护。[中文使用说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/36922b6cc21ae14029e33bdf9d887b882971833d/README.md) · 咨询与反馈 QQ 群 1137902602

## English

**Download performance update · 16 December 2026**　If your header only shows v0.7.4, finish any active update, then download the ZIP again. The updated package shows **v0.7.4 R2**.

**No Steam pre-download required.** Extract the Windows x64 ZIP to a fresh folder. Exit Steam and ARK, launch the EXE, then select **Sign in and check for updates**. Review the plan, back up your saves and confirm.

- **Concurrency** · Choose Auto, a preset or a positive custom value in Network settings. The fixed limit of 16 is gone. Auto adapts to throughput and retries. Low memory and queued disk writes can reduce active downloads.
- **Multiple servers and persistent connections** · The assistant distributes chunks by server speed and load, reuses HTTPS connections and proxy tunnels, and overlaps downloads with cache writes. It checks all required chunks before modifying game files.
- **Split routing** · Downloads follow your selected route by default. If sign-in works through a proxy but downloads are slow, try **Direct connection for game chunks only** in Network settings. Sign-in and manifests keep their existing route. Steam download servers can see your direct IP. Clear the checkbox if that route fails.
- ARK-1109 now shows specific installation diagnostics. For StateFlags 1558, leave the download paused, exit Steam and ARK completely and rescan in online mode. Do not edit the installation record.

Back up saves before patching. In-place writes have no full rollback. Keep Steam and ARK closed until completion. The executable is temporarily self-signed. Do not import certificates or disable protection. [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/36922b6cc21ae14029e33bdf9d887b882971833d/README.en.md)

### 验证范围 / Verification

140 项自动化测试、300 组随机调度、500 组跨文件样例、双语界面和独立 EXE 启动测试通过。实际写入测试使用临时文件，尚未用真实 Steam 账号完成在线补丁全流程。

140 automated tests passed, including 500 multi-file cases, alongside 300 randomized schedules, bilingual UI and portable startup checks. Disk writes used temporary fixtures. A live Steam patch has not been tested end to end.

[R2 源码 / R2 source](https://github.com/Sylvanysc/ARK-Update-Assistant/tree/36922b6cc21ae14029e33bdf9d887b882971833d) · [R2 源码 ZIP / R2 source ZIP](https://github.com/Sylvanysc/ARK-Update-Assistant/archive/36922b6cc21ae14029e33bdf9d887b882971833d.zip)

下方 GitHub 自动生成的 Source code 附件对应首版 v0.7.4 标签。R2 对应上方提交，构建文件及哈希见未签名的 `provenance.json`。

GitHub’s automatic source archives below refer to the original v0.7.4 tag. Use the R2 commit above for this build. The unsigned `provenance.json` lists build inputs and hashes.

**R2 ZIP SHA-256** · `a3757cd50246f2e40e57e0279da618a41b4b2d61fb3086bac6b37e0b4bd27999`
