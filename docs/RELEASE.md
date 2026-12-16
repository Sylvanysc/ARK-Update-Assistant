## ARK 更新助手 v0.7.5 · Windows x64

**建议下载中途突然降速、频繁切换 CDN 的玩家升级。** 等当前更新任务结束，解压 [v0.7.5 免安装包](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.7.5/ARK-Update-Assistant-v0.7.5-win-x64.zip) 到新文件夹，启动后确认左上角显示 v0.7.5。

- **修复下载中途降速**　此前每个数据块都可能重复请求同一内容库的解密密钥。现在同一次登录中，同一应用和内容库的并发请求共享一次查询。后续数据块和其他 CDN 节点可复用成功结果。
- **会话隔离**　密钥仅缓存在本次会话的内存中。不同内容库、应用和登录会话分别获取。断开连接或退出时清理缓存，不向磁盘写入密钥。
- **错误处理**　遇到临时网络错误，同一批请求只共同重试一次。失败后不会缓存错误，也不会因为密钥请求失败反复切换下载节点。

如遇 **ARK-3105**，请检查网络和 Steam 账号对本体及 DLC 的访问权限，稍后重新检测。请勿分享密钥、二维码或授权文件。

**请先备份存档。** 原地更新没有完整回滚副本。写入期间请勿关闭程序或启动 Steam。若旧版正在更新，请先完成原任务。程序使用临时自签名，Windows 可能提示未知发布者。请勿导入测试证书或关闭系统防护。[中文使用说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.7.5/README.md) · 咨询与反馈 QQ 群 1137902602

## English

If your downloads slow down mid-update or repeatedly switch servers, try v0.7.5. Finish any active task before extracting the ZIP to a new folder. Confirm the header shows v0.7.5.

- **Mid-download slowdowns** · Earlier builds could request the same depot decryption key for every chunk. Concurrent downloads for the same app and depot now share one request. Once it succeeds, subsequent chunks can reuse the result across CDN servers.
- **Session isolation** · The cache is kept in memory and cleared on disconnect or sign-out. Apps, depots and sign-in sessions use separate entries. The assistant does not save depot keys to disk.
- **Error handling** · Workers share one retry on a transient network error. Failures are not cached. A depot key failure no longer causes repeated CDN switches.

**ARK-3105** · Check your connection and game or DLC access, then scan again later. Never share keys or login details.

Back up saves before patching. In-place writes have no full rollback. Keep Steam and ARK closed until completion. The executable is temporarily self-signed. Do not import certificates or disable protection. [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.7.5/README.en.md)

### 验证范围 / Verification

本地模拟同一内容库、15 路并发，重复处理 4,000 个 1 MiB 数据块。密钥请求从 4,000 次降至 1 次，全部通过解密、解压和哈希校验。147 项自动化测试及中英文界面测试通过。未在真实 Steam 账号和玩家网络上完成整包更新，实际网速取决于线路和机器性能。

In a local simulation with 15 workers processing 4,000 repeated 1 MiB chunks from one depot, key requests fell from 4,000 to 1. Every chunk passed decryption, decompression and hash verification. All 147 automated tests and the bilingual UI checks passed. Live Steam throughput remains unverified.

ZIP 校验值见 `SHA256SUMS.txt`。构建记录见 `provenance.json`。 / See `SHA256SUMS.txt` for the ZIP checksum and `provenance.json` for the unsigned build record.
