//! Close-button behavior: a per-machine local preference, deliberately kept
//! out of the synced `Config` (the tray-vs-exit choice is device-specific,
//! e.g. a laptop may prefer a real exit while a desktop stays in the tray).
//!
//! Stored as a one-field TOML file under the config dir. Absence (or an
//! unreadable file) means "not chosen yet", which routes the first close
//! request to the frontend dialog (see the `close://prompt` event).

use std::{fs, path::Path, sync::LazyLock as Lazy};

use config_file2::{LoadConfigFile, Storable, StoreConfigFile};
use log::warn;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::{db::CONFIG_DIR, error::Result};

/// What a main-window close request does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub enum CloseBehavior {
    /// Hide the window and keep running in the tray.
    MinimizeToTray,
    /// Exit via the sync-on-exit path (same as the tray "Quit" item).
    Exit,
}

#[derive(Debug, Serialize, Deserialize)]
struct CloseBehaviorFile {
    behavior: CloseBehavior,
}

static CLOSE_BEHAVIOR_PATH: Lazy<std::path::PathBuf> =
    Lazy::new(|| CONFIG_DIR.join("close_behavior.toml"));

impl Storable for CloseBehaviorFile {
    fn path(&self) -> impl AsRef<Path> {
        CLOSE_BEHAVIOR_PATH.as_path()
    }
}

/// Load the stored preference. `None` when never chosen or the file is
/// unreadable — both mean "ask again on the next close".
pub fn load() -> Option<CloseBehavior> {
    load_at(CLOSE_BEHAVIOR_PATH.as_path())
}

/// Persist the preference (atomic temp-file rename, same as `Config`).
/// `None` resets to "ask on close" by deleting the file.
pub fn store(behavior: Option<CloseBehavior>) -> Result<()> {
    store_at(CLOSE_BEHAVIOR_PATH.as_path(), behavior)
}

fn load_at(path: &Path) -> Option<CloseBehavior> {
    match CloseBehaviorFile::load(path) {
        Ok(Some(f)) => Some(f.behavior),
        Ok(None) => None,
        Err(e) => {
            warn!("invalid close_behavior.toml, treating as unchosen: {e}");
            None
        },
    }
}

fn store_at(path: &Path, behavior: Option<CloseBehavior>) -> Result<()> {
    let Some(behavior) = behavior else {
        // Reset to "ask on close": delete the file. ENOENT is fine — the
        // "ask" state is already in effect.
        if let Err(e) = fs::remove_file(path)
            && e.kind() != std::io::ErrorKind::NotFound
        {
            return Err(e.into());
        }
        return Ok(());
    };
    Ok(
        StoreConfigFile::store_opts(&CloseBehaviorFile { behavior }, path)
            .pretty(false)
            .execute()?,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_path() -> std::path::PathBuf {
        // config_file2 infers the format from the extension — keep `.toml`.
        std::env::temp_dir().join(format!(
            "gm_close_behavior_test_{}.toml",
            std::process::id()
        ))
    }

    // Round-trip, the None-reset, and corrupt-file fallback: the whole
    // surface of this module, and the corrupt case is the one a real bug
    // would hide in.
    #[test]
    fn store_and_load_roundtrip() {
        let path = temp_path();
        assert_eq!(load_at(&path), None);

        store_at(&path, Some(CloseBehavior::Exit)).unwrap();
        assert_eq!(load_at(&path), Some(CloseBehavior::Exit));

        store_at(&path, Some(CloseBehavior::MinimizeToTray)).unwrap();
        assert_eq!(load_at(&path), Some(CloseBehavior::MinimizeToTray));

        // Reset deletes the file: back to "not chosen".
        store_at(&path, None).unwrap();
        assert_eq!(load_at(&path), None);
        // Resetting again (file already gone) is not an error.
        store_at(&path, None).unwrap();

        // A corrupt file must not break the close flow: treated as unchosen.
        fs::write(&path, "not valid toml").unwrap();
        assert_eq!(load_at(&path), None);
        let _ = fs::remove_file(&path);
    }
}
