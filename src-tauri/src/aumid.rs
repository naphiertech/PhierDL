use std::path::{Path, PathBuf};

pub const APP_USER_MODEL_ID: &str = "dev.phierdl.app";
pub const APP_DISPLAY_NAME: &str = "PhierDL";
pub const ICON_FILENAME: &str = "app.ico";

const EMBEDDED_APP_ICON: &[u8] = include_bytes!("../icons/icon.ico");

/// Metadata required to register a per-user Windows AppUserModelId under `HKCU`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AumidRegistrationMetadata {
    pub aumid: String,
    pub registry_subkey: String,
    pub display_name: String,
    pub icon_path: PathBuf,
}

/// Builds the deterministic `HKCU` AppUserModelId metadata for `data_dir`.
pub fn build_aumid_metadata(data_dir: &Path) -> AumidRegistrationMetadata {
    AumidRegistrationMetadata {
        aumid: APP_USER_MODEL_ID.to_string(),
        registry_subkey: format!("Software\\Classes\\AppUserModelId\\{APP_USER_MODEL_ID}"),
        display_name: APP_DISPLAY_NAME.to_string(),
        icon_path: data_dir.join(ICON_FILENAME),
    }
}

/// Ensures the embedded PhierDL `.ico` asset exists at `icon_path` with current contents.
pub fn ensure_icon_extracted(icon_path: &Path) -> std::io::Result<()> {
    if let Some(parent) = icon_path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent)?;
    }

    let up_to_date = std::fs::read(icon_path)
        .map(|existing| existing == EMBEDDED_APP_ICON)
        .unwrap_or(false);

    if !up_to_date {
        std::fs::write(icon_path, EMBEDDED_APP_ICON)?;
    }
    Ok(())
}

/// Registers the per-user Windows `HKCU` AppUserModelId entry so toast notifications display
/// **PhierDL** and the PhierDL icon even when running as a standalone portable executable.
/// Uses zero `unsafe` code and requires no administrator elevation.
pub fn register_windows_aumid(data_dir: &Path) -> Result<AumidRegistrationMetadata, String> {
    let meta = build_aumid_metadata(data_dir);
    ensure_icon_extracted(&meta.icon_path)
        .map_err(|err| format!("failed to extract PhierDL notification icon: {err}"))?;

    #[cfg(target_os = "windows")]
    {
        use winreg::RegKey;
        use winreg::enums::HKEY_CURRENT_USER;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (key, _) = hkcu
            .create_subkey(&meta.registry_subkey)
            .map_err(|err| format!("failed to create HKCU AUMID key: {err}"))?;
        key.set_value("DisplayName", &meta.display_name)
            .map_err(|err| format!("failed to write AUMID DisplayName: {err}"))?;
        let icon_uri = meta.icon_path.to_string_lossy().into_owned();
        key.set_value("IconUri", &icon_uri)
            .map_err(|err| format!("failed to write AUMID IconUri: {err}"))?;
    }

    Ok(meta)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn build_aumid_metadata_sets_expected_subkey_name_and_icon_path() {
        let dir = PathBuf::from("C:/Users/Test/AppData/Local/PhierDL");
        let meta = build_aumid_metadata(&dir);
        assert_eq!(meta.aumid, "dev.phierdl.app");
        assert_eq!(meta.display_name, "PhierDL");
        assert_eq!(
            meta.registry_subkey,
            "Software\\Classes\\AppUserModelId\\dev.phierdl.app"
        );
        assert_eq!(meta.icon_path, dir.join("app.ico"));
    }

    #[test]
    fn ensure_icon_extracted_writes_ico_bytes_idempotently() {
        let tmp = tempfile::TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
        let icon_path = tmp.path().join("nested").join(ICON_FILENAME);

        ensure_icon_extracted(&icon_path).unwrap_or_else(|e| panic!("extract 1: {e}"));
        let written = std::fs::read(&icon_path).unwrap_or_else(|e| panic!("read: {e}"));
        assert_eq!(written, EMBEDDED_APP_ICON);
        assert!(written.len() >= 4);
        // ICO header starts with reserved 0x0000 and type 0x0001 (little-endian).
        assert_eq!(&written[0..4], &[0, 0, 1, 0]);

        // Second call succeeds without error and preserves bytes.
        ensure_icon_extracted(&icon_path).unwrap_or_else(|e| panic!("extract 2: {e}"));
        let written_again = std::fs::read(&icon_path).unwrap_or_else(|e| panic!("read 2: {e}"));
        assert_eq!(written_again, EMBEDDED_APP_ICON);
    }
}
