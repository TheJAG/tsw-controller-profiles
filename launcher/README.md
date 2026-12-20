# TSW Launcher

One double-click on the gaming PC: it brings the controller profiles from this repo into the TSW Controller App's config folder, then starts the TSW Controller App, TSW Route Guides (`serve --lan`) and Train Sim World. Download only: the repo is public, so it needs no sign-in, no token and no Git.

## Install

In a PowerShell window on the gaming PC:

```powershell
mkdir C:\Games\TSW\launcher; cd C:\Games\TSW\launcher
curl.exe -LO https://raw.githubusercontent.com/TheJAG/tsw-controller-profiles/main/launcher/TSW-Launcher.cmd
curl.exe -LO https://raw.githubusercontent.com/TheJAG/tsw-controller-profiles/main/launcher/TSW-Launcher.ps1
```

Double-click `TSW-Launcher.cmd`. For a desktop icon: right-click it → Send to → Desktop (create shortcut). To update the launcher, run the two `curl.exe` lines again; the settings file is kept.

## What a run does

1. **Sync** into `%APPDATA%\tswcontrollerapp\config`:
   - `profiles\*.json` becomes an exact copy of the repo's `profiles` folder. A profile that is not in the repo is moved to `removed-profiles\<date>` next to the launcher, not deleted. Subfolders are left alone.
   - `sdl_mappings\*.json` are added and updated; nothing is removed.
   - `calibration\*.json` is placed only when the file does not exist yet.
   - `program.json` is never touched.
   - Only changed files are downloaded, and each download is checked against the repo before it replaces a file. When GitHub cannot be reached, the sync is skipped and the programs start with what is on the PC.
2. **TSW Controller App**, started unless it is running.
3. **TSW Route Guides** with `serve --lan`, started unless it is running. When it is running without `serve` (the overlay), the launcher says so and leaves it.
4. **Train Sim World** through Steam with `-HTTPAPI`, started unless it is running.

5. **The window stays open while you play.** Closing it (the X, Ctrl+C, or Enter in the window) asks the TSW Controller App and TSW Route Guides to quit, with the same close request the X of their own window sends, never by force. Train Sim World is left running.

Quitting TSW Route Guides this way (`quitRouteGuidesOnClose`) needs a Route Guides release that treats a close request as Quit. An older release only loses its icon beside the clock and keeps serving, and then has to be ended from Task Manager; with such a release, set `quitRouteGuidesOnClose` to `false` and quit Route Guides from its icon.

`launcher.log` holds the last run. With both `quit...OnClose` settings `false` the window closes by itself after three seconds, or waits for Enter when there was a warning.

## Settings

`launcher-settings.json` is written next to the launcher on the first run. Backslashes are doubled in JSON (`C:\\Games\\...`).

| Setting | Default | |
|---|---|---|
| `controllerApp` | `C:\Games\TSW\tswcontrollerapp\tsw-controller-app.exe` | |
| `controllerAppArgs` | empty | |
| `routeGuides` | `C:\Games\TSW\TSWRouteGuides\TSWRouteGuides.exe` | |
| `routeGuidesArgs` | `serve --lan` | add `--port 9000` here for another port |
| `configDir` | empty | empty = `%APPDATA%\tswcontrollerapp\config` |
| `steamAppId` | `4678800` | Train Sim World 7 |
| `tswArgs` | `-HTTPAPI` | |
| `tswProcess` | `TrainSimWorld` | the game's process name, to see that it is running |
| `quitControllerAppOnClose` | `true` | closing the launcher window quits the TSW Controller App |
| `quitRouteGuidesOnClose` | `true` | closing the launcher window quits TSW Route Guides, see above; a settings file from an earlier version gets both defaults |
| `repo`, `branch` | `TheJAG/tsw-controller-profiles`, `main` | |

## Switches

`TSW-Launcher.cmd -SyncOnly` syncs and starts nothing, `-NoSync` starts the programs without syncing, `-DryRun` shows what a run would do and changes nothing, `-NoPause` never waits: the window closes at once and quits nothing.

## Notes

- GitHub allows 60 unsigned requests an hour from one address; a run uses five.
- A push takes about a minute to show up: GitHub answers with the previous commit until then. The run prints the commit it synced to.
- The first `serve --lan` makes Windows Firewall ask once whether to allow TSW Route Guides on the network.
- Tested on the VM against a scratch config folder (first sync, exact copy, calibration kept, unreachable repo) and with stand-in programs. Starting the real three programs is first tested on the gaming PC.
- Closing the window was tested on the VM with the real TSW Controller App in a classic console window (the app quit within a second, also on Enter). Not tested in Windows Terminal, where closing the tab should send the same event.
