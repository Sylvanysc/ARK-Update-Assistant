# ARK Update Assistant

[简体中文](README.md) · **English**

Short on disk space for an **ARK: Survival Ascended** update? This portable Windows x64 app reads the update queued by Steam, estimates how much free space you need, and can patch existing game files in place. It plans the update around the base game and the DLC you have installed.

**[Download v0.7.1 for Windows x64 (ZIP)](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.7.1/ARK-Update-Assistant-v0.7.1-win-x64.zip)** · [Release notes and SHA-256 checksums](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/tag/v0.7.1)

Extract the ZIP and run **ARK-Update-Assistant.exe**. You can back up saves without signing in. After Steam sign-in, the assistant waits for you to confirm the update.

> [!WARNING]
> **Back up `ShooterGame\Saved` outside the game folder before updating.** The assistant overwrites game files without keeping a full rollback copy. A power failure, forced shutdown, or failed verification may require a repair or a fresh download through Steam.
>
> Version `v0.7.1` uses a temporary self-signed certificate. Windows may show an unknown publisher. Do not install the certificate or disable security protections. Local scans and simulated updates have been tested. An end-to-end update with a live Steam patch is still unverified for this version.

## Support and feedback

This project is still in development, and your experience matters to me. If the assistant helped you, I’d love to [hear how your update went](https://github.com/Sylvanysc/ARK-Update-Assistant/issues/new). You can also [star the project on GitHub](https://github.com/Sylvanysc/ARK-Update-Assistant).

**QQ group for support and feedback** — search for `1137902602` in QQ to request access. Keep login QR codes, verification codes, tokens, save files and raw logs out of the group.

## What's new in v0.7.1

- **Faster folder selection.** Click **Choose game folder** to see detected installations immediately. **Browse for another folder…** opens the Windows picker. Select the ARK folder under `steamapps\common`. Your choice lasts for this session. Redirected paths remain unsupported.
- **Update readiness.** Expand the checks to find out what needs attention. `ARK-1003` indicates an invalid install record and `ARK-1004` means multiple installs were found. For `ARK-1101` through `ARK-1104`, let Steam prepare the update in Downloads, pause it and rescan.
- **Cache cleanup and recovery.** Open **Manage cache** to preview the space you can reclaim. Confirm to remove verified chunks from completed patches. Active jobs, recovery data, backups and unknown files are preserved. Recovery takes previously allocated file growth into account and keeps a 2 GiB margin.
- **Reopen a closed dashboard.** Type `R` in the assistant console and press Enter. Use `S` for status or `Q` to quit when idle. Shortcuts pause during sign-in.
- **Issue reports.** Preview checks, library counts, recovery status and network mode before submitting. The generated summary omits local paths and proxy addresses.

### Successful update counter

**Reporting is on by default.** Clear **Report successful updates** on the dashboard or before confirming an update to opt out. After verification and commit, the assistant sends a random identifier to a Cloudflare counter for deduplication. The request body excludes accounts, versions, paths and logs. Network providers may see your IP address. Opting out clears pending reports. The assistant still reads the public total from GitHub. A counter outage does not block updates.

The dashboard combines a [fixed baseline](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/stats/history.json) with [reports across all versions](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/stats/success.json). The baseline of 127 comes from 182 ZIP downloads before reporting began, assuming 70% completion and rounding once. Only reports count toward subsequent increases. GitHub syncs hourly and may lag. The total cannot measure unique players or the success rate.

## How file changes are handled

**Review file changes before writing.** When paths change, both the update panel and the confirmation dialog show how many files will be added, removed or renamed. Select **Try demo** to see the sample plan below without signing in.

| Change | What the assistant does | Space needed |
| --- | --- | --- |
| Modify | Reuses local chunks, downloads missing data and patches existing files in place. | Chunk cache and file growth. |
| Add | Assembles each file on the same volume and verifies it before moving it into place. Stops if the destination is occupied. | Both the cache and the assembled file. |
| Remove | Verifies the old manifest, depot ownership and file hash. Holds the file in quarantine until the update commits. | Space from removals is unavailable until cleanup. |
| Rename | Reuses the original file when size and full hash identify a unique match. Moves it through an intermediate path. | No second full copy or download for a pure rename. |

### Security and recovery

- **Manifest checks.** After confirmation, the assistant retrieves target manifests over Steam-authorized HTTPS and compares paths, sizes, hashes and chunk layouts. Removals and renames also require online access to the old manifest. Missing manifests, mismatches and conflicting ownership stop the update.
- **Write protection.** Windows file handles restrict competing writes. The assistant records manifest fingerprints and file identities, flushes data in batches and rechecks chunks after an interruption. It commits Steam's installation record only after verifying all changed files.
- **Sign-in privacy.** The packaged app disables login-library debug output and releases references to credentials sooner. **Network & privacy** in the footer explains what Steam, proxies, backup locations and issue reports can see.
- **Memory limits.** The scheduler caps simultaneous temporary storage for cyclic moves at 128 MiB per depot. It stops if the plan exceeds its limits. Manifests, downloads and the UI use additional memory.

[Security details](docs/HARDENING.md) · [File changes and recovery](docs/STRUCTURAL.md)

![v0.7.1 demo showing added, removed and renamed files below the progress bars](docs/preview-en.png)

## Language

The app follows the Windows display language at startup. Chinese locales use Simplified Chinese. All other locales use English. Choose **English**, **简体中文** or **System default** in the safety notice or the top bar. Manual choices take effect immediately and persist for the current Windows user in `language-v1.txt`. Switching languages in the notice resets reading progress.

## Game and DLC

The assistant identifies DLC and updates installed content only. Use Steam to install or remove DLC.

**Installed** follows Steam’s local `InstalledDepots` records. **Update available** shows the subset with changed files in the current patch plan. A dash means the plan is unavailable. **Not installed** shows other standalone depots, excluded from downloads and disk estimates. **Other DLC** lists passes, cosmetics and products without separate depots or complete details. These lists do not indicate ownership or unlocks.

The assistant includes bilingual names for known maps. Hover over a title for its alternative name. Local scans read ARK product metadata from Steam’s `appcache/appinfo.vdf` without signing in. After you authorize an update, Steam product info can supply missing names. New entries may show a numeric ID until Steam publishes or refreshes the metadata. Select **Scan again** after Steam refreshes its cache.

## Can I use it for this update?

You need an existing Steam installation of ARK on the **public branch** and a Steam account with access to the installed content. Steam must have queued the update and saved both sets of file manifests and the patch metadata locally.

The assistant supports verified additions, removals and renames within installed depots. Use Steam for first installs and ownership conflicts. A Steam library on a different drive is supported. If you see **Redirected installation path**, go to **Steam → Settings → Storage**, select ARK and choose **Move**. Move the game to a library without redirects, then scan again. If Steam changes the target build or the assistant can't verify the manifests or account access, it stops.

## Get started

If an older version stopped during writing, verify the game files through Steam before switching versions.

Before running the app, open PowerShell in the download folder and compare the result of this command with `SHA256SUMS.txt` on the release page.

```powershell
Get-FileHash .\ARK-Update-Assistant-v0.7.1-win-x64.zip -Algorithm SHA256
```

### Try the demo

1. Extract the ZIP and run `ARK-Update-Assistant.exe`. No Node.js installation is required. Keep the console open while you use the local page in your default browser.
2. Read the safety notice and scroll to the bottom. Click **I understand** to dismiss it for this session or **Don’t show again** to save that preference. Reopen **Safety notice** in the footer to change it later.
3. Select **Try demo** → **Preview QR screen** → **Simulate approval**. Simulate a backup or select Skip, then click **Confirm update**. You can try pausing and resuming without signing in, downloading game data or changing game files. Select **Exit demo** when you're done.

## Mod storage

Close ARK and select **Mod storage → Check mods** below the DLC list. This read-only check works without Steam sign-in and leaves mods untouched.

![Mod storage with demo data](docs/mod-health-en.png)

- **Low space** — Compare free space on the game and system drives. Check temporary files, patch caches and Steam staging. The assistant records free space before and after the last successful update. Other disk activity affects that difference.
- **Failed installs** — Compare folders with index entries. An unfinished update may explain a size mismatch. Back up saves before troubleshooting and avoid deleting mod folders, indexes or recovery caches.
- **Slow downloads** — Check connection errors, timeouts and space warnings in the last 256 KiB of each of up to eight recent CurseForge logs. A request may generate multiple lines. Older entries may be unrelated to the current issue.

Select [Having trouble?](docs/mod-help-en.png) for troubleshooting tips. **Export report** saves a local JSON file with the assistant version, timestamps and aggregate statistics. The assistant never uploads it. Review the file before sharing.

## Save backups and live terminal

- Close ARK and select **Back up saves → Back up now** at any time, even without a pending update or Steam sign-in. Choose a local folder outside the game directory. The assistant remembers the last successful location.
- Each backup gets a new `ARK-Saves-<timestamp>-<id>` folder. It preserves `ShooterGame\Saved`, including worlds, characters, tribes, transfers, mod saves and settings. Top-level caches, temporary files, logs and crash reports are skipped. Keep these files private. The assistant compares SHA-256 hashes and writes a `backup.json` manifest. This verifies the copy but cannot tell whether the original save loads in ARK.
- **Live terminal** opens a read-only tab showing the latest 80 file events, stage, progress and speed. Closing this tab leaves the update running. Keep the main application open.

[Backup prompt](docs/backup.png) · [Live terminal](docs/terminal.png)

## Update your game

1. **Close the game and back up your saves.** In Steam, open Downloads, let Steam attempt the ARK update, then pause it. This gives Steam a chance to write the update metadata.
2. **Exit Steam completely.** In the assistant, click **Scan again**. If it shows no pending update, that describes the local records. Check Steam Downloads again if you expected a patch.
3. **Review the plan.** Check the current and target builds, the affected maps, and **Space to reserve** on the game drive. If the plan is incomplete, refresh it through Steam or let Steam finish the update.
4. **Sign in to prepare.** Choose a sign-in method or use saved authorization. The assistant waits for your decision after sign-in.
5. **Back up or explicitly skip.** Normal updates leave saves untouched, but we recommend a backup. Wait for verification or select Skip. Click **Confirm update** to check the remote manifests and begin the update. A failed backup will never trigger a download.
6. **Keep the console open and the computer powered on.** You can use **Pause download** and **Resume download** during the download phase. Once writing begins, you can't pause or cancel. Keep Steam and ARK closed until you see **Update complete**.

### How much space do I need?

A small download can change a large archive. The assistant compares the old and new manifests, leaves matching chunks in place, moves reusable chunks locally and downloads missing chunks. It orders writes so that a move doesn't destroy data needed by a later step. After writing, it checks the updated files against the expected hashes before updating Steam's installation records.

| Panel value | How to read it |
| --- | --- |
| Recommended free space | Uncompressed chunk cache, file growth, new file assembly, delta marker backups and a 2 GiB safety margin. Allow extra space for save backups on the same drive. |
| Download | Compressed bytes from the manifests. Progress includes verified chunks reused from cache, so actual network traffic can be lower. |
| Write and verify | Bytes processed on disk. You don't need that much additional free space. |

The assistant stores cached chunks, recovery markers and copies of Steam's installation and patch metadata under `steamapps/.ark-update-assistant/2399830/` in the game library. It removes the downloaded chunks after success. These recovery files are separate from your optional save backups and cannot restore the entire game. Use only trusted local Steam libraries. The assistant does not independently verify manifest signatures.

## Sign-in and privacy

The assistant detects whether Steam is running and whether a user is active. It obtains its own authorization from Steam without extracting the desktop client's credentials. The interface listens on a random port on `127.0.0.1`. Game files are processed locally. Sign-in and downloads connect to Steam and its content servers. The assistant does not send tokens, saves or logs to the developer.

| Control | What to do |
| --- | --- |
| **QR sign-in** | Scan with the Steam mobile app. Check the device and location before approving. Cancel any unexpected sign-in request. |
| **Account and password** | Switch to the assistant's console. Enter your Steam account name and password, pressing Enter after each. Input stays hidden. Follow Steam's verification prompts. Steam may still require a phone or email code. Press Ctrl+C during credential entry to cancel. |
| **Remember sign-in** | Optional and off by default. On a personal PC, this lets the assistant try the previous account when you authorize sign-in again. |
| **Forget sign-in** | Remove the local authorization before switching accounts. This does not revoke the session on Steam's servers. |

The assistant does not store your account name, password or verification codes. If you opt in, it protects the refresh token using [Windows DPAPI](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.protecteddata.protect) for the current Windows user. If encryption fails, it won't save a plaintext copy. Other programs running as the same Windows user may be able to use that authorization. Avoid saving it on a shared PC.

The assistant keeps `session-v1.dpapi` (saved authorization), `notice-v1.dismissed` (notice preference), `backup-folder-v1.txt` (last successful backup folder) and `network-v1.json` (network settings) under `%LOCALAPPDATA%\ARK-Update-Assistant\`. An expired or revoked session may require signing in again. Never share the local console URL, a login QR code, verification codes or session files.

## Network settings

Use the gear icon in the status bar while no task is running. Settings apply to this assistant's sign-in, manifest requests and downloads. They leave Windows and Steam settings unchanged.

| Mode | Behavior |
| --- | --- |
| **System** | Uses the current Windows user's PAC script or enabled manual proxy and common bypass rules. If neither is configured, checks `HTTPS_PROXY`, then `HTTP_PROXY`, with `NO_PROXY` support. Otherwise connects directly. |
| **Direct** | Ignores application proxy settings. VPNs and system routing may still apply. |
| **Manual** | Enter a trusted HTTP or HTTPS proxy, such as `http://127.0.0.1:7890`, using your actual port. Authenticated proxies, SOCKS and WPAD-only discovery are unsupported. |

A proxy may see connection destinations. If proxy setup fails, check the address and port. The assistant won't silently switch to a direct connection.

## If graphics or controls reset

The patcher blocks writes to `ShooterGame\Saved`. Backups copy settings out of that folder and never restore them automatically. A change seen after the game starts needs separate investigation.

Close ARK and save a separate copy of `ShooterGame\Saved\Config\Windows`. Compare `GameUserSettings.ini` (graphics) and `Input.ini` (controls) with the same files in your pre-update backup. If you can reproduce the change, compare file hashes or modification times before patching, after patching but before launching ARK, and after the first game session. Keep full configuration files and saves private.

## Recovery and troubleshooting

| Symptom | Next step |
| --- | --- |
| Download stopped | Retry the same plan. The assistant checks cached chunks before reusing them. Temporary network and server errors can trigger up to five attempts per chunk across download servers. |
| Writing was interrupted | Keep Steam and ARK closed. Reopen the assistant, scan again and choose **Recover update** if offered. If the manifests changed or recovery fails, use Steam to verify the game files. A fresh download may be necessary. |
| HTTP 304 | The response has no file body. A missing chunk cannot be recovered from that response alone. Retry and report the failure if it persists. |
| HTTP 401 or 403 | Check that the signed-in account has access to the game and affected DLC in Steam. On a 403, the assistant requests content authorization once if it hasn't already done so for that server. It stops on another refusal. |
| HTTP 429 | Wait before trying again. The service is rate-limiting requests. |

Choose **Report a problem** or **Report this error** to review the version, update stage and error code before opening a [public GitHub issue](https://github.com/Sylvanysc/ARK-Update-Assistant/issues/new). You decide whether to submit it. Keep the `HTTP` or `Steam EResult` prefix. Omit raw logs, account details, local paths and authentication data.

## Run from source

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
node tools/provenance.js dist/v0.7.1
```

The build and packaging steps download the matching Node.js license, check the executable in a temporary directory and write the release files to `dist/v0.7.1`.

## Credits and license

The in-place chunk scheduler, parts of the test suite and packaging approach are based on [Swintec/steam-inplace-patcher](https://github.com/Swintec/steam-inplace-patcher/tree/439986247c3f7c89ec3f74922bc728c162c89224). This project uses the [ISC license](LICENSE). Release archives include notices for Node.js and runtime dependencies.

This independent community project is unaffiliated with Valve, Steam or Studio Wildcard. Use it only for games and DLC you are authorized to access.
