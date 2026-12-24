use std::path::{Path, PathBuf};

use base64::Engine as _;
use serde::Serialize;

/// Payload emitted to the frontend when Windows opens a `magnet:` URI or `.torrent` file with PhierDL.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TorrentOpenPayload {
    pub url: Option<String>,
    pub torrent_bytes_b64: Option<String>,
    pub filename: Option<String>,
}

/// Extracted CLI torrent/magnet open targets from process arguments (skipping argv[0]).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TorrentCliTarget {
    Magnet(String),
    TorrentFile(PathBuf),
}

/// Scans process arguments (skipping index 0, the executable path) for `magnet:` URIs
/// or `.torrent` file paths.
pub fn extract_torrent_cli_targets<I, S>(args: I) -> Vec<TorrentCliTarget>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut out = Vec::new();
    for arg in args.into_iter().skip(1) {
        let trimmed = arg.as_ref().trim().trim_matches('"');
        if trimmed.is_empty() || trimmed.starts_with("--") {
            continue;
        }
        if phierdl_engine::is_magnet_url(trimmed) {
            out.push(TorrentCliTarget::Magnet(trimmed.to_string()));
            continue;
        }
        let path = Path::new(trimmed);
        if path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("torrent"))
        {
            out.push(TorrentCliTarget::TorrentFile(path.to_path_buf()));
        }
    }
    out
}

/// Converts macOS/OS URL open events (`magnet:` URIs and `file://.../*.torrent` URLs) into
/// [`TorrentCliTarget`] values so they flow through the same import pipeline as CLI arguments.
pub fn extract_torrent_open_urls(urls: &[url::Url]) -> Vec<TorrentCliTarget> {
    let mut out = Vec::new();
    for url in urls {
        if url.scheme().eq_ignore_ascii_case("magnet") {
            out.push(TorrentCliTarget::Magnet(url.as_str().to_string()));
            continue;
        }
        if url.scheme().eq_ignore_ascii_case("file")
            && let Ok(path) = url.to_file_path()
            && path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("torrent"))
        {
            out.push(TorrentCliTarget::TorrentFile(path));
        }
    }
    out
}

/// Converts a [`TorrentCliTarget`] into a frontend-ready [`TorrentOpenPayload`].
pub fn load_target_payload(target: &TorrentCliTarget) -> Result<TorrentOpenPayload, String> {
    match target {
        TorrentCliTarget::Magnet(uri) => Ok(TorrentOpenPayload {
            url: Some(uri.clone()),
            torrent_bytes_b64: None,
            filename: phierdl_engine::parse_magnet_display_name(uri),
        }),
        TorrentCliTarget::TorrentFile(path) => read_torrent_file_payload(path),
    }
}

/// Reads a local `.torrent` file from disk (bounded to 16 MiB) and encodes it as base64.
pub fn read_torrent_file_payload(path: &Path) -> Result<TorrentOpenPayload, String> {
    let meta = std::fs::metadata(path)
        .map_err(|err| format!("failed to inspect torrent file '{}': {err}", path.display()))?;
    if meta.len() == 0 || meta.len() > 16 * 1024 * 1024 {
        return Err(format!(
            "torrent file '{}' size ({} bytes) is outside allowed bounds",
            path.display(),
            meta.len()
        ));
    }
    let bytes = std::fs::read(path)
        .map_err(|err| format!("failed to read torrent file '{}': {err}", path.display()))?;
    let filename = path
        .file_name()
        .and_then(|n| n.to_str())
        .map(ToOwned::to_owned);
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(TorrentOpenPayload {
        url: None,
        torrent_bytes_b64: Some(encoded),
        filename,
    })
}

/// Registers per-user `HKCU\Software\Classes` handlers for `magnet:` URIs and `.torrent` files
/// pointing to the current PhierDL executable (zero `unsafe`, no elevation required).
pub fn register_windows_torrent_associations() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use winreg::RegKey;
        use winreg::enums::HKEY_CURRENT_USER;

        let exe = std::env::current_exe()
            .map_err(|err| format!("failed to resolve current executable: {err}"))?;
        let exe_str = exe.to_string_lossy().into_owned();
        let exe_name = exe
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("phierdl-desktop.exe")
            .to_string();
        let command = format!("\"{exe_str}\" \"%1\"");
        let icon = format!("{exe_str},0");

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);

        // Register `magnet:` URI scheme under HKCU\Software\Classes\magnet
        let (magnet_key, _) = hkcu
            .create_subkey(r"Software\Classes\magnet")
            .map_err(|err| format!("failed to create HKCU magnet key: {err}"))?;
        magnet_key
            .set_value("", &"URL:Magnet Protocol")
            .map_err(|err| format!("failed to write magnet description: {err}"))?;
        magnet_key
            .set_value("URL Protocol", &"")
            .map_err(|err| format!("failed to write magnet URL Protocol: {err}"))?;
        let (magnet_icon, _) = hkcu
            .create_subkey(r"Software\Classes\magnet\DefaultIcon")
            .map_err(|err| format!("failed to create magnet DefaultIcon: {err}"))?;
        magnet_icon
            .set_value("", &icon)
            .map_err(|err| format!("failed to write magnet icon: {err}"))?;
        let (magnet_cmd, _) = hkcu
            .create_subkey(r"Software\Classes\magnet\shell\open\command")
            .map_err(|err| format!("failed to create magnet shell command: {err}"))?;
        magnet_cmd
            .set_value("", &command)
            .map_err(|err| format!("failed to write magnet shell command: {err}"))?;

        // Dedicated ProgID for Windows Default Apps `URLAssociations\magnet`
        let (magnet_prog, _) = hkcu
            .create_subkey(r"Software\Classes\PhierDL.Magnet")
            .map_err(|err| format!("failed to create PhierDL.Magnet ProgID: {err}"))?;
        magnet_prog
            .set_value("", &"URL:Magnet Protocol")
            .map_err(|err| format!("failed to write PhierDL.Magnet description: {err}"))?;
        magnet_prog
            .set_value("URL Protocol", &"")
            .map_err(|err| format!("failed to write PhierDL.Magnet URL Protocol: {err}"))?;
        let (magnet_prog_app, _) = hkcu
            .create_subkey(r"Software\Classes\PhierDL.Magnet\Application")
            .map_err(|err| format!("failed to create PhierDL.Magnet Application key: {err}"))?;
        magnet_prog_app
            .set_value("ApplicationName", &"PhierDL")
            .map_err(|err| format!("failed to write PhierDL.Magnet ApplicationName: {err}"))?;
        magnet_prog_app
            .set_value("ApplicationIcon", &icon)
            .map_err(|err| format!("failed to write PhierDL.Magnet ApplicationIcon: {err}"))?;
        let (magnet_prog_icon, _) = hkcu
            .create_subkey(r"Software\Classes\PhierDL.Magnet\DefaultIcon")
            .map_err(|err| format!("failed to create PhierDL.Magnet DefaultIcon: {err}"))?;
        magnet_prog_icon
            .set_value("", &icon)
            .map_err(|err| format!("failed to write PhierDL.Magnet icon: {err}"))?;
        let (magnet_prog_cmd, _) = hkcu
            .create_subkey(r"Software\Classes\PhierDL.Magnet\shell\open\command")
            .map_err(|err| format!("failed to create PhierDL.Magnet shell command: {err}"))?;
        magnet_prog_cmd
            .set_value("", &command)
            .map_err(|err| format!("failed to write PhierDL.Magnet shell command: {err}"))?;

        // Register `.torrent` -> `PhierDL.Torrent` + OpenWithProgids so Windows 11 "Open with" lists PhierDL
        let (ext_key, _) = hkcu
            .create_subkey(r"Software\Classes\.torrent")
            .map_err(|err| format!("failed to create HKCU .torrent key: {err}"))?;
        ext_key
            .set_value("", &"PhierDL.Torrent")
            .map_err(|err| format!("failed to write .torrent ProgID: {err}"))?;
        ext_key
            .set_value("Content Type", &"application/x-bittorrent")
            .map_err(|err| format!("failed to write .torrent Content Type: {err}"))?;
        let (open_with, _) = hkcu
            .create_subkey(r"Software\Classes\.torrent\OpenWithProgids")
            .map_err(|err| format!("failed to create .torrent OpenWithProgids: {err}"))?;
        open_with
            .set_value("PhierDL.Torrent", &"")
            .map_err(|err| format!("failed to write OpenWithProgids entry: {err}"))?;

        let (prog_key, _) = hkcu
            .create_subkey(r"Software\Classes\PhierDL.Torrent")
            .map_err(|err| format!("failed to create PhierDL.Torrent ProgID: {err}"))?;
        prog_key
            .set_value("", &"BitTorrent File")
            .map_err(|err| format!("failed to write PhierDL.Torrent description: {err}"))?;
        let (prog_app, _) = hkcu
            .create_subkey(r"Software\Classes\PhierDL.Torrent\Application")
            .map_err(|err| format!("failed to create PhierDL.Torrent Application key: {err}"))?;
        prog_app
            .set_value("ApplicationName", &"PhierDL")
            .map_err(|err| format!("failed to write PhierDL.Torrent ApplicationName: {err}"))?;
        prog_app
            .set_value("ApplicationIcon", &icon)
            .map_err(|err| format!("failed to write PhierDL.Torrent ApplicationIcon: {err}"))?;
        let (prog_icon, _) = hkcu
            .create_subkey(r"Software\Classes\PhierDL.Torrent\DefaultIcon")
            .map_err(|err| format!("failed to create PhierDL.Torrent DefaultIcon: {err}"))?;
        prog_icon
            .set_value("", &icon)
            .map_err(|err| format!("failed to write PhierDL.Torrent icon: {err}"))?;
        let (prog_cmd, _) = hkcu
            .create_subkey(r"Software\Classes\PhierDL.Torrent\shell\open\command")
            .map_err(|err| format!("failed to create PhierDL.Torrent shell command: {err}"))?;
        prog_cmd
            .set_value("", &command)
            .map_err(|err| format!("failed to write PhierDL.Torrent shell command: {err}"))?;

        // Register under HKCU\Software\Classes\Applications\<exe> + Capabilities/RegisteredApplications
        // so PhierDL appears cleanly with icon and friendly name in Windows 11 "Open with" & Default Apps.
        let app_key_path = format!(r"Software\Classes\Applications\{exe_name}");
        let (app_key, _) = hkcu
            .create_subkey(&app_key_path)
            .map_err(|err| format!("failed to create Applications key: {err}"))?;
        app_key
            .set_value("FriendlyAppName", &"PhierDL")
            .map_err(|err| format!("failed to write FriendlyAppName: {err}"))?;
        let (app_icon, _) = hkcu
            .create_subkey(format!(r"{app_key_path}\DefaultIcon"))
            .map_err(|err| format!("failed to create Applications DefaultIcon: {err}"))?;
        app_icon
            .set_value("", &icon)
            .map_err(|err| format!("failed to write Applications DefaultIcon: {err}"))?;
        let (app_cmd, _) = hkcu
            .create_subkey(format!(r"{app_key_path}\shell\open\command"))
            .map_err(|err| format!("failed to create Applications shell command: {err}"))?;
        app_cmd
            .set_value("", &command)
            .map_err(|err| format!("failed to write Applications shell command: {err}"))?;
        let (app_types, _) = hkcu
            .create_subkey(format!(r"{app_key_path}\SupportedTypes"))
            .map_err(|err| format!("failed to create Applications SupportedTypes: {err}"))?;
        app_types
            .set_value(".torrent", &"")
            .map_err(|err| format!("failed to write SupportedTypes .torrent: {err}"))?;

        let (caps_key, _) = hkcu
            .create_subkey(r"Software\PhierDL\Capabilities")
            .map_err(|err| format!("failed to create Capabilities key: {err}"))?;
        caps_key
            .set_value("ApplicationName", &"PhierDL")
            .map_err(|err| format!("failed to write Capabilities ApplicationName: {err}"))?;
        caps_key
            .set_value(
                "ApplicationDescription",
                &"Fast, local-first Rust download manager with native BitTorrent support.",
            )
            .map_err(|err| format!("failed to write Capabilities description: {err}"))?;
        let (file_assoc, _) = hkcu
            .create_subkey(r"Software\PhierDL\Capabilities\FileAssociations")
            .map_err(|err| format!("failed to create FileAssociations key: {err}"))?;
        file_assoc
            .set_value(".torrent", &"PhierDL.Torrent")
            .map_err(|err| format!("failed to write FileAssociations .torrent: {err}"))?;
        let (url_assoc, _) = hkcu
            .create_subkey(r"Software\PhierDL\Capabilities\URLAssociations")
            .map_err(|err| format!("failed to create URLAssociations key: {err}"))?;
        url_assoc
            .set_value("magnet", &"PhierDL.Magnet")
            .map_err(|err| format!("failed to write URLAssociations magnet: {err}"))?;
        let (reg_apps, _) = hkcu
            .create_subkey(r"Software\RegisteredApplications")
            .map_err(|err| format!("failed to open RegisteredApplications key: {err}"))?;
        reg_apps
            .set_value("PhierDL", &r"Software\PhierDL\Capabilities")
            .map_err(|err| format!("failed to write RegisteredApplications PhierDL: {err}"))?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_magnet_and_torrent_file_args_while_ignoring_flags() {
        let args = [
            r"C:\Apps\PhierDL\phierdl-desktop.exe",
            "--autostart",
            "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Ubuntu",
            r"C:\Users\Test\Downloads\ubuntu.torrent",
            r"C:\Users\Test\Downloads\notes.txt",
        ];
        let targets = extract_torrent_cli_targets(args);
        assert_eq!(
            targets,
            vec![
                TorrentCliTarget::Magnet(
                    "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Ubuntu"
                        .to_string()
                ),
                TorrentCliTarget::TorrentFile(PathBuf::from(
                    r"C:\Users\Test\Downloads\ubuntu.torrent"
                )),
            ]
        );
    }

    #[test]
    fn reads_local_torrent_file_as_base64_payload() {
        let dir = tempfile::TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
        let file = dir.path().join("demo.torrent");
        std::fs::write(&file, b"d4:infod4:name4:teste").unwrap_or_else(|e| panic!("write: {e}"));
        let payload =
            read_torrent_file_payload(&file).unwrap_or_else(|e| panic!("read payload: {e}"));
        assert_eq!(payload.filename.as_deref(), Some("demo.torrent"));
        assert!(payload.torrent_bytes_b64.is_some());
        assert!(payload.url.is_none());
    }

    #[test]
    fn extracts_magnet_and_file_torrent_urls_from_os_open_events() {
        let dir = tempfile::TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
        let torrent_path = dir.path().join("My Release.torrent");
        let text_path = dir.path().join("notes.txt");
        let torrent_url =
            url::Url::from_file_path(&torrent_path).unwrap_or_else(|()| panic!("torrent url"));
        let text_url = url::Url::from_file_path(&text_path).unwrap_or_else(|()| panic!("text url"));
        let magnet_url = url::Url::parse(
            "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Ubuntu",
        )
        .unwrap_or_else(|e| panic!("magnet url: {e}"));
        let https_url =
            url::Url::parse("https://example.com/file.torrent").unwrap_or_else(|e| panic!("{e}"));

        let targets = extract_torrent_open_urls(&[magnet_url, torrent_url, text_url, https_url]);
        assert_eq!(
            targets,
            vec![
                TorrentCliTarget::Magnet(
                    "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567&dn=Ubuntu"
                        .to_string()
                ),
                TorrentCliTarget::TorrentFile(torrent_path),
            ]
        );
    }
}
