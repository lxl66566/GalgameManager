# GalgameManager

[简体中文](../README.md) | English

A cross-platform game launcher based on Tauri + SolidJS, designed for managing, playing, tracking, and syncing Galgame.

- Synchronize configurations and saves across devices
  - Currently supports local paths, WebDAV, and S3 as storage backends (if you need other backends, feel free to open an issue)
  - Efficient compression algorithm (squashfs + zstd, adjustable compression level)
  - Support for different paths on different devices via custom variables
  - Flexible save management and restoration
- A powerful plugin system to customize behavior and additional features for different games
- Precise playtime tracking (track only window focus time)
- Logging system (with diff support), daily snapshots to ensure user data safety
- Multi-language / light & dark theme support

## Installation

- **Windows / macOS / Linux**: download the installer for your platform (msi/dmg/deb/rpm/AppImage) from [Releases](https://github.com/lxl66566/GalgameManager/releases).
- **NixOS**:
  - Prebuilt release package via [NUR](https://github.com/lxl66566/NUR) (recommended; GTK/WebKitGTK runtime dependencies are wrapped, just declare and use):
    ```nix
    environment.systemPackages = [ pkgs.nur.repos.lxl66566.galgamemanager ];
    # or via the module
    programs.galgamemanager.enable = true;
    ```
  - Or build master from source with this repo's flake:
    ```bash
    nix run github:lxl66566/GalgameManager
    ```

## Screenshots

![Main Interface](../assets/main.png)
![Game Edit](../assets/edit.png)
![Save Management](../assets/sync.png)
![Plugin Management](../assets/plugin.png)
![Time Statistics](../assets/time.png)

## Changelog

### v1.4.6

- configurable main-window close-button behavior (hide to tray / exit)

### v1.4.5

- Critical fix: Edits in the game edit dialog were silently discarded
- Fix: Switching sidebar navigation reloaded the page on Linux; wrong toast duration on successful config sync

### v1.4.4

- Critical fix: Bar chart on the Statistics page does not display
- Automatically check for updates on startup

### v1.4.3

- UI/UX: Deleting saves no longer requires confirmation; toast appearance fixed; modals are no longer affected by toasts

### v1.4.2

- Improved the experience for users who have not configured cloud storage

### v1.4.1

- Complete backend i18n
- Daily configuration snapshots become a user setting
- [Some bug fixes and UI improvements](https://github.com/lxl66566/GalgameManager/releases/tag/v1.4.1)

### v1.4.0

- New feature: Support importing and launching games from Steam (Windows only)
- The statistics page now supports editing daily playtime
- Fix: Extra files/folders were not deleted when restoring saves
- Fix: Refreshing the page with F5 caused already running games to launch again

### v1.3.3

- New feature: Audio SPEEDUP now supports adjusting the speed multiplier in-game.
- Critical fix: False configuration sync conflicts caused by delayed disk writes.
- Fix: Audio SPEEDUP MMDevAPI backend causing no sound, freezing, etc. in some games[^AudioSpeedHack130].
- Some UI fixes and improvements, plus safeguards against unconventional operations.

[^AudioSpeedHack130]: <https://github.com/lxl66566/AudioSpeedHack/releases/tag/v1.3.0>

### v1.3.2

Various UI optimizations and project management.

### v1.3.1

- Critical fix: Resolved failure in new image downloads.
- Fix & optimization: Fixed a race condition in Config updates that could cause loss of game playtime.
  - Implemented delayed write-back (debounced persistence) to prevent frequent disk writes from frontend reactivity, reducing SSD wear.
- Image download improvements: Added retry logic, concurrency control, and failure caching for 4xx errors.

### v1.3.0

- New feature: Daily playtime tracking + statistical data display + optional color pick from cover image
- Fix: Issues introduced by the virtua virtualization in the previous version—broken drag‑and‑drop game addition prompts, and game cover images being fetched in parallel
- Performance optimization: accelerating first‑screen load time during app launch
- Added detection of abnormal game exits
- Other minor optimizations: prompt when pulling save data on startup, improved log content

### v1.2.0

- New plugin: Wine, improving the user experience of running native GalgameManager on Linux and launching games via wine
  - SPEED UP plugin now supports Wine collaboration (dsound provider only)
- New feature: auto-upload plugin support for limiting the number of archives and configurable cleanup policies
- Precise timing support on Linux: X11 + Wayland (AT-SPI)
- New feature: Users can customize the "Last Played Time" display as absolute or relative time, in Chinese or English
- Unix liveness detection optimization: now uses systemd startup by default, with Cgroup process tracking
- Fix: Image display failure on Unix platforms
- Performance optimization: Grid virtualization in the main interface
- Refactor: Removed most panic paths, supplemented with unit tests

### v1.1.2

- Fix: Games with spaces in the path cannot be launched

### v1.1.1

- Performance optimization: reduced game launch time
- UI optimization: fixed screen flickering when uploading saves
- Notification optimization: automatic uploads when exiting or minimizing will now trigger a system notification indicating the upload result

### v1.1.0

- Transaction rollback mechanism: If the game or a subsequent plugin fails to start, the effects caused by previous plugins (DLLs, registry entries) will be rolled back
- When adding or pasting a path, automatically resolve it into variables
- Input box checks whether a path or variable actually exists, and displays a warning if it does not
- DLL backup to prevent overwriting existing files during extraction
- UI fixes: inconsistent input box sizes, inconsistent gaps, flickering when switching tabs on the first screen, missing speed multiplier value display
- UI improvements: button appearance optimization, automatic line wrapping for overly long variable edits

### v1.0.1

- Fix: Image cannot be displayed when image cache misses
- Fix: Executing relative path command did not start searching from the working directory
- Fix: Plugin input text loses focus
- Fix: Frequent writing to disk when input
- Distinguish between plugin startup failure and game startup failure
- Performance optimization

### v1.0.0

- (Major update) **Plugin system support**: Plugins are a set of predefined features by developers; users can apply plugins to games and modify parameters to customize additional functionalities. Initial plugins:
  - Execute external commands
  - Auto-upload saves
  - Game launch wrapper
  - Locale Emulator
  - Translation tools
  - SPEED UP! (audio acceleration)
  - ZeroInterrupt (non-interrupting voice)
- VNDB image search support
- Customizable transfer timeout (IO timeout) and operation timeout (non-IO timeout)
- Right-click context menu to open game directory
- Fix: Preserve seconds and nanoseconds when changing game duration to prevent auto-upload failure due to precision loss

### v0.1.5

- Critical fix: Configuration sync logic correction
  - Related fixes: duplicate configuration writes on startup, unintended updates to last_updated timestamp
- Fix: Image caching failure
- UI improvement: Treat image loading failures as minor errors
- Sync optimization: Upload support with timeout and retry

### v0.1.4

- Fix: Variable editor unable to input continuously
- Fix: Auto-upload configuration invalid while game is running
- Fix: Show error message when attempting to run a locally non-existent game
- Fix: Remove 0KB local backup file on backup failure

### v0.1.3

- Fix: Logic and interaction when remote configuration does not exist during auto-upload
- Fix: First-time save pull failure on new device
- Fix: Auto-upload configuration not taking effect
- Logging system
- Display file sizes in sync interface
- Automatically convert backslashes when adding games
- Set interval to 0 to disable auto-upload configuration
- UI optimization: scroll bars, disable sidebar dragging
- Interaction improvement: Notify user if configuration upload fails on exit
- Logic optimization: Change snapshot to copy

### v0.1.2

- Fix: Game "playing" status lost after page switch
- Support for more precise playtime tracking (Windows only)
- Default to system language
- Game sorting support

### v0.1.1

- Critical fix: Some games dependent on current directory failed to launch
- Fix: Last played time not auto-updating in frontend
- Fix: Delete local & remote saves when removing a game; add confirmation dialog for game deletion
- Auto-restore window size/position; prevent multiple launches
- Daily automatic configuration backup
- Expanded i18n coverage
- Light/dark theme switching support

### v0.1.0

- Save backup and restoration, upload and download
- Playtime tracking based on start and end times; child process tracking on Windows
- Device variable editing and resolution
- Image downloading and local caching
- Configuration backup with scheduled upload and upload on exit
- Auto-fetch latest configuration on startup with undo support
- Minimize to system tray
- i18n
