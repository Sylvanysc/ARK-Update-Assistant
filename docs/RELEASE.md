## ARK 更新助手 v0.7.0 · Windows x64

下载 **ARK-Update-Assistant-v0.7.0-win-x64.zip**，核对 `SHA256SUMS.txt` 后解压，运行 `ARK-Update-Assistant.exe`。无需安装 Node.js。[中文使用说明](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.7.0/README.md)

**先备份存档。** 原地更新没有完整回滚副本。旧版本若在写入中途退出，请先用 Steam 验证游戏文件。

- 更新计划和确认窗口会列出新增、移除及重命名数量。新增文件先拼装校验，移除文件先隔离，能唯一匹配的纯改名复用原文件。
- 确认后核对 Steam 在线清单。移除和改名还需核实旧清单。文件归属冲突、目标已被占用、缺少清单或路径重定向时停止。
- 加强写入占用保护和中断恢复，限制调度内存。登录库敏感调试输出已停用。页脚新增「网络与隐私」。
- 补丁禁止写入 `ShooterGame\Saved`。模拟更新前后，画质、按键等五份配置文件的哈希和修改时间均保持一致。

本版使用**临时自签名**，Windows 可能提示未知发布者。请勿导入证书或降低安全设置。`provenance.json` 是本地生成的未签名构建记录，不提供发布者身份认证。

## ARK Update Assistant v0.7.0 · Windows x64

Download **ARK-Update-Assistant-v0.7.0-win-x64.zip**, check it against `SHA256SUMS.txt`, extract it and run `ARK-Update-Assistant.exe`. No Node.js installation is required. [English guide](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/v0.7.0/README.en.md)

**Back up your saves first.** In-place updates have no full rollback copy. If an older version stopped while writing, verify the game files through Steam before switching versions.

- Review additions, removals and renames before confirming. New files are staged and verified, removals are quarantined until commit and unambiguous renames reuse existing files.
- The assistant checks online Steam manifests. Removals and renames also need the old manifest. Conflicts, occupied destinations, missing manifests and redirected paths stop the update.
- Stronger file locking, interruption recovery and scheduler memory limits protect the update. Login-library debug output is disabled. Open **Network & privacy** in the footer for details.
- Patch writes to `ShooterGame\Saved` are blocked. Five graphics, controls and related settings files kept their hashes and modification times in the simulated update.

The EXE is **temporarily self-signed**. Windows may show an unknown publisher. Do not install certificates or disable security protections. The unsigned `provenance.json` describes the local build and does not authenticate the publisher.

### 测试范围 / Test coverage

54 项自动化测试、300 组随机调度、1,024 种地图安装组合、双语界面及独立程序测试通过。未使用真实账号在线更新游戏。

Passed 54 automated tests, 300 randomized scheduling cases, 1,024 map installation combinations, bilingual UI checks and portable smoke tests. No live Steam account or online game patch was used in these tests.
