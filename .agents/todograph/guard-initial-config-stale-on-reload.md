---
id: guard-initial-config-stale-on-reload
description: initialization_script bakes the startup config; any webview reload re-inits the store from a stale snapshot until refreshConfig lands
status: open
priority: 2
type: task
tags: [frontend, sync]
created_at: 2026-12-08T14:25:32.5136875Z
updated_at: 2026-12-08T14:25:32.5136875Z
---
Tauri initialization_script is a static string baked at window creation, but it runs on every document load. Any webview reload mid-session (F5/ctrl-R, external navigation, WebKitGTK crash-restore) re-creates the TS store from the stale startup snapshot until useConfigInit's refreshConfig IPC corrects it - a stale first paint, and any code reading config before the correction sees wrong values. The sidebar reload trigger was fixed (non-http origins bypass router interception), but other reload causes remain. Candidate: inject only a generation marker/empty object and treat the first paint as pending get_config, or skip __INITIAL_CONFIG__ when the script runs on a later document instance (e.g. via a localStorage boot-count).