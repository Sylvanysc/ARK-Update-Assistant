# ARK 更新助手

为 Windows x64 上的 Steam 版《方舟：生存飞升》准备的中文免安装工具。在游戏盘空间有限时，先看本次更新要下载多少、需要多少临时空间，再决定是否原地更新。

**[下载 Windows x64 免安装包](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.2.0-preview.1/ARK-Update-Assistant-v0.2.0-preview.1-win-x64.zip)** · [版本说明和校验值](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/tag/v0.2.0-preview.1)

> **预览版，请先备份存档。** 原地更新直接改写游戏文件，没有完整回滚副本。断电、强制关闭或校验失败可能需要用 Steam 修复或重新下载。程序尚未签名。此版本已通过本机扫描和模拟更新测试，尚未用真实在线补丁完成端到端验证。

![中文界面，图中为演示数据](docs/preview.png)

## 第一次使用

1. 在发布页下载文件名以 `win-x64.zip` 结尾的压缩包，解压后双击 `ARK-Update-Assistant.exe`。无需安装 Node.js。保留控制台窗口，默认浏览器会打开本机页面。
2. 阅读安全声明。点击 **我已了解** 只关闭本次提示，向下滚动到底部后可选 **不再显示**。在页脚点 **安全声明** 可重新阅读或恢复每次显示。点击 **体验演示** 可以查看示例进度、暂停和继续。演示不登录、不下载、不改写游戏。
3. 准备实际更新时，先把游戏目录中的 `ShooterGame\Saved` 备份到其他位置。打开 Steam 下载页，让客户端检查并尝试更新 ARK，随后暂停。回到助手点 **重新检测**。本机暂无待更新项仅描述 Steam 本地记录。
4. 查看本体和各已安装 DLC 的变更，核对版本及磁盘余量。正常退出游戏和 Steam，再点 **授权并更新**。在个人电脑上可勾选 **记住登录**。用手机 Steam 核对本次独立的客户端登录请求。遇到异常登录提示、设备或地点不符时请取消。下次点 **开始更新** 并确认后，助手会尝试自动登录。
5. 下载阶段支持暂停和继续。写入开始后请保持供电，不要关闭控制台、启动 Steam 或游戏。等待 **更新已完成**，再打开 Steam。

在下载目录中可用 PowerShell 计算压缩包的 SHA-256，与发布页的 `SHA256SUMS.txt` 对照。

```powershell
Get-FileHash .\ARK-Update-Assistant-v0.2.0-preview.1-win-x64.zip -Algorithm SHA256
```

## 什么时候适用

| 本机情况 | 助手的处理方式 |
| --- | --- |
| 已安装 Steam 版 ARK，公开分支已排队，有完整的新旧清单和差分标记 | 从已安装内容库生成计划，登录后再核对线上版本及各内容库的清单编号 |
| Steam 没生成完整清单、版本变化或缺少权限 | 停止更新。先在 Steam 下载页刷新，仍不支持时用客户端更新 |
| 补丁包含新增、删除或重命名文件，或安装路径有重定向 | 预览版不支持，请用 Steam 更新 |
| 下载取消或网络中断 | 保留已下载的数据块。相同计划重新授权时，会逐块校验后复用 |
| 写入中断 | 保持 Steam 和游戏关闭，重新打开助手检测并尝试恢复。若清单已变、恢复失败或记录异常，请用 Steam 验证游戏完整性 |

**空间怎么算？** 对比新旧清单，把数据块分为原位保留、从本地搬移和下载。建议预留量包含解压后的新增缓存、各文件增长量及 2 GiB 余量。实际需求随补丁变化，恢复时还可能重新下载损坏的数据块。写入和校验栏表示处理的数据量，不会同时占用等量的额外磁盘。下载进度按清单压缩量统计，含复用的缓存。

**会改哪些文件？** 助手校验原文件，按依赖顺序改写变更文件，再逐文件核对新哈希，成功后提交 Steam 安装记录。临时块、恢复标记、原安装记录及差分标记备份位于游戏库 `steamapps/.ark-update-assistant/2399830/` 下。成功后清理本次下载块。备份不含完整游戏和存档。请只使用可信的本机 Steam 库和清单，助手不独立验证清单数字签名。

## 登录与隐私

![首次打开的安全声明](docs/notice.png)

- 通过本机 Steam 进程和活动用户状态显示登录提示。该提示不能证明在线授权。助手不会提取客户端凭据，也没有密码或令牌输入框。
- 实际下载使用助手独立获得的 Steam 授权。默认不保存。勾选 **记住登录** 后，助手在登录成功时通过 Windows PowerShell 调用 [DPAPI CurrentUser](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.protecteddata.protect) 加密保存刷新令牌。数据通过匿名管道传递，不写入命令行。加密失败时会提示，不会改用明文。请勿在公用电脑上启用。
- 本机文件位于 `%LOCALAPPDATA%\ARK-Update-Assistant\`。授权文件为 `session-v1.dpapi`，隐藏声明的偏好为 `notice-v1.dismissed`。偏好和授权相互独立。登录和下载需要连接 Steam 及其内容服务，助手不会向开发者发送授权、存档或日志。
- 保存的授权属于上次在助手中扫码的账号。更换账号前，请点 **忘记登录** 删除本机副本。此操作不会撤销服务器会话。能以同一 Windows 用户权限运行的软件也可能使用该授权，务必保护电脑和系统账号。
- 仅在你确认更新后尝试自动登录。助手使用 [steam-user](https://github.com/DoctorMcKay/node-steam-user#renewrefreshtokens) 尝试续期。授权过期、被撤销、无法读取或 Steam 要求再次验证时可能需要扫码。网络超时不会清除正常授权。遇到 403 时，若内容服务器尚未申请授权，助手会通过 Steam 接口请求内容授权并重试一次。再次被拒请在官方客户端核对账号权限。
- 界面仅监听 `127.0.0.1` 的随机端口。请勿分享控制台链接、二维码、验证码、登录数据或本机清单。关闭页面后，空闲服务约两分钟退出。更新过程中请保留窗口。
- 反馈问题时只需提供版本号、步骤、出错阶段及脱敏后的界面提示。

## 从源码运行

使用 Windows x64、Node.js 24.x 和 npm。生成 EXE 需要 Windows SDK 的 SignTool 和系统自带的 curl。浏览器测试使用 Edge 或 Chrome，可通过 `BROWSER_EXE` 指定路径。

```powershell
npm ci --ignore-scripts
npm test
npm start
```

退出助手后，以下命令依次构建单文件程序、测试界面、在临时目录验证程序并打包。输出在 `dist` 目录。打包时会从 Node.js 上游下载对应版本的许可文本。

```powershell
npm run build
node tools/ui-test.js
.\tools\package.ps1
```

## 来源与许可

原地块调度、部分测试与打包思路源自 [Swintec/steam-inplace-patcher](https://github.com/Swintec/steam-inplace-patcher/tree/439986247c3f7c89ec3f74922bc728c162c89224)。项目采用 [ISC 许可](LICENSE)。发布包附带 Node.js 和运行依赖的许可声明。

独立社区项目，与 Valve、Steam 和 Studio Wildcard 无隶属关系。仅供在本人有权访问的游戏和 DLC 上使用。
