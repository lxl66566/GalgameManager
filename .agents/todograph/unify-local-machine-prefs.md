---
id: unify-local-machine-prefs
description: machine-local prefs are scattered (close_behavior.toml, dead minimize_seen); unify into one local prefs file if more appear
status: open
priority: 3
type: task
tags: [rust, config]
created_at: 2026-12-30T16:09:59.4694762Z
updated_at: 2026-12-30T16:09:59.4694762Z
---
close_behavior.toml stores machine-local preferences outside the synced Config. The old minimize_seen marker file is now dead on every installed machine. If a third local pref appears, consolidate them into a single local_prefs file (and clean up leftover marker files on startup).