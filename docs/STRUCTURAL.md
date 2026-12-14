# ARK Update Assistant v0.7.0 文件变更与恢复

v0.7.0 支持处理文件路径变化。请先独立备份存档。旧版写入意外中断后，请先用 Steam 验证游戏文件。

## 怎么判断补丁类型

[2026 年 12 月 12 日的一次更新](https://steamdb.info/patchnotes/27347080/) 只改变了 13 个已有文件。[11 月 7 日的更新](https://steamdb.info/patchnotes/26478740/) 有 28 个新增路径、11 个移除路径和 51 个修改项，新增路径中含目录。公开页面的增减数量无法直接推断改名次数，这些例子也不能推算全年占比。

## 处理顺序

1. 扫描时分别统计新增、移除和重命名。只在待增和待移除项中大小及完整 SHA-1 唯一对应时复用文件。仅文件名大小写变化且内容相同可经中间名处理。普通同名内容更新沿用原地调度。
2. 结构变更必须核对已安装内容库的文件归属。登录并确认更新后，通过 Steam 核对目标清单、涉及移除或改名的旧清单，以及未变更内容库的清单。Steam 不提供必要历史清单时停止。不会自动安装未选择的 DLC。
3. 新增文件先下载校验块，拼装到游戏库同卷暂存目录，再整文件校验。这些文件要同时预留块缓存和拼装空间。纯改名复用原文件，不需要相同大小的副本。旧文件移除后腾出的空间不预先计入可用空间。
4. 写入前记录清单指纹、暂存标识和文件身份。已变更的原有文件先按依赖顺序原地处理并核验。再将旧路径移入隔离目录，用 Windows 不覆盖目标的移动操作安装已验证的新文件和改名文件。提交前重新核验路径、文件身份及内容，锁定目标文件，随后原子替换 Steam 安装记录。只在提交成功后清理本次已核实的隔离文件，空目录可能保留。
5. 中断后保持 Steam 和游戏关闭，重新检测。恢复使用同一组清单和文件身份继续完成当前计划。助手不保证完整回滚。检测到同名冲突、缺失清单、路径重定向、文件占用、异常链接、跨库冲突或恢复记录异常时，请使用 Steam 验证，勿手工删除恢复目录。

结构补丁的下载与验证在离线模拟环境中测试过。实际 Steam 授权、历史清单可用性、补丁大小及磁盘状态会影响兼容性。此版本不支持首次安装、目录树迁移、重定向路径或任意第三方补丁。

## 本地签名验证

使用固定的 Node.js 24.24.0 Windows x64 运行时及 Windows SDK。以下构建命令每次生成一张新的 14 天临时证书，不导出私钥，不向系统信任库安装证书。签完即从当前用户个人证书库删除本次测试证书及密钥。当前社区版使用临时自签名，不能提供受信任的发布者身份。

```powershell
node tools/build.js --versioned --local-test-sign
./tools/package.ps1 -Versioned
node tools/provenance.js dist/v0.7.0
powershell.exe -NoProfile -File tools/verify-local.ps1 -Exe dist/v0.7.0/ARK-Update-Assistant.exe -PublicCert dist/v0.7.0/test-signer.cer
```

验签脚本校验 CMS 签名、证书指纹和 PE 映像 SHA-256。证书公钥保留在构建目录，压缩包中不包含私钥或安装证书的脚本。自签名无法独立验证发布者身份，Windows 仍可能显示未知发布者。不需要安装此证书。

## English

Version 0.7.0 can process verified additions, removals and unambiguous renames. New files need space for both cached chunks and staged files. Removals require the old manifest from Steam. File ownership conflicts, protected paths, redirected installations or missing manifests stop the update. Close Steam and ARK, back up first and keep recovery data until success. Recovery proceeds forward. There is no complete rollback copy. This community release uses a temporary self-signed certificate and does not establish publisher trust. Do not install the certificate as a trusted root.
