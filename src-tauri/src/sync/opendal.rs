use std::path::Path;

use chrono::Utc;
use futures::{AsyncWriteExt, TryStreamExt as _};
use log::info;
use opendal::Operator;
use tokio::fs;
use tokio_util::compat::TokioAsyncReadCompatExt;

use crate::{
    archive::ArchiveInfo,
    db::{CONFIG_FILENAME, Config},
    error::{Error, Result},
};

// https://t.me/withabsolutex/2598
// Backends without multipart upload (e.g. plain WebDAV) buffer the whole
// upload in memory before sending, so this "chunk size" doubles as the memory
// cap. 256 MiB is far above a realistic save archive (typically tens of MiB)
// while keeping worst-case memory bounded — with release `panic = "abort"` an
// unbounded buffer turns a huge archive into an OOM crash instead of an error.
const WRITER_MAX_BUFFER_SIZE: usize = 256 * 1024 * 1024;

const WRITER_NORMAL_CHUNK_SIZE: usize = 4 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct LocalOperator(pub Operator);
#[derive(Debug, Clone)]
pub struct WebdavOperator(pub Operator);
#[derive(Debug, Clone)]
pub struct S3Operator(pub Operator);

#[async_trait::async_trait]
impl super::MyOperation for LocalOperator {
    #[inline]
    fn inner(&self) -> &Operator {
        &self.0
    }

    #[inline]
    fn chunkable(&self) -> bool {
        true
    }

    // opendal Fs lister Entry does not implement content_length, so we need to get
    // file size by ourselves
    async fn list_archive(&self, game_id: u32) -> Result<Vec<ArchiveInfo>> {
        let path = format!("{game_id}/");
        let mut lister = self.inner().lister_with(&path).recursive(false).await?;
        let mut archives = vec![];
        let d = lister.try_next().await?;
        // empty dir
        if d.is_none() {
            return Ok(archives);
        }
        debug_assert_eq!(d.unwrap().path(), path);
        while let Some(e) = lister.try_next().await? {
            let size = self.inner().stat(e.path()).await?.content_length();
            let mut archive_info = ArchiveInfo::from(e).strip_prefix(&path);
            archive_info.size = size;
            archives.push(archive_info);
        }
        Ok(archives)
    }
}

impl super::MyOperation for WebdavOperator {
    #[inline]
    fn inner(&self) -> &Operator {
        &self.0
    }
}

impl super::MyOperation for S3Operator {
    #[inline]
    fn inner(&self) -> &Operator {
        &self.0
    }
}

#[async_trait::async_trait]
impl super::MyOperation for Operator {
    #[inline]
    fn inner(&self) -> &Operator {
        self
    }

    #[inline]
    fn chunkable(&self) -> bool {
        self.info().capability().write_can_multi()
    }

    async fn list_archive(&self, game_id: u32) -> Result<Vec<ArchiveInfo>> {
        let path = format!("{game_id}/");
        let mut lister = self.lister_with(&path).recursive(false).await?;
        let mut archives = vec![];
        let d = lister.try_next().await?;
        // empty dir
        if d.is_none() {
            return Ok(archives);
        }
        debug_assert_eq!(d.unwrap().path(), path);
        while let Some(e) = lister.try_next().await? {
            let archive_info = ArchiveInfo::from(e).strip_prefix(&path);
            archives.push(archive_info);
        }
        Ok(archives)
    }

    async fn upload_archive(
        &self,
        game_id: u32,
        archive_filename: &str,
        backup_dir: &Path,
    ) -> Result<()> {
        let archive_path = backup_dir.join(game_id.to_string()).join(archive_filename);
        // Fail fast when the backend must buffer the whole upload in memory:
        // anything above the cap could never succeed and would OOM trying.
        if !self.chunkable() {
            let size = fs::metadata(&archive_path).await?.len();
            if size > WRITER_MAX_BUFFER_SIZE as u64 {
                return Err(Error::ArchiveTooLarge {
                    size,
                    limit: WRITER_MAX_BUFFER_SIZE as u64,
                });
            }
        }

        // create game dir first, otherwise the upload will fail 409
        self.create_dir(&format!("{game_id}/")).await?;

        let remote_path = format!("{game_id}/{archive_filename}");
        let uploader = self
            .writer_with(&remote_path)
            .chunk(if self.chunkable() { WRITER_NORMAL_CHUNK_SIZE } else { WRITER_MAX_BUFFER_SIZE })
            .await?;
        let mut writer = uploader.into_futures_async_write();
        let file = fs::File::open(&archive_path).await?;
        futures::io::copy(file.compat(), &mut writer).await?;
        writer.close().await?;
        Ok(())
    }

    async fn delete_archive(&self, game_id: u32, archive_filename: &str) -> Result<()> {
        let remote_path = format!("{game_id}/{archive_filename}");
        let mut deleter = self.deleter().await?;
        deleter.delete(remote_path).await?;
        deleter.close().await?;
        Ok(())
    }

    async fn delete_archive_all(&self, game_id: u32) -> Result<()> {
        let remote_path = format!("{game_id}/");
        self.delete_with(&remote_path).recursive(true).await?;
        Ok(())
    }

    async fn pull_archive(
        &self,
        game_id: u32,
        archive_filename: &str,
        backup_dir: &Path,
    ) -> Result<()> {
        let remote_path = format!("{game_id}/{archive_filename}");
        let downloader = self
            .reader_with(&remote_path)
            .chunk(4 * 1024 * 1024)
            .concurrent(8)
            .await?;
        let archive_dir = backup_dir.join(game_id.to_string());
        fs::create_dir_all(&archive_dir).await?;
        let archive_path = archive_dir.join(archive_filename);
        // Download to a temp file and atomically replace the target: writing
        // the destination directly leaves a truncated archive behind on a
        // network failure, which list_local_archive would happily offer for
        // restore. Same pattern as the dead-URL cache.
        let tmp = tempfile::NamedTempFile::new_in(&archive_dir)?;
        let file = fs::File::from_std(tmp.reopen()?);
        let mut writer = file.compat();
        let copy_res =
            futures::io::copy(downloader.into_futures_async_read(..).await?, &mut writer).await;
        // Drop our duplicate handle before persist renames the file
        // (rename with an open handle is brittle on Windows).
        drop(writer);
        match copy_res {
            Ok(_) => {
                tmp.persist(&archive_path).map_err(|e| e.error)?;
                Ok(())
            },
            Err(e) => {
                // Best-effort cleanup of the partial download.
                let _ = tmp.close();
                Err(e.into())
            },
        }
    }

    async fn rename_archive(
        &self,
        game_id: u32,
        archive_filename: &str,
        new_archive_filename: &str,
    ) -> Result<()> {
        let remote_path = format!("{game_id}/{archive_filename}");
        let new_remote_path = format!("{game_id}/{new_archive_filename}");
        self.rename(&remote_path, &new_remote_path).await?;
        Ok(())
    }

    /// Upload the caller-provided serialized config payload. The caller owns
    /// the snapshot that produced it — see `MyOperation::upload_config`.
    /// Owned `String` because opendal's writer requires `'static` buffers.
    async fn upload_config_inner(&self, filename: &str, config_str: String) -> Result<()> {
        let mut uploader = self
            .writer_with(filename)
            .chunk(if self.chunkable() { WRITER_NORMAL_CHUNK_SIZE } else { WRITER_MAX_BUFFER_SIZE })
            .concurrent(8)
            .await?;
        uploader.write(config_str).await?;
        uploader.close().await?;
        Ok(())
    }

    async fn get_remote_config(&self) -> Result<Option<Config>> {
        let reader = self
            .reader_with(CONFIG_FILENAME)
            .chunk(4 * 1024 * 1024)
            .concurrent(8)
            .await?;

        let buf = match reader.read(..).await {
            Ok(b) => b,
            Err(e) if e.kind() == opendal::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e.into()),
        };
        let mut new_config: Config = toml::from_slice(&buf.to_bytes())?;
        new_config.last_sync = Some(Utc::now());
        Ok(Some(new_config))
    }

    async fn replicate_config(&self) -> Result<()> {
        let to = &format!("config_{}.toml", chrono::Local::now().format("%Y%m%d"));
        info!("replicate config from {CONFIG_FILENAME} to {to}");
        self.copy(CONFIG_FILENAME, to).await?;
        Ok(())
    }
}
