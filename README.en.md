# ARK Update Assistant

[简体中文](README.md) · **English**　|　ARK: Survival Ascended on Steam · Windows x64

**[Download v0.7.2 for Windows x64](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.7.2/ARK-Update-Assistant-v0.7.2-win-x64.zip)** · [Release notes and SHA-256 checksums](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/tag/v0.7.2)

Why does Steam need so much free space for a small download? Even a small patch can require room to rebuild a large game archive. ARK Update Assistant reuses data already on disk, downloads missing chunks and writes them back to existing files in place.

In the demo below, the assistant downloads **1.70 GiB** and writes **188 GiB** in place. The recommended free space is **4.20 GiB**. Check **Space to reserve** on the right to see how much room your patch and installed DLC need.

![v0.7.2 sample plan showing download, write and verification progress alongside free space and the recommended reserve](docs/guide-en-plan.png)

> [!WARNING]
> **Back up your saves first.** In-place updates do not keep a full rollback copy. A power loss or forced shutdown may require a repair or a fresh download through Steam. Local scans and simulated patches passed on v0.7.2. A live Steam patch has yet to be tested end to end on this version.

## First update

1. **Extract and run.** Download the ZIP above, extract it and run `ARK-Update-Assistant.exe`. No Node.js installation is required. Keep the console open. Read the safety notice in your default browser and scroll to the bottom. The app follows your Windows language by default. Use the top-right selector to switch.
2. **Let Steam prepare the patch.** Close ARK. Start the update in Steam Downloads, let Steam prepare its files and then pause it. Exit Steam completely and click **Scan again** in the assistant.
3. **Check the installation and free space.** Expand **Update readiness** to review the game folder, manifests and disk space. If you have several copies, select **Choose game folder**. The assistant only patches installed content. Use Steam to install or remove DLC.
4. **Sign in and back up.** Click **Sign in to prepare**. Scan the QR code with Steam Mobile or enter your credentials in the assistant console and complete Steam verification. The assistant waits for confirmation. Choose a folder outside the game directory, click **Back up now** and wait for verification. You can explicitly skip this step if you already have a separate backup.
5. **Confirm the update.** Click **Confirm update** to check the online manifests and start downloading. You can pause during download. Once writing begins, keep the computer powered and the console open. Leave Steam and ARK closed until **Update complete** appears.

![Expanded Update readiness panel with seven checks, Choose game folder and Manage cache](docs/guide-en-ready.png)

<details>
<summary>Try the demo and preview the backup prompt</summary>

Select **Try demo → Preview QR screen → Simulate approval → Simulate backup → Confirm update**. The demo does not sign in to Steam, download a patch or change game files. Open **Live terminal** to see filenames and transfer speed.

<img src="docs/guide-en-backup.png" width="486" alt="A verified demo backup awaiting update confirmation">

</details>

<details>
<summary>Verify the download and your save backup</summary>

This build uses a temporary self-signed certificate. Windows may show an unknown publisher. Do not install the certificate or disable security protections. Run this command in PowerShell from the download folder and compare the result with `SHA256SUMS.txt` on the release page. If they differ, do not run the file.

```powershell
Get-FileHash .\ARK-Update-Assistant-v0.7.2-win-x64.zip -Algorithm SHA256
```

You can also close ARK and use **Back up saves** without signing in. Each backup creates a separate `ARK-Saves-<timestamp>-<id>` folder with maps, characters, tribes, transfers, mod saves and settings from `ShooterGame\Saved`. Top-level caches, temporary files, logs and crash reports are skipped. The assistant checks SHA-256 hashes and records them in `backup.json`. This verifies that the copy matches its source. It cannot tell whether the original save loads in ARK.

</details>

## Troubleshooting

**If your connection works, update as usual.** Network check only queries public Steam directories when clicked. It does not sign in, test bandwidth or change your proxy. Successful checks do not guarantee authorization or downloads.

| What happened | What to do |
| --- | --- |
| ARK is missing or several copies were found | Click **Choose game folder**. Select a detected install or browse to the game folder under `steamapps\common`. This choice lasts for one session. Libraries on separate drives are supported. Symlinks and redirected folders are unsupported. |
| Steam shows an update but the assistant does not | The assistant reads Steam’s local queue. For `ARK-1101` through `ARK-1104`, let Steam prepare the update again, pause and rescan. Use Steam for first installs, non-public branches, missing manifests or file ownership conflicts. |
| Low space or `ARK-2001` | **Manage cache** previews space you can reclaim. Confirm to remove verified chunks from completed patches. Active tasks, recovery data, backups and unknown files are preserved. Allow extra space if your save backup goes on the game drive. |
| Sign-in fails with `ARK-3001` or `3002` | `3001` is a general sign-in failure. `3002` indicates a sign-in directory issue. Check Steam security prompts. Use **Network check** to inspect both directories. If you do not use a proxy, try Direct from the status bar gear or a mobile hotspot. |
| No HTTPS servers or interrupted download | `3102` means no eligible servers. `3103` indicates an invalid directory response. Try another trusted connection and rescan the same plan to reuse verified chunks. |
| HTTP 403 | `3101` indicates a denied chunk request and `3104` a denied manifest request. Check game and map access in Steam. Avoid repeated sign-ins. Use Steam if the issue persists. |
| Manifest mismatch | **Compare manifests** shows the installed, planned and cached IDs for base depot 2399831. Online conflicts list the affected depot separately. Retry later for `3201` (incomplete metadata). For `3202–3204` (missing plan, conflicting ID or changed build), prepare the update again. For repeated conflicts or `3205` (verification failed), verify files in Steam. Do not replace manifests manually. |
| Writing was interrupted | Leave Steam and ARK closed. Reopen the same assistant version, rescan and select **Recover update** if available. If manifests changed, recovery fails or a previous version stopped writing mid-update, verify the game files through Steam. |
| Browser tab closed | Type `R` in the console and press Enter to reopen it. Use `S` for status or `Q` to quit when idle. Shortcuts pause during sign-in. |
| Mods download slowly or run out of space | Close ARK and select **Mod storage → Check mods**. Compare free space on both drives, unfinished downloads and recent logs. The check is read-only. [View troubleshooting tips](docs/mod-help-en.png) |
| Graphics or controls changed | The patcher blocks writes to `ShooterGame\Saved`. Close ARK, copy `Saved\Config\Windows` elsewhere and compare `GameUserSettings.ini` and `Input.ini` with the backup. |

## Sign-in and privacy

- **Steam authorization.** The dashboard runs on `127.0.0.1`. The assistant signs in separately and does not extract credentials from the Steam client. Sign-in and downloads require Steam connections. Passwords and verification codes are never saved. Cancel if the device or location on your phone looks wrong.
- **Remember sign-in.** Authorization is not saved by default. If enabled, the assistant encrypts its refresh token with Windows DPAPI for the current user. Use this on personal computers only. Forgetting the login deletes the local copy. The server session may remain active.
- **Total downloads.** The assistant reads public download counts from GitHub. It sends no update results or device identifiers. GitHub may see your IP address. The total includes Windows x64 ZIP downloads across all public releases and previews. Repeat downloads can count. The total cannot measure unique users or successful updates. The [public snapshot](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/stats/downloads.json) refreshes periodically. Offline users see the last known count. An outage does not block updates.
- **Refreshed v0.7.2 package.** If the dashboard still shows **Successful updates**, finish any active task, exit the app, download v0.7.2 again and extract it to a new folder. The refreshed build shows **Total downloads**. Older copies do not update automatically. Clear **Report successful updates** if you keep using an older copy.

## Support and feedback

This project is still in development. Your experience helps me decide what to fix next. If the assistant helped you, I’d love to hear how it went. You can also star the project on GitHub.

- **QQ group `1137902602`** for usage questions and sharing your experience.
- **[GitHub Issues](https://github.com/Sylvanysc/ARK-Update-Assistant/issues/new)** for reproducible bugs. Select **Report a problem** in the footer to preview the details before opening GitHub. Include the version, steps, update stage and exact error code, including the `HTTP` or `Steam EResult` prefix.

Keep sign-in QR codes, verification codes, tokens, console links, saves, full configuration files and raw logs private.

## Technical reference

[Write protection and manifest checks (Chinese)](docs/HARDENING.md) · [File changes and recovery (Chinese)](docs/STRUCTURAL.md) · [v0.7.2 release notes](docs/RELEASE.md)

<details>
<summary>Disk space, file handling and local data</summary>

- The reserve covers the uncompressed new cache, file growth, new file assembly, delta marker backups and a 2 GiB margin. Recovery accounts for growth already allocated. Progress includes reused chunks, so actual network traffic can be lower.
- New files are assembled and verified before installation. Removals are quarantined until commit. A unique size and hash match allows reuse on rename. The assistant stops on ownership conflicts, occupied destinations or failed verification. Use trusted Steam libraries. The assistant does not independently verify manifest signatures.
- Patch and recovery data live under `steamapps/.ark-update-assistant/2399830/` in the game library. Preferences and optional encrypted authorization are under `%LOCALAPPDATA%\ARK-Update-Assistant\`. Keep separate save backups.

</details>

<details>
<summary>Run and build from source</summary>

Clone the Git repository so the build can record its commit ID. The release asset `provenance.json` lists the source commit, runtime, dependency audit summary and artifact hashes. This unsigned local record cannot independently authenticate the publisher.

Use Windows x64, the official Node.js 24.24.0 win-x64 binary, and npm.

```powershell
npm ci --ignore-scripts
npm test
npm start
```

Close the assistant before building. The build requires Windows SDK SignTool and curl. UI tests use Edge or Chrome. Set `BROWSER_EXE` to override the browser path. The commands below generate a temporary self-signed certificate and delete its private key after signing. Omit `--local-test-sign` for an unsigned build.

```powershell
npm run audit:deps
node tools/ui-test.js --local
node tools/build.js --versioned --local-test-sign
.\tools\package.ps1 -Versioned
node tools/provenance.js dist/v0.7.2
```

The build and packaging steps download the matching Node.js license, check the executable in a temporary directory and write the release files to `dist/v0.7.2`.

</details>

## Credits and license

The in-place chunk scheduler, parts of the test suite and packaging approach are based on [Swintec/steam-inplace-patcher](https://github.com/Swintec/steam-inplace-patcher/tree/439986247c3f7c89ec3f74922bc728c162c89224). This project uses the [ISC license](LICENSE). Release archives include notices for Node.js and runtime dependencies.

This independent community project is unaffiliated with Valve, Steam or Studio Wildcard. Use it only for games and DLC you are authorized to access.
