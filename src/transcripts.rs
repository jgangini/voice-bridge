use crate::transcript_format::{DIRECTORY, MAX_BYTES, SCHEMA_VERSION, valid_id};
use anyhow::{Result, ensure};
use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::Value;
use std::{
    io::ErrorKind,
    path::Path,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    time::{SystemTime, UNIX_EPOCH},
};
use tokio::{
    fs::{self, File, OpenOptions},
    io::AsyncWriteExt,
    sync::mpsc,
};

const MAX_TEXT_BYTES: usize = 8 * 1024;
const MAX_METADATA_BYTES: usize = 128;

#[derive(Serialize)]
struct Entry {
    segment_id: u64,
    at_ms: u64,
    timestamp_utc: String,
    direction: &'static str,
    kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    speaker: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    language: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    voice: Option<String>,
}

pub(crate) struct TranscriptLog {
    entries: mpsc::Sender<Entry>,
    next_segment: AtomicU64,
    incomplete: Arc<AtomicBool>,
    #[cfg(test)]
    writer: tokio::task::JoinHandle<()>,
}

impl TranscriptLog {
    pub(crate) async fn start(profile: &Path, id: &str) -> Result<Self> {
        ensure!(valid_id(id), "Invalid meeting transcript ID");
        regular_directory(profile).await?;
        let directory = profile.join(DIRECTORY);
        match fs::create_dir(&directory).await {
            Ok(()) => {}
            Err(error) if error.kind() == ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error.into()),
        }
        regular_directory(&directory).await?;
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        options.mode(0o600);
        let file = options.open(directory.join(format!("{id}.jsonl"))).await?;
        let (entries, receiver) = mpsc::channel(128);
        let incomplete = Arc::new(AtomicBool::new(false));
        let writer_status = incomplete.clone();
        let session_id = id.to_owned();
        let writer = tokio::spawn(async move {
            if write_entries(file, receiver, &session_id).await.is_err() {
                writer_status.store(true, Ordering::Relaxed);
            }
        });
        #[cfg(not(test))]
        drop(writer);
        Ok(Self {
            entries,
            next_segment: AtomicU64::new(1),
            incomplete,
            #[cfg(test)]
            writer,
        })
    }

    pub(crate) fn error(&self) -> Option<&'static str> {
        self.incomplete
            .load(Ordering::Relaxed)
            .then_some("The meeting transcript is incomplete.")
    }

    pub(crate) fn track(&self, outgoing: bool) -> Track<'_> {
        Track {
            log: self,
            direction: if outgoing { "outgoing" } else { "incoming" },
        }
    }
}

async fn regular_directory(path: &Path) -> Result<()> {
    let metadata = fs::symlink_metadata(path).await?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        ensure!(
            metadata.file_attributes() & 0x400 == 0,
            "Meeting transcripts require a regular profile directory"
        );
    }
    ensure!(
        metadata.is_dir(),
        "Meeting transcripts require a regular profile directory"
    );
    Ok(())
}

async fn write_entries(
    mut file: File,
    mut entries: mpsc::Receiver<Entry>,
    session_id: &str,
) -> Result<()> {
    #[derive(Serialize)]
    struct Record<'a> {
        schema_version: u32,
        session_id: &'a str,
        seq: u64,
        #[serde(flatten)]
        entry: Entry,
    }
    let mut size = 0;
    let mut seq = 0;
    while let Some(mut entry) = entries.recv().await {
        entry.timestamp_utc = timestamp_utc(entry.at_ms);
        seq += 1;
        let mut line = serde_json::to_vec(&Record {
            schema_version: SCHEMA_VERSION,
            session_id,
            seq,
            entry,
        })?;
        line.push(b'\n');
        size += line.len() as u64;
        ensure!(
            size <= MAX_BYTES,
            "Meeting transcript reached its size limit"
        );
        file.write_all(&line).await?;
        file.flush().await?;
    }
    Ok(())
}

#[derive(Clone, Copy)]
pub(crate) struct Track<'a> {
    log: &'a TranscriptLog,
    direction: &'static str,
}

impl Track<'_> {
    pub(crate) fn segment(self) -> u64 {
        self.log.next_segment.fetch_add(1, Ordering::Relaxed)
    }

    pub(crate) fn record(
        self,
        segment_id: u64,
        kind: &'static str,
        text: Option<&str>,
        speaker: Option<&str>,
        language: Option<&str>,
        voice: Option<&str>,
    ) {
        let metadata =
            |value: Option<&str>| value.and_then(|value| bounded(value, MAX_METADATA_BYTES));
        let at_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        let entry = Entry {
            segment_id,
            at_ms,
            timestamp_utc: String::new(),
            direction: self.direction,
            kind,
            text: text.and_then(|value| bounded(value, MAX_TEXT_BYTES)),
            speaker: metadata(speaker),
            language: metadata(language),
            voice: metadata(voice),
        };
        if self.log.entries.try_send(entry).is_err() {
            self.log.incomplete.store(true, Ordering::Relaxed);
        }
    }
}

fn timestamp_utc(at_ms: u64) -> String {
    DateTime::<Utc>::from_timestamp_millis(at_ms as i64)
        .unwrap_or(DateTime::<Utc>::UNIX_EPOCH)
        .format("%Y-%m-%d %H:%M:%S")
        .to_string()
}

fn bounded(value: &str, limit: usize) -> Option<String> {
    let value = value.trim();
    (!value.is_empty()).then(|| value[..value.floor_char_boundary(limit)].to_owned())
}

pub(crate) struct Original<'a> {
    track: Track<'a>,
    source: Option<&'a str>,
    language: Option<String>,
    speaker: Option<String>,
    text: String,
    split: bool,
}

impl<'a> Original<'a> {
    pub(crate) fn new(track: Track<'a>, source: Option<&'a str>) -> Self {
        Self {
            track,
            source,
            language: None,
            speaker: None,
            text: String::new(),
            split: false,
        }
    }

    pub(crate) fn segment(&self) -> u64 {
        self.track.segment()
    }

    pub(crate) fn append(&mut self, token: &Value, mut text: &str) {
        let language = token["language"].as_str().or(self.source);
        let speaker = token["speaker"].as_str();
        if changed(self.language.as_deref(), language) || changed(self.speaker.as_deref(), speaker)
        {
            self.split |= self.finish(None);
        }
        while !text.is_empty() {
            self.language = self
                .language
                .take()
                .or_else(|| language.and_then(|v| bounded(v, MAX_METADATA_BYTES)));
            self.speaker = self
                .speaker
                .take()
                .or_else(|| speaker.and_then(|v| bounded(v, MAX_METADATA_BYTES)));
            let available = MAX_TEXT_BYTES - self.text.len();
            let (part, rest) = text.split_at(text.floor_char_boundary(available));
            self.text.push_str(part);
            if !rest.is_empty() {
                self.split |= self.finish(None);
            }
            text = rest;
        }
    }

    pub(crate) fn boundary(&mut self, translation: Option<(u64, Option<&str>)>) {
        let shared = translation
            .filter(|(_, speaker)| !self.split && *speaker == self.speaker.as_deref())
            .map(|(segment, _)| segment);
        self.finish(shared);
        self.split = false;
    }

    fn finish(&mut self, shared: Option<u64>) -> bool {
        let has_text = !self.text.trim().is_empty();
        if has_text {
            self.track.record(
                shared.unwrap_or_else(|| self.segment()),
                "original",
                Some(&self.text),
                self.speaker.as_deref(),
                self.language.as_deref(),
                None,
            );
        }
        self.text.clear();
        self.speaker = None;
        self.language = None;
        has_text
    }
}

impl Drop for Original<'_> {
    fn drop(&mut self) {
        self.finish(None);
    }
}

fn changed(previous: Option<&str>, next: Option<&str>) -> bool {
    matches!((previous, next), (Some(previous), Some(next)) if previous != next)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use serde_json::json;
    use std::path::PathBuf;

    const ID: &str = "1745000000000-123-1";

    pub(crate) async fn fixture() -> (PathBuf, PathBuf, TranscriptLog) {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let profile =
            std::env::temp_dir().join(format!("soniox-transcript-{}-{now}", std::process::id()));
        fs::create_dir(&profile).await.unwrap();
        let log = TranscriptLog::start(&profile, ID).await.unwrap();
        let path = profile.join(DIRECTORY).join(format!("{ID}.jsonl"));
        (profile, path, log)
    }

    pub(crate) async fn read_and_remove(
        profile: PathBuf,
        path: PathBuf,
        log: TranscriptLog,
    ) -> Vec<Value> {
        drop(log.entries);
        log.writer.await.unwrap();
        assert!(!log.incomplete.load(Ordering::Relaxed));
        let content = fs::read_to_string(&path).await.unwrap();
        fs::remove_file(path).await.unwrap();
        fs::remove_dir(profile.join(DIRECTORY)).await.unwrap();
        fs::remove_dir(profile).await.unwrap();
        content
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }

    #[tokio::test]
    async fn one_file_keeps_both_directions_without_overwriting_or_recording_provisional_text() {
        let (profile, path, log) = fixture().await;
        assert!(TranscriptLog::start(&profile, ID).await.is_err());
        assert!(
            TranscriptLog::start(&profile, "../transcript")
                .await
                .is_err()
        );
        let mut original = Original::new(log.track(true), Some("es"));
        original.append(&json!({"speaker":"1"}), "Hola");
        original.append(&json!({}), " mundo");
        original.boundary(None);
        drop(original);
        let track = log.track(false);
        track.record(
            track.segment(),
            "synthesis_complete",
            None,
            Some("2"),
            Some("es"),
            Some("Lucia"),
        );
        let records = read_and_remove(profile, path, log).await;
        assert_eq!(records.len(), 2);
        assert_eq!(records[0]["direction"], "outgoing");
        assert_eq!(records[0]["kind"], "original");
        assert_eq!(records[0]["text"], "Hola mundo");
        assert_eq!(records[0]["language"], "es");
        assert_eq!(records[0]["speaker"], "1");
        assert_eq!(records[1]["direction"], "incoming");
        assert_eq!(records[1]["kind"], "synthesis_complete");
        assert!(records[1].get("text").is_none());
        assert_eq!(records[1]["voice"], "Lucia");
        for (index, record) in records.iter().enumerate() {
            assert_eq!(record["schema_version"], SCHEMA_VERSION);
            assert_eq!(record["session_id"], ID);
            assert_eq!(record["seq"], index + 1);
        }
        assert_ne!(records[0]["segment_id"], records[1]["segment_id"]);
        assert_eq!(
            records[0]["timestamp_utc"],
            timestamp_utc(records[0]["at_ms"].as_u64().unwrap())
        );
    }

    #[test]
    fn formats_transcript_timestamps_to_seconds_with_consistent_utc_date() {
        assert_eq!(timestamp_utc(0), "1970-01-01 00:00:00");
        assert_eq!(timestamp_utc(1_700_000_000_123), "2023-11-14 22:13:20");
    }
}
