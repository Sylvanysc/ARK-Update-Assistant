# ARK 更新助手 v0.7.0 安全加固说明

请在更新前备份存档。涉及路径变化的补丁还有额外的核验步骤，详见[文件变更与恢复](STRUCTURAL.md)。

## 安全边界

- **登录**　构建时替换第三方 debug 输出并移除登录响应事件。检测到 Node 核心调试跟踪时阻止登录。默认不在终端打印面板地址。仅供本地测试的 --no-browser 会输出含随机密钥的链接。不要分享。
- **授权**　Windows DPAPI 绑定当前登录用户。助手清零临时字节数组，尽早释放令牌、密码和验证码引用。JavaScript 字符串和第三方库内部副本无法保证立即擦除。请勿在不可信的 Windows 用户环境中保存授权。
- **清单**　确认更新后，先核对 Steam 公开分支版本和全部已安装内容库的清单编号。对变化的内容库再通过 Steam 授权的 HTTPS 服务获取目标清单，必要时解密文件名。按规范化路径排序，逐个比较文件名、长度、标志、链接目标、文件哈希及数据块偏移、长度和哈希形成的 SHA-256 指纹。网络失败或不一致时停止。现有解析库跳过 Valve 的签名段，不能独立验证该签名。移除和改名还需从 Steam 核对旧清单。未变更文件不做全盘重验。
- **占用**　内置 Windows PowerShell 进程通过二进制管道接收文件表与数据。文件名不拼接到命令。对原地写入的文件，写入器从原文件校验前到提交完成持有 FileShare.Read 句柄，允许普通读取，阻止其他常规写入或删除。写入期间定期检查进程、安装记录和文件身份。若系统限制 PowerShell，或有其他写入器，请用 Steam 处理，不要降低系统安全策略。
- **中断**　写入前留存原安装记录、差分标记和新旧清单指纹。约每 64 MiB 及每个内容库完成时请求持久化。重试时检查目标块，重新获取缺失或损坏的数据，包括原位保留块。全部变更文件通过 SHA-1 校验后才原子替换安装记录，再清理与备份相同的差分标记。提交后立即断电可能遗留缓存。助手没有完整游戏回滚副本，断电恢复仍依赖磁盘、相同的清单和 Steam 授权。
- **资源**　单个清单原始字节上限为 128 MiB，每个内容库调度时允许最多 750,000 个写操作、4,000,000 条依赖边和 128 MiB 同时暂存的循环搬移数据。超过预算时在写入前停止。这些限制不代表程序全部内存用量。

## 本地复核

使用 Windows x64 的官方 Node.js 24.24.0、npm、Windows SDK SignTool 和 PowerShell。在仓库根目录执行以下命令。版本化构建保留此前版本。

```powershell
npm ci --ignore-scripts
npm test
node tools/ui-test.js --local
node tools/build.js --versioned --local-test-sign
./tools/package.ps1 -Versioned
node tools/provenance.js dist/v0.7.0
./tools/release-check.ps1 -SelfSignedCommunity
```

构建工具核对 Node.exe 的 SHA-256。打包会向 npm 官方注册表查询公开依赖版本的已知漏洞并获取 Node 许可，审计失败或发现漏洞会中止打包。打包后逐项比对 ZIP 内容。build.json 记录基准提交、工作树是否有改动、源码与工具摘要、运行时、打包代码及 EXE 摘要。provenance.json 另含依赖审计摘要和最终文件哈希。工具在同一工作树中复核这些值。两份本机记录均未签名，不能独立证明发布者身份。

## 签名与发布

本次 Windows 发行包中的 EXE 使用临时自签名。Windows 可能显示未知发布者。不要把证书导入信任库，也不要关闭安全软件。建议通过项目的 GitHub 发布页下载，运行 PowerShell 的 Get-FileHash 对照 SHA256SUMS.txt。校验值可以发现下载损坏，但无法独立确认发布者身份。

构建时使用的临时私钥不可导出，签名后删除。公开压缩包中不包含私钥和证书安装脚本。社区版检查会核对提交、工作树状态、附件哈希、临时证书和程序签名。默认的严格检查还要求可信签名、时间戳和仓库不可变发布设置。v0.7.0 使用社区版检查，不具备这些额外保证。

## English

The build pins the official Windows x64 Node.js runtime by SHA-256, disables third-party login debug output and blocks sign-in when core Node tracing is active. Sensitive buffers are cleared where possible. JavaScript strings cannot be guaranteed to disappear from memory immediately.

The assistant compares normalized target manifests with fresh Steam-authorized HTTPS responses. Removing or renaming a file also requires verification of the old manifest. The parser does not independently verify Valve's digital signature. A PowerShell worker holds Windows write handles for in-place changes. The assistant requests disk flushes in batches of about 64 MiB and rechecks affected chunks on recovery. Interrupted updates still depend on matching manifests, a working disk and access to Steam.

The public EXE has a temporary self-signature. The build deletes the temporary private key after signing. Do not install a certificate or change system trust. The community check verifies the local signature, recorded source commit and artifact hashes. It does not certify publisher identity, a trusted timestamp or immutable releases. The attached provenance.json is an unsigned local build inventory.
