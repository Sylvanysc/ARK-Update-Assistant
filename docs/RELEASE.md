## ARK 更新助手 v0.7.2 · Windows x64

**同版本重新打包**　首页显示 GitHub 累计下载次数，移除更新成功上报。若仍看到「累计成功更新」，请等任务完成，退出旧程序后重新下载并解压。版本号不变，请核对下方新的 SHA-256。旧程序不会自动替换。

下载 **ARK-Update-Assistant-v0.7.2-win-x64.zip**，核对 `SHA256SUMS.txt` 后解压，运行 `ARK-Update-Assistant.exe`。无需安装 Node.js。[中文使用说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/main/README.md)

**先备份存档。** 原地更新没有完整回滚副本。旧版本若在写入中途退出，请先用 Steam 验证游戏文件。

- 网络正常时照常更新。保留原有节点查询、缓存和下载并发。只有临时连接故障或找不到可用 HTTPS 节点时，才向 Steam 扩大查询一次。
- **网络检测** 按需检查登录和内容目录，不会自动切换代理。细分登录、清单和数据块请求错误。遇到 HTTP 403，请先核对账号的游戏及地图权限。
- **清单对照** 复用扫描数据，显示本体清单编号。在线信息不完整可补查一次。遇到明确冲突或校验失败会在写入前停止，请按错误码查看 README。
- 在控制台输入 `R` 重新打开页面，`S` 查看状态，`Q` 在空闲时退出。咨询与反馈 QQ 群 **1137902602**。

本版使用**临时自签名**，Windows 可能提示未知发布者。请勿导入证书或降低安全设置。`provenance.json` 是本地生成的未签名构建记录，不提供发布者身份认证。

## ARK Update Assistant v0.7.2 · Windows x64

**Refreshed v0.7.2 package.** The dashboard now shows total GitHub downloads. The app no longer reports successful updates. If you see **Successful updates**, finish any active task, exit the old app and download again. Check the new SHA-256 below. Existing copies do not change automatically.

Download **ARK-Update-Assistant-v0.7.2-win-x64.zip**, check it against `SHA256SUMS.txt`, extract it and run `ARK-Update-Assistant.exe`. No Node.js installation is required. [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/main/README.en.md)

**Back up your saves first.** In-place updates have no full rollback copy. If an older version stopped while writing, verify the game files through Steam before switching versions.

- Update as usual on a healthy connection. The assistant keeps the existing server lookup, cache and download concurrency. Only transient errors or an empty HTTPS selection trigger one expanded Steam lookup.
- **Network check** tests public sign-in and content directories on demand. It does not switch proxies. Errors distinguish sign-in, manifest and chunk failures. For HTTP 403, check game and map access in Steam.
- **Compare manifests** reuses local scan results. The assistant can recheck incomplete online metadata once. Conflicts or verification failures stop the update before patching. See the guide for error codes.
- Type `R` in the console to reopen the dashboard, `S` for status or `Q` to quit when idle. [Share feedback](https://github.com/Sylvanysc/ARK-Update-Assistant/issues/new).

The EXE is **temporarily self-signed**. Windows may show an unknown publisher. Do not install certificates or disable security protections. The unsigned `provenance.json` describes the local build and does not authenticate the publisher.

### 测试范围 / Test coverage

79 项自动化测试、300 组随机调度、1,024 种地图安装组合、双语界面及独立程序测试通过。未使用真实账号在线更新游戏。

Passed 79 automated tests, 300 randomized scheduling cases, 1,024 map installation combinations, bilingual UI checks and portable smoke tests. No live Steam account or online game patch was used in these tests.
