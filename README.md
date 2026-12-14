# ARK 更新助手

**简体中文** · [English](README.en.md)　|　Steam 版《方舟：生存飞升》 · Windows x64

**[下载 v0.7.2 免安装包](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.7.2/ARK-Update-Assistant-v0.7.2-win-x64.zip)**　·　[更新说明与 SHA-256 校验值](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/tag/v0.7.2)

Steam 显示只需下载几 GB，游戏盘却要腾出上百 GB？大型资源文件即使只改了一部分，更新时也可能需要额外空间来重建文件。助手会复用本地已有的数据块，下载缺少的部分，按顺序写回原文件。

下图是一次演示。需要下载 **1.70 GiB**，原地写入 **188 GiB**，游戏盘建议预留 **4.20 GiB**。写入量表示要处理多少数据。判断空间够不够，请看右侧的「建议预留」，实际数值随补丁和已安装 DLC 变化。

![v0.7.2 演示界面，左侧是下载、写入和校验进度，右侧是磁盘余量与建议预留](docs/guide-zh-plan.png)

> [!WARNING]
> **先备份存档。** 原地更新没有完整的游戏回滚副本。写入时断电或强制退出，可能需要用 Steam 修复或重新下载。v0.7.2 已通过模拟补丁和本机扫描测试，尚未用真实在线补丁完成端到端验证。

## 第一次使用

1. **解压并运行。** 下载上面的 ZIP，解压后双击 `ARK-Update-Assistant.exe`，无需安装 Node.js。保留控制台窗口，在默认浏览器里阅读安全声明并滚动到底部。语言默认跟随 Windows，可在右上角切换。
2. **让 Steam 准备更新。** 退出 ARK，在 Steam 下载页让更新开始准备，等 Steam 生成更新数据后暂停。正常退出 Steam，回到助手点 **重新检测**。
3. **核对游戏和空间。** 展开 **更新准备**，检查游戏目录、内容清单和磁盘空间。多份安装可用 **选择游戏目录** 切换。助手只处理已安装的本体和 DLC，安装或卸载地图仍请使用 Steam。
4. **登录并备份。** 点击 **登录并准备更新**，用手机 Steam 扫码，或在助手控制台输入账号密码并完成 Steam 验证。登录后会停在确认页。选游戏目录外的文件夹，点 **立即备份**，等待校验通过。已有独立备份时可以主动勾选跳过。
5. **确认更新。** 点击 **确认更新** 后才会核对在线清单并下载。下载时可以暂停。开始写入后保持供电，勿启动 Steam 或 ARK，勿关闭控制台。看到 **更新已完成** 再打开 Steam。

![展开更新准备，可查看七项检查、选择游戏目录或打开缓存管理](docs/guide-zh-ready.png)

<details>
<summary>想先试一遍？查看备份确认页和演示步骤</summary>

在主页选择 **体验演示 → 预览扫码页 → 模拟扫码成功 → 模拟备份 → 确认更新**。演示不会登录 Steam、下载补丁或改写游戏。点 **实时终端** 可查看正在处理的文件名和速度。

<img src="docs/guide-zh-backup.png" width="486" alt="模拟备份已校验通过，等待点击确认更新">

</details>

<details>
<summary>如何验证安装包和存档副本？</summary>

本版采用临时自签名，Windows 可能提示未知发布者。请勿导入测试证书或关闭系统防护。在下载目录打开 PowerShell，运行以下命令，与发布页的 `SHA256SUMS.txt` 比对。若不一致，请勿运行。

```powershell
Get-FileHash .\ARK-Update-Assistant-v0.7.2-win-x64.zip -Algorithm SHA256
```

退出游戏后，也可以在主页单独使用 **备份存档**，无需登录。每次创建新的 `ARK-Saves-时间戳-编号` 文件夹，复制 `ShooterGame\Saved` 下的地图、角色、部落、跨图数据、模组存档和配置，跳过顶层缓存、临时文件、日志和崩溃报告。助手逐文件比对 SHA-256 并写入 `backup.json`。校验只能确认副本与源文件一致，不能保证原存档能在游戏里载入。

</details>

## 遇到问题

**网络正常时直接更新即可。** 网络检测只在点击后查询 Steam 公开目录，不登录账号、不测速，也不改变代理。两个目录都可访问也可能遇到授权或下载问题。

| 现象 | 处理方法 |
| --- | --- |
| 没找到游戏，或找到多份安装 | 点 **选择游戏目录**，从已识别的路径中选一个，或浏览到 `steamapps\common` 下的游戏文件夹。选择仅本次有效。支持分盘安装，暂不支持符号链接或重定向目录。 |
| Steam 有更新，助手却没有显示 | 助手读取本地更新队列。遇到 `ARK-1101` 至 `ARK-1104`，回到 Steam 下载页让它重新准备，再暂停并重新检测。首次安装、非公开分支、缺少清单或文件归属冲突请用 Steam 处理。 |
| 空间不足，或提示 `ARK-2001` | 打开 **缓存管理** 预览可释放空间。确认后仅清理已完成补丁中通过校验的缓存块。当前任务、恢复数据、备份及未知文件保留。若备份也放在游戏盘，请另留空间。 |
| 登录失败，出现 `ARK-3001` 或 `3002` | `3001` 是登录未完成的通用提示，`3002` 指向登录目录。先看 Steam 安全提示。点 **网络检测** 可分别检查登录和内容目录。若未使用代理，可从状态栏齿轮选直连，或试用手机热点。 |
| 找不到 HTTPS 节点或下载中断 | `3102` 表示未找到可用节点，`3103` 表示目录格式异常。换可信网络后重新检测，相同计划可复用已校验的数据块。 |
| HTTP 403 | `3101` 是数据块请求被拒，`3104` 是清单请求被拒。核对登录账号能否在 Steam 下载游戏及对应地图。避免连续登录，持续失败时用 Steam 更新。 |
| 在线清单不匹配 | 点 **清单对照** 查看本体 2399831 的安装、计划和缓存编号。在线冲突会另列对应内容库。`3201` 表示在线资料不完整，稍后重试。`3202–3204` 表示缺少计划、编号冲突或目标版本变化，在 Steam 重新准备一次。仍有冲突或出现 `3205` 校验失败，请用 Steam 验证文件，勿手动替换清单。 |
| 写入时中断 | 保持游戏和 Steam 关闭，用同一版本助手重新检测并尝试 **恢复更新**。若清单变化、恢复失败或旧版写入未完成，请用 Steam 验证游戏完整性。 |
| 误关了浏览器页面 | 在控制台输入 `R` 并回车重新打开，`S` 查看状态，空闲时用 `Q` 退出。登录期间快捷键暂停。 |
| 模组下载慢或提示空间不足 | 退出游戏，点 **模组空间统计 → 开始检测**，对照系统盘、游戏盘、未完成下载和近期日志。检测只读。[查看排查示例](docs/mod-help-zh.png) |
| 画质或按键变了 | 补丁禁止写入 `ShooterGame\Saved`。先退出游戏，另存 `Saved\Config\Windows`，再将 `GameUserSettings.ini` 和 `Input.ini` 与备份比较。 |

## 登录与隐私

- **Steam 授权**　助手界面运行在本机 `127.0.0.1`，不会提取 Steam 客户端令牌。登录和下载需要连接 Steam。账号密码和验证码不保存。若手机显示的设备或地点不符，请取消登录。
- **记住登录**　默认不保存授权。勾选后，助手用 Windows 当前用户的 DPAPI 加密保存刷新令牌。仅建议在个人电脑使用。「忘记登录」删除本机副本，服务器会话可能仍有效。
- **成功上报**　默认开启，可在主页或确认更新前关闭。通过校验并提交安装记录后，助手向 Cloudflare 发送随机编号去重，不含账号、版本、路径或日志。服务商可能看到 IP。关闭后清空待发队列，仍从 GitHub 读取公开汇总。统计故障不影响更新。
- **计数口径**　首页数字包含[历史基数](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/stats/history.json) 127（统计启用前 182 次 ZIP 下载按假设的 70% 折算），之后只增加[成功上报次数](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/stats/success.json)。GitHub 每小时同步，可能延迟。该数字不能用于计算独立人数或成功率。[统计细节](docs/success-metrics-plan.zh.md)

## 咨询与反馈

项目还在开发中，你的使用体验对我很重要。使用顺利，欢迎分享经验或给项目点个 Star。遇到问题，可以选择以下任一方式。

- **QQ 群 `1137902602`**　适合咨询使用方法和交流更新体验。
- **[GitHub Issues](https://github.com/Sylvanysc/ARK-Update-Assistant/issues/new)**　适合报告可复现的问题。可在助手页脚点 **问题反馈**，核对版本、操作步骤、出错阶段和完整错误码，再打开 GitHub 提交。请保留 `HTTP` 或 `Steam EResult` 前缀。

请勿公开登录二维码、验证码、令牌、控制台链接、存档、完整配置或原始日志。

## 技术资料

[文件写入保护与清单校验（v0.7.0 引入）](docs/HARDENING.md) · [文件变更与中断恢复](docs/STRUCTURAL.md) · [v0.7.2 更新说明](docs/RELEASE.md)

<details>
<summary>空间计算、文件处理和本机数据位置</summary>

- 建议预留量包含解压后的新增缓存、已有文件增长量、新文件拼装空间、差分标记备份和 2 GiB 安全余量。恢复时会扣除已分配的增长空间。下载进度包含复用的缓存块，实际网络流量可能更少。
- 新文件先拼装、校验再移入。移除文件先隔离，提交成功后清理。哈希和大小唯一匹配时可复用原文件完成改名。文件归属不明、目标已被占用或校验失败时停止。请只使用可信的 Steam 库，助手不独立验证清单数字签名。
- 补丁缓存与恢复记录位于游戏库的 `steamapps/.ark-update-assistant/2399830/`。偏好和可选的加密授权文件位于 `%LOCALAPPDATA%\ARK-Update-Assistant\`。这些数据不能代替存档备份。

</details>

<details>
<summary>从源码运行和构建</summary>

请克隆 Git 仓库再构建，构建脚本需要读取提交编号。发布附件 `provenance.json` 记录了源码提交、运行时、依赖审计摘要和文件哈希。这份本地构建记录未经签名，无法独立证明发布者身份。

使用 Windows x64、Node.js 24.24.0 官方 win-x64 二进制文件和 npm。生成 EXE 需要 Windows SDK 的 SignTool 和系统自带的 curl。浏览器测试使用 Edge 或 Chrome，可通过 `BROWSER_EXE` 指定路径。

```powershell
npm ci --ignore-scripts
npm test
npm start
```

退出助手后，以下命令依次审计依赖、测试界面、构建单文件程序、在临时目录验证程序并打包。输出在 `dist/v0.7.2` 目录。打包时会从 Node.js 上游下载对应版本的许可文本。以下命令会为每次构建生成临时自签证书，签名后删除本次私钥。只需未签名构建时省略 `--local-test-sign`。

```powershell
npm run audit:deps
node tools/ui-test.js --local
node tools/build.js --versioned --local-test-sign
.\tools\package.ps1 -Versioned
node tools/provenance.js dist/v0.7.2
```

</details>

## 来源与许可

原地块调度、部分测试与打包思路源自 [Swintec/steam-inplace-patcher](https://github.com/Swintec/steam-inplace-patcher/tree/439986247c3f7c89ec3f74922bc728c162c89224)。项目采用 [ISC 许可](LICENSE)。发布包附带 Node.js 和运行依赖的许可声明。

独立社区项目，与 Valve、Steam 和 Studio Wildcard 无隶属关系。仅供在本人有权访问的游戏和 DLC 上使用。
