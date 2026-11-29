use crate::transcript_format::{DIRECTORY, MAX_BYTES, SCHEMA_VERSION, valid_id};
use serde::{Deserialize, Serialize};
use std::fs::{self, File, Metadata};
use std::io::{self, BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

const READ_ERROR: &str = "Could not read saved transcripts.";
const MAX_HISTORY: usize = 50;
const MAX_TIMESTAMP_MS: u64 = 8_640_000_000_000_000;
const MAX_SEGMENT_ID: u64 = (1 << 53) - 1;

#[derive(Serialize)]
pub(super) struct Summary {
    id: String,
    modified_ms: u64,
    bytes: u64,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum Direction {
    Incoming,
    Outgoing,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum Kind {
    Original,
    Translation,
    SynthesisComplete,
}

#[derive(Deserialize, Serialize)]
pub(super) struct Entry {
    schema_version: u32,
    session_id: String,
    seq: u64,
    segment_id: u64,
    at_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    timestamp_utc: Option<String>,
    direction: Direction,
    kind: Kind,
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    speaker: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    language: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    voice: Option<String>,
}

fn millis(time: SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|elapsed| elapsed.as_millis().try_into().ok())
        .unwrap_or_default()
}

pub(super) fn new_id() -> String {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    format!(
        "{}-{}-{}",
        millis(SystemTime::now()),
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed),
    )
}

fn is_link(metadata: &Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        metadata.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))]
    {
        metadata.file_type().is_symlink()
    }
}

fn directory(profile: &Path) -> Result<Option<PathBuf>, String> {
    let directory = profile.join(DIRECTORY);
    for path in [profile, directory.as_path()] {
        match fs::symlink_metadata(path) {
            Ok(metadata) if metadata.is_dir() && !is_link(&metadata) => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            _ => return Err(READ_ERROR.into()),
        }
    }
    Ok(Some(directory))
}

fn summary(entry: fs::DirEntry) -> Option<Summary> {
    let path = entry.path();
    let id = path.file_stem()?.to_str()?;
    if path.extension()?.to_str()? != "jsonl" || !valid_id(id) {
        return None;
    }
    let metadata = fs::symlink_metadata(&path).ok()?;
    if is_link(&metadata) || !metadata.is_file() || !(1..=MAX_BYTES).contains(&metadata.len()) {
        return None;
    }
    let mut first = Vec::new();
    BufReader::new(File::open(&path).ok()?.take(MAX_BYTES))
        .read_until(b'\n', &mut first)
        .ok()?;
    parse_entry(first.strip_suffix(b"\n")?, id, 1).ok()?;
    Some(Summary {
        id: id.into(),
        modified_ms: millis(metadata.modified().ok()?),
        bytes: metadata.len(),
    })
}

pub(super) fn list(profile: &Path) -> Result<Vec<Summary>, String> {
    let Some(directory) = directory(profile)? else {
        return Ok(Vec::new());
    };
    let mut summaries: Vec<_> = fs::read_dir(directory)
        .map_err(|_| READ_ERROR)?
        .filter_map(Result::ok)
        .filter_map(summary)
        .collect();
    summaries.sort_unstable_by(|a, b| b.modified_ms.cmp(&a.modified_ms).then(b.id.cmp(&a.id)));
    summaries.truncate(MAX_HISTORY);
    Ok(summaries)
}

fn read_bytes(profile: &Path, id: &str) -> Result<Vec<u8>, String> {
    if !valid_id(id) {
        return Err("Invalid transcript ID.".into());
    }
    let directory = directory(profile)?.ok_or("Transcript not found.")?;
    let file = directory.join(format!("{id}.jsonl"));
    let metadata = fs::symlink_metadata(&file).map_err(|_| READ_ERROR)?;
    if is_link(&metadata) || !metadata.is_file() || metadata.len() > MAX_BYTES {
        return Err(READ_ERROR.into());
    }
    let mut buffer = Vec::new();
    File::open(file)
        .map_err(|_| READ_ERROR)?
        .take(MAX_BYTES + 1)
        .read_to_end(&mut buffer)
        .map_err(|_| READ_ERROR)?;
    if buffer.len() as u64 > MAX_BYTES {
        return Err(READ_ERROR.into());
    }
    Ok(buffer)
}

pub(super) fn download(profile: &Path, id: &str) -> Result<String, String> {
    let buffer = read_bytes(profile, id)?;
    if parse_entries(&buffer, id)?.is_empty() {
        return Err(READ_ERROR.into());
    }
    String::from_utf8(buffer).map_err(|_| READ_ERROR.into())
}

pub(super) fn read(profile: &Path, id: &str) -> Result<Vec<Entry>, String> {
    parse_entries(&read_bytes(profile, id)?, id)
}

fn parse_entries(buffer: &[u8], id: &str) -> Result<Vec<Entry>, String> {
    // A writer may be in the middle of appending its last record.
    let Some(complete) = buffer.iter().rposition(|&byte| byte == b'\n') else {
        return Ok(Vec::new());
    };
    buffer[..complete]
        .split(|&byte| byte == b'\n')
        .enumerate()
        .map(|(index, line)| parse_entry(line, id, index as u64 + 1))
        .collect()
}

fn parse_entry(line: &[u8], id: &str, seq: u64) -> Result<Entry, String> {
    let entry: Entry = serde_json::from_slice(line).map_err(|_| READ_ERROR)?;
    if entry.schema_version != SCHEMA_VERSION
        || entry.session_id != id
        || entry.seq != seq
        || !(1..=MAX_SEGMENT_ID).contains(&entry.segment_id)
        || entry.at_ms > MAX_TIMESTAMP_MS
    {
        return Err(READ_ERROR.into());
    }
    Ok(entry)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn record(id: &str, seq: u64) -> serde_json::Value {
        json!({
            "schema_version": SCHEMA_VERSION, "session_id": id, "seq": seq, "segment_id": 1,
            "at_ms": 101, "direction": "outgoing", "kind": "translation", "text": "Olá."
        })
    }

    #[test]
    fn lists_owned_transcript_names_and_reads_only_complete_records() {
        let profile = tempfile::tempdir().unwrap();
        assert!(list(profile.path()).unwrap().is_empty());
        let directory = profile.path().join(DIRECTORY);
        fs::create_dir(&directory).unwrap();
        fs::write(directory.join("200-1-0.jsonl"), []).unwrap();
        fs::write(directory.join("notes.jsonl"), "not a log").unwrap();
        fs::write(
            directory.join("100-1-0.jsonl"),
            format!("{}\n{{\"unfinished\":", record("100-1-0", 1)),
        )
        .unwrap();
        fs::write(
            directory.join("150-1-0.jsonl"),
            "{\"at_ms\":101,\"direction\":\"outgoing\",\"kind\":\"translation\",\"text\":\"Olá.\"}\n",
        ).unwrap();
        let summaries = list(profile.path()).unwrap();
        assert_eq!(summaries.len(), 1);
        assert_eq!(summaries[0].id, "100-1-0");
        let entries = read(profile.path(), &summaries[0].id).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].text.as_deref(), Some("Olá."));
        assert!(read(profile.path(), "../soniox.key").is_err());
        assert!(read(profile.path(), "150-1-0").is_err());
        assert!(download(profile.path(), "150-1-0").is_err());
        assert_eq!(
            download(profile.path(), &summaries[0].id)
                .unwrap()
                .as_bytes(),
            fs::read(directory.join("100-1-0.jsonl"))
                .unwrap()
                .as_slice(),
        );
        assert!(download(profile.path(), "../soniox.key").is_err());
    }

    #[test]
    fn rejects_wrong_session_version_segment_and_non_contiguous_sequence() {
        let id = "100-1-0";
        let mut entry = record(id, 1);
        for (field, invalid) in [
            ("schema_version", json!(SCHEMA_VERSION + 1)),
            ("session_id", json!("200-1-0")),
            ("segment_id", json!(0)),
            ("segment_id", json!(MAX_SEGMENT_ID + 1)),
            ("at_ms", json!(MAX_TIMESTAMP_MS + 1)),
        ] {
            let valid = std::mem::replace(&mut entry[field], invalid);
            assert!(parse_entries(format!("{entry}\n").as_bytes(), id).is_err());
            entry[field] = valid;
        }
        assert!(parse_entries(format!("{entry}\n{}\n", record(id, 3)).as_bytes(), id).is_err());
    }
}
