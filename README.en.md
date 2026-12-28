# ARK Update Assistant

[简体中文](README.md) · **English**　|　ARK: Survival Ascended on Steam · Windows x64

**[Download v0.9.3 for Windows x64](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/download/v0.9.3/ARK-Update-Assistant-v0.9.3-win-x64.zip)** · [Release notes and SHA-256 checksums](https://github.com/Sylvanysc/ARK-Update-Assistant/releases/tag/v0.9.3)

> [!IMPORTANT]
> **Upgrade to v0.9.3 before your next patch, especially if a Steam update was interrupted.** Stop using v0.9.0 and v0.9.1 because they can download duplicate data and overestimate disk space. If the assistant is already writing files or committing an update, let it finish before closing it.

Why does Steam need so much free space for a small download? Even a small patch can require room to rebuild a large game archive. ARK Update Assistant reuses data already on disk, downloads missing chunks and writes them back to existing files in place.

**Upgrading from an older version?** Finish any active update and exit the old assistant. Extract the entire ZIP to a new folder and run `ARK-Update-Assistant.exe`. In v0.9.0 or later, select **Check for updates** next to the download count. For v0.8.2 or earlier, download the ZIP manually.

![v0.9.0 desktop window with Scorched Earth and simulated installation data, shown in Chinese](docs/desktop-full.png)

> [!WARNING]
> **Back up your saves first.** The assistant patches files in place without a complete rollback copy. Interruptions may require a Steam repair or a fresh download. We tested simulated downloads, patches and recovery in v0.9.3. A complete live patch has yet to be tested end to end.

## What’s new in v0.9.3

- **Smaller downloads and less temporary storage.** When resuming a Steam update, the assistant checks the expected locations of missing chunks first. If the beginning of a staged file is damaged, it also samples the middle and end to locate shifted data.
- **More complete repairs.** When Steam reports missing or corrupt files, the assistant also checks for damage in other files whose sizes still match. This can take longer on the first scan. Routine updates still check only the files and ranges involved in the patch.
- **Fallback copies before writing.** If a source chunk fails verification, the assistant looks for a valid copy in the same depot before starting the write. This reduces interruptions during patching.
- **Faster transfers and writes.** The assistant adjusts request batches to Steam’s response time. Independent downloads ramp up sooner on stable connections. During consecutive writes, the assistant reads and verifies the next batch in parallel. Speeds depend on the network and disk.

**Seeing ARK-3304 in Steam client mode?** Stay signed in to Steam, pause ARK in Steam Downloads and keep the cache. Select **Rescan and resume** in the assistant, then confirm your backup choice. If this keeps happening, switch to independent downloads and exit Steam when prompted.

[Test results for v0.9.3 (Chinese)](docs/TEST-v0.9.3.md)

![Mini mode with simulated progress and speed, shown in Chinese](docs/desktop-mini.png)

### If a Steam update stopped halfway

1. Back up your saves, close ARK, pause its Steam download and wait for disk activity to stop. Rescan in the assistant. Leave the Steam staging folder and installation record intact.
2. If prompted, fully exit Steam and use independent mode to check the public build. When the queued target matches, the assistant can reuse verified chunks from Steam staging. The initial estimate may exceed the actual download.
3. Select Prepare update to check affected files. The assistant plans replacements for missing files and keeps damaged files in place until confirmation. Review the repair list and space estimate. Save any local edits separately. Unexplained damage may require a wider check. Return to Steam if it is still writing, the target changes or the manifest cannot be verified.

## Independent download settings

Steam manages its own connections in client mode. The proxy, concurrency and server settings below apply to independent downloads.

- **Concurrency** · Choose Auto, a preset or a positive custom value in Network settings. The fixed limit of 16 is gone. Auto adapts to throughput and retries. Low memory and queued disk writes can reduce active downloads.
- **Multiple servers and persistent connections** · The assistant distributes chunks by server speed and load, reuses HTTPS connections and proxy tunnels, and overlaps downloads with cache writes. It checks all required chunks before modifying game files.
- **Split routing** · Downloads follow your selected route by default. If sign-in works through a proxy but downloads are slow, try **Direct connection for game chunks only** in Network settings. Sign-in and manifests keep their existing route. Steam download servers can see your direct IP. Clear the checkbox if that route fails.
- **Download progress** · Speed uses the last 10 seconds of verified network data, excluding local cache hits. The ETA covers downloads only.

## How updates work

The independent downloader adjusts concurrency to available RAM and chunk sizes. Steam controls its own connections in client mode. The assistant retries damaged chunks before writing. During patching, it allocates temporary buffers on demand. With ample memory it uses a quarter of the amount above 2 GiB. Under pressure it can keep a smaller buffer in RAM, and at 384 MiB available or less it stores new cycle buffers on disk. Scheduling no longer rejects patches based on operation or dependency counts. Overflow is stored on the game drive and released on close. The disk margin ranges from 256 MiB to 2 GiB depending on patch size. A sudden drop in available RAM may require more temporary space. After an interruption, rescan and resume. Some blocks may need to be downloaded again.

Client mode covers the base game and every installed DLC depot in the selected Steam record. No `.delta` file or separate purchase lookup is needed. Steam authorizes downloads. Missing required content stops the update.

Independent downloads request both manifests online first. If the previous manifest is unavailable, only a cache match for the installed depot, manifest ID and total size is considered. A local source alone cannot authorize removals or renames. If the old manifest remains unavailable, select **Fallback · Steam pre-download**, let Steam prepare the update, pause it, exit Steam and rescan.

In independent mode, when a directory is empty, has no eligible HTTPS entries or temporarily fails, the assistant tries other Steam cells. A signed-in client can also use the Steam session directory after Web API timeouts. Network check and Activity show raw totals, rejection counts and candidate counts without server addresses. Candidate counts do not guarantee downloads.

Network settings → Direct → Allow HTTP fallback for chunks is off by default. Only when HTTPS data nodes fail, the assistant can fetch encrypted chunks without tokens from Steam domains and verify length and hash before caching. HTTP exposes request paths and allows interference. Sign-in and manifests never downgrade. This option alone cannot fix ARK-3102 during manifest retrieval.

## First update

1. **Extract and run.** Download the ZIP above, extract it and run `ARK-Update-Assistant.exe`. No Node.js installation is required. Read the safety notice in the desktop window and scroll to the bottom. The app follows your Windows language by default. Use the top-right selector to switch.
2. **Stay signed in to Steam.** Save progress in other games, close ARK and pause any ARK download. If data is already staged, follow the prompts to check the target build.
3. **Review the plan.** Use **Choose game folder** if necessary. Check the build and installed DLC, then click **Prepare update**. Switch to independent downloads for an online check if the local cache appears outdated.
4. **Check space and back up.** Review the target build and recommended free space. Click **Back up and confirm update**. Choose a folder outside the game on first use. After verification, downloads start automatically. With a separate backup, you may skip and select **Confirm update**.
5. **Wait for completion.** After verifying downloaded chunks, the assistant asks Steam to exit normally and rechecks the installation before writing. Keep the computer powered and the assistant running. Reopen Steam after **Update complete** appears.

The desktop window uses the installed WebView2 Runtime. Window components are extracted to your local user profile on first launch. Select Mini mode to pin progress on top and pause or resume downloads. Press Esc or expand to return. The panel expands when confirmation is required or an error occurs.

If the desktop window fails to start, the default browser opens automatically. Choose Open in browser in the footer to continue the same session, or run ARK-Update-Assistant.exe --browser. Keep the console open in browser mode. If necessary, copy the private local address from the console into your browser. Never share it. Account and password sign-in uses the console.

![v0.7.2 example of the fallback workflow. Online mode skips the delta file check.](docs/guide-en-ready.png)

<details>
<summary>Try the demo and preview the backup prompt</summary>

Select **Try demo → Preview QR screen → Simulate approval → Simulate backup → Confirm update**. The demo does not sign in to Steam, download a patch or change game files. Open **Live terminal** to see filenames and transfer speed.

<img src="docs/guide-en-backup.png" width="486" alt="A verified demo backup awaiting update confirmation">

</details>

<details>
<summary>Verify the download and your save backup</summary>

This build uses a temporary self-signed certificate. Windows may show an unknown publisher. Do not install the certificate or disable security protections. Run this command in PowerShell from the download folder and compare the result with `SHA256SUMS.txt` on the release page. If they differ, do not run the file.

```powershell
Get-FileHash .\ARK-Update-Assistant-v0.9.3-win-x64.zip -Algorithm SHA256
```

You can also close ARK and use **Manage saves → Back up now** without signing in. Each backup creates a separate `ARK-Saves-<timestamp>-<id>` folder with maps, characters, tribes, transfers, mod saves and settings from `ShooterGame\Saved`. Top-level caches, temporary files, logs and crash reports are skipped. The assistant checks SHA-256 hashes and records them in `backup.json`. This verifies that the copy matches its source. It cannot tell whether the original save loads in ARK.

### Restore external saves and customize the dashboard

Close ARK, open **Manage saves → Choose saves** and select one extracted assistant snapshot, `Saved`, `SavedArksLocal` or a `*_WP` folder with its matching world file. Review the paths, replacement count and space estimate, then select **Restore now**. Matching saves are replaced. Other files and local settings stay in place. Only use trusted backups. The assistant checks listed save hashes for its snapshots. Manual copies have no original checksums. Mod and game compatibility cannot be guaranteed.

The merged Saved folder needs staging space. The original stays in `ShooterGame/ARK-Before-Restore-<id>`. Selecting that folder merges older saves without removing newer additions. If power fails during the switch and Saved is absent, preserve both copies and rename the original folder back to Saved with ARK closed.

The top menu offers The Island, Scorched Earth and Custom. Custom colors and an optional PNG, JPG or WebP image up to 12 MiB are stored locally.

</details>

## Troubleshooting

**If your connection works, update as usual.** Network check only queries public Steam directories when clicked. It does not sign in, test bandwidth or change your proxy. Successful checks do not guarantee authorization or downloads.

| What happened | What to do |
| --- | --- |
| ARK is missing or several copies were found | Click **Choose game folder**. Select a detected install or browse to the game folder under `steamapps\common`. This choice lasts for one session. Libraries on separate drives are supported. Symlinks and redirected folders are unsupported. |
| Steam shows an update but the assistant does not | Refresh Steam Downloads or switch to **Fallback · Independent download** to check online. Use Steam for first installs, private branches and file ownership conflicts. |
| `ARK-3301 / 3302 / 3306` | Check the Steam session, local manifests and Downloads. Try independent downloads if the client cannot supply required data. |
| `ARK-3304` | Keep the cache, stay signed in to Steam and select **Rescan and resume**. If retries fail, check Steam Downloads or switch to independent mode. |
| `ARK-3303 / 3305` | Check for changed records, staged files or a Steam client that has not exited. Rescan once Steam has stopped writing. |
| `ARK-3307 / 3308` | For 3307, leave Steam closed and switch to independent downloads for repair data. For 3308, verify the installation in Steam because the recovery plan no longer matches. |
| `ARK-1109` · 54 or 566 | Close ARK and scan in client mode first. If still blocked, back up saves, check free space, then right-click ARK in Steam → Properties → Installed Files → Verify integrity of game files. Wait for repairs and rescan. Leave StateFlags intact. |
| `ARK-1109` · 1044 or 1046 | Pause the ARK update in Steam and wait for disk activity to finish. For 1556 or 1558 in independent mode, keep the update paused and exit Steam completely. If data is already staged, follow the prompts to check the target build. |
| `ARK-1002` or `ARK-4001` | If ArkAscended.exe is missing or an original file fails verification, open **Check installation**. Check free space and quarantine history, then verify files in Steam. This can start a download. Avoid replacing the executable. |
| Sign-in timeout or `NET_ACCESS` | Check mobile approval, network or firewall rules as indicated. You can sign in to desktop Steam and switch to client mode. A successful network test cannot guarantee sign-in. |
| Slow client downloads | Outstanding chunks count requests submitted to Steam and awaiting verification. Check Steam region and bandwidth settings. During downloads you can cancel, wait for the task to stop, switch to independent mode and exit Steam. Never interrupt writes. |
| Low space or `ARK-2001` | **Manage cache** previews space you can reclaim. Confirm to remove verified chunks from completed patches. Active tasks, recovery data, backups and unknown files are preserved. Allow extra space if your save backup goes on the game drive. |
| Sign-in fails with `ARK-3001` or `3002` | `3001` is a general sign-in failure. `3002` indicates a sign-in directory issue. Check Steam security prompts. Use **Network check** to inspect both directories. If you do not use a proxy, try Direct from the status bar gear or a mobile hotspot. |
| No HTTPS servers or interrupted download | `3102` means no eligible servers. `3103` indicates an invalid directory response. Try another trusted connection and rescan the same plan to reuse verified chunks. |
| HTTP 403 | `3101` indicates a denied chunk request and `3104` a denied manifest request. Check game and map access in Steam. Avoid repeated sign-ins. Use Steam if the issue persists. |
| `ARK-3105` | Steam could not provide the depot key. Check your connection and game or DLC access for the current account, then scan again later. Never share keys or login details. |
| Manifest mismatch | Check **Compare manifests** and **Activity**. Retry later for 3201. For 3202–3204, check online again or repeat preparation in fallback mode. For 3205 or 3206, verify files in Steam. For 3207, check access to the old manifest or switch to fallback mode. |
| Writing was interrupted | Leave Steam and ARK closed. Reopen the same assistant version, rescan and select **Recover update** if available. If manifests changed, recovery fails or a previous version stopped writing mid-update, verify the game files through Steam. |
| Browser tab closed | Type `R` in the console and press Enter to reopen it. Use `S` for status or `Q` to quit when idle. Shortcuts pause during sign-in. |
| Mods download slowly or run out of space | Close ARK and select **Mod storage → Check mods**. Compare free space on both drives, unfinished downloads and recent logs. The check is read-only. [View troubleshooting tips](docs/mod-help-en.png) |
| Graphics or controls changed | The patcher blocks writes to `ShooterGame\Saved`. Close ARK, copy `Saved\Config\Windows` elsewhere and compare `GameUserSettings.ini` and `Input.ini` with the backup. |

## Sign-in and privacy

- **Resume data** The assistant stores local file and chunk verification records in `%LOCALAPPDATA%\ARK-Update-Assistant\resume-v1`. It checks files again if the records are unavailable.

- **Steam authorization.** The dashboard runs on `127.0.0.1`. Client mode uses Steam for downloads. Only independent mode requires a separate sign-in. The assistant does not extract credentials from Steam. Sign-in and downloads require Steam connections. Passwords and verification codes are never saved. Cancel if the device or location on your phone looks wrong.
- **Remember sign-in.** Authorization is not saved by default. If enabled, the assistant encrypts its refresh token with Windows DPAPI for the current user. Use this on personal computers only. Forgetting the login deletes the local copy. The server session may remain active.
- **Total downloads.** The assistant reads public download counts and stable release information from GitHub. It sends no update results or device identifiers. GitHub may see your IP address. The total includes Windows x64 ZIP downloads across all public releases and previews. Repeat downloads can count. The total cannot measure unique users or successful updates. The [public snapshot](https://github.com/Sylvanysc/ARK-Update-Assistant/blob/stats/downloads.json) refreshes periodically. Offline users see the last known count. An outage does not block updates.
- **Upgrading from older versions.** Finish active tasks, exit the app and extract the new ZIP to a fresh folder. Older copies do not update automatically.

## Support and feedback

This project is still in development. Your experience helps me decide what to fix next. If the assistant helped you, I’d love to hear how it went. You can also star the project on GitHub.

- **QQ group `1137902602`** for usage questions and sharing your experience.
- **[GitHub Issues](https://github.com/Sylvanysc/ARK-Update-Assistant/issues/new)** for reproducible bugs. Select **Report a problem** in the footer to preview the details before opening GitHub. Include the version, steps, update stage and exact error code, including the `HTTP` or `Steam EResult` prefix.

Keep sign-in QR codes, verification codes, tokens, console links, saves, full configuration files and raw logs private.

## Technical reference

[Write protection and manifest checks (Chinese)](docs/HARDENING.md) · [File changes and recovery (Chinese)](docs/STRUCTURAL.md) · [v0.9.3 release notes](docs/RELEASE.md)

<details>
<summary>Disk space, file handling and local data</summary>

- The reserve covers the uncompressed new cache, file growth, recovery copies, new file assembly, temporary block storage, delta marker backups and a safety margin. Recovery accounts for growth already allocated. Progress includes reused chunks, so actual network traffic can be lower.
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

Close the assistant before building. The build requires Windows SDK SignTool and curl. UI tests use Edge or Chrome. Set `BROWSER_EXE` to override the browser path. The commands below generate a temporary self-signed certificate and delete its private key after signing. Omit `--local-test-sign` for an unsigned build. Building the desktop host requires .NET Framework 4.x csc.exe. The build downloads and verifies a pinned WebView2 SDK from NuGet. Native tests require the WebView2 Runtime.

```powershell
npm run audit:deps
node tools/ui-test.js --local
node tools/panel.js --test
node tools/panel-test.js
node tools/build.js --versioned --local-test-sign
.\tools\package.ps1 -Versioned
node tools/provenance.js dist/v0.9.3
```

The build and packaging steps download the matching Node.js license, check the executable in a temporary directory and write the release files to `dist/v0.9.3`.

</details>

## Credits and license

The in-place chunk scheduler, parts of the test suite and packaging approach are based on [Swintec/steam-inplace-patcher](https://github.com/Swintec/steam-inplace-patcher/tree/439986247c3f7c89ec3f74922bc728c162c89224). This project uses the [ISC license](LICENSE). Release archives include notices for Node.js and runtime dependencies.

This independent community project is unaffiliated with Valve, Steam or Studio Wildcard. Use it only for games and DLC you are authorized to access.
