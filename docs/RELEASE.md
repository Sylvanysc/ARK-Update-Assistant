## ARK 更新助手 v0.7.1 · Windows x64

下载 **ARK-Update-Assistant-v0.7.1-win-x64.zip**，核对 `SHA256SUMS.txt` 后解压，运行 `ARK-Update-Assistant.exe`。无需安装 Node.js。[中文使用说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.7.1/README.md)

**先备份存档。** 原地更新没有完整回滚副本。旧版本若在写入中途退出，请先用 Steam 验证游戏文件。

- 「选择游戏目录」优先列出已检测的安装。展开「更新准备」可查看检查结果及错误代码。
- 「缓存管理」可预览并清理已完成补丁的有效缓存，保留恢复数据。恢复任务会扣除已分配的增长空间。
- 在控制台输入 `R` 重新打开页面，`S` 查看状态，`Q` 在空闲时退出。咨询与反馈 QQ 群 **1137902602**。
- **成功上报默认开启**，可在首页或确认更新前关闭。更新校验并提交后，助手向 Cloudflare 发送一个随机编号用于去重，不含账号、版本、路径或日志。服务商可能看到 IP。关闭上报后仍读取 GitHub 汇总。首页合计含固定历史基数 127（182 次下载按 70% 折算），后续仅新增成功上报。

本版使用**临时自签名**，Windows 可能提示未知发布者。请勿导入证书或降低安全设置。`provenance.json` 是本地生成的未签名构建记录，不提供发布者身份认证。

## ARK Update Assistant v0.7.1 · Windows x64

Download **ARK-Update-Assistant-v0.7.1-win-x64.zip**, check it against `SHA256SUMS.txt`, extract it and run `ARK-Update-Assistant.exe`. No Node.js installation is required. [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.7.1/README.en.md)

**Back up your saves first.** In-place updates have no full rollback copy. If an older version stopped while writing, verify the game files through Steam before switching versions.

- **Choose game folder** lists detected installations first. Expand **Update readiness** for checks and error codes.
- **Manage cache** previews verified chunks from completed patches before deletion and preserves recovery data. Recovery accounts for file growth already allocated.
- Type `R` in the console to reopen the dashboard, `S` for status or `Q` to quit when idle. [Share feedback](https://github.com/Sylvanysc/ARK-Update-Assistant/issues/new).
- **Success reporting is on by default.** Opt out on the dashboard or before confirming. After verification and commit, the assistant sends a random ID to Cloudflare for deduplication. The request body excludes accounts, versions, paths and logs. Providers may see your IP address. The assistant still reads the GitHub total after opt-out. The dashboard adds a fixed historical baseline of 127 (182 downloads at an assumed 70%, rounded) to subsequent reports.

The EXE is **temporarily self-signed**. Windows may show an unknown publisher. Do not install certificates or disable security protections. The unsigned `provenance.json` describes the local build and does not authenticate the publisher.

### 测试范围 / Test coverage

69 项自动化测试、300 组随机调度、1,024 种地图安装组合、双语界面及独立程序测试通过。未使用真实账号在线更新游戏。

Passed 69 automated tests, 300 randomized scheduling cases, 1,024 map installation combinations, bilingual UI checks and portable smoke tests. No live Steam account or online game patch was used in these tests.
