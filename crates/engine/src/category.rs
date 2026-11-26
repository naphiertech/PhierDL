use std::path::{Path, PathBuf};

use crate::model::CategoryRecord;

pub const OTHER_CATEGORY_ID: &str = "other";

/// Extracts the lowercase file extension (without leading dot) from a filename.
pub fn extract_extension(filename: &str) -> Option<String> {
    let ext = Path::new(filename).extension()?.to_str()?.trim();
    if ext.is_empty() {
        None
    } else {
        Some(ext.to_ascii_lowercase())
    }
}

/// Normalizes user-supplied extension tokens (strips leading dots, lowercases, deduplicates).
pub fn normalize_extensions(raw: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    for item in raw {
        let cleaned = item.trim().trim_start_matches('.').to_ascii_lowercase();
        if !cleaned.is_empty() && !out.contains(&cleaned) {
            out.push(cleaned);
        }
    }
    out
}

/// Classifies a filename into the first matching category by extension, falling back to `other`.
pub fn classify_filename<'a>(
    filename: &str,
    categories: &'a [CategoryRecord],
) -> Option<&'a CategoryRecord> {
    if let Some(ext) = extract_extension(filename) {
        for cat in categories {
            if cat.id == OTHER_CATEGORY_ID {
                continue;
            }
            if cat
                .extensions
                .iter()
                .any(|e| e.trim_start_matches('.').eq_ignore_ascii_case(&ext))
            {
                return Some(cat);
            }
        }
    }
    categories
        .iter()
        .find(|c| c.id == OTHER_CATEGORY_ID)
        .or_else(|| categories.last())
}

/// Resolves the destination folder for a category: explicit category folder or `<base_dir>/<CategoryName>`.
pub fn resolve_category_dir(base_dir: &Path, category: &CategoryRecord) -> PathBuf {
    match category.destination_dir.as_deref().map(str::trim) {
        Some(custom) if !custom.is_empty() => PathBuf::from(custom),
        _ => base_dir.join(&category.name),
    }
}
