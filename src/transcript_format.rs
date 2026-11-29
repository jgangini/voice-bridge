pub const DIRECTORY: &str = "transcripts";
pub const SCHEMA_VERSION: u32 = 1;
pub const MAX_BYTES: u64 = 8 * 1024 * 1024;

pub fn valid_id(id: &str) -> bool {
    id.len() <= 64
        && id.split('-').count() == 3
        && id
            .split('-')
            .all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))
}
