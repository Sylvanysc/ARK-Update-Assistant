## ARK 更新助手 v0.8.1 · Windows x64

**[下载 Windows x64 免安装包](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.8.1/ARK-Update-Assistant-v0.8.1-win-x64.zip)** · [中文使用说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.8.1/README.md) · [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.8.1/README.en.md)

- **客户端下载**　保留单块试下载。收到有效数据后逐步增加等待返回的块数，同时保存最多四个已校验的数据块。连续 20 秒没有收到有效块时，面板提示检查 Steam 限速和下载地区。实际速度取决于 Steam、网络和磁盘。
- **安装检查**　区分缺文件、锁定和更新已启动。遇到 `ARK-4001` 时，点「如何检查安装」查看校验失败的文件名和修复步骤。
- **旧版清单**　独立下载遇到部分旧清单不可用的情况时，尝试匹配本机 Steam 缓存。确认更新前会显示来源，目标清单仍须在线核对。
- **独立登录**　区分获取二维码、等待手机确认、账号登录和连接登录服务器超时。仅在二维码尚未显示且遇到短暂连接故障时自动重试一次。

请先完成正在进行的更新，再把 ZIP 解压到新目录。更新前请备份存档。遇到 StateFlags 54 或 566 时请先在 Steam 验证文件。不要手动修改安装记录。

本版已测试模拟下载、写入、恢复和双语界面，未实测完整线上补丁或玩家线路的下载提速。使用临时自签名，Windows 可能提示未知发布者。请核对 SHA256SUMS.txt，无需安装证书或降低安全设置。

## English

- **Steam client downloads.** After a one-chunk probe, the assistant gradually increases the number of outstanding requests and saves up to four verified chunks at once. After 20 seconds without a valid chunk, check the Steam download region and bandwidth limit. Speed still depends on Steam, the connection and storage.
- **Installation checks.** Separate messages explain missing files, locks and started updates. For `ARK-4001`, open **Check installation** to see the file name and repair instructions.
- **Previous manifests.** Independent downloads can use an exact Steam cache match when a previous manifest is unavailable. The confirmation screen shows the source. The target still requires online verification.
- **Independent sign-in.** Timeouts identify the QR request, phone approval, account sign-in or server connection. Only a transient error before displaying a QR code triggers one automatic retry.

Finish active tasks before extracting the ZIP into a new folder. Back up saves before updating. For StateFlags 54 or 566, verify files in Steam and leave the installation record intact.

Testing covered simulated downloads, writes, recovery and the bilingual UI. A full live patch and real-world speed improvements remain unverified. This build uses a temporary self-signed certificate, so Windows may show an unknown publisher. Check SHA256SUMS.txt. Do not install the certificate or disable Windows protections.
