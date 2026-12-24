use std::path::Path;

/// CLI flag passed by the Windows `HKCU\...\Run` entry so PhierDL starts silently in the tray.
pub const AUTOSTART_ARG: &str = "--autostart";

/// Per-user Windows startup registry value name.
pub const RUN_VALUE_NAME: &str = "PhierDL";

/// Per-user Windows `Run` subkey under `HKCU`.
pub const RUN_SUBKEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

/// Per-user Windows Task Manager startup override subkey under `HKCU`.
pub const STARTUP_APPROVED_SUBKEY: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";

/// Per-user macOS LaunchAgent label (`~/Library/LaunchAgents/dev.phierdl.app.plist`).
pub const MACOS_LAUNCH_AGENT_LABEL: &str = "dev.phierdl.app";

/// Returns `true` when process CLI arguments include the startup flag (`--autostart`).
pub fn is_autostart_launch<I, S>(args: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter().any(|arg| arg.as_ref() == AUTOSTART_ARG)
}

/// Formats the quoted Windows `Run` command line for `exe_path` with `--autostart`.
pub fn format_run_command(exe_path: &Path) -> String {
    format!("\"{}\" {AUTOSTART_ARG}", exe_path.to_string_lossy())
}

fn xml_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            other => out.push(other),
        }
    }
    out
}

/// Formats a per-user macOS LaunchAgent plist launching `exe_path` with `--autostart`.
pub fn format_macos_launch_agent_plist(exe_path: &Path) -> String {
    let escaped_exe = xml_escape(&exe_path.to_string_lossy());
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>{MACOS_LAUNCH_AGENT_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>{escaped_exe}</string>
    <string>{AUTOSTART_ARG}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>ProcessType</key>
  <string>Interactive</string>
</dict>
</plist>
"#
    )
}

#[cfg(any(target_os = "macos", test))]
fn sync_macos_launch_agent_at(
    plist_path: &Path,
    exe_path: &Path,
    enabled: bool,
) -> Result<(), String> {
    use std::io::ErrorKind;

    if !enabled {
        return match std::fs::remove_file(plist_path) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
            Err(err) => Err(format!(
                "failed to remove macOS LaunchAgent '{}': {err}",
                plist_path.display()
            )),
        };
    }

    let expected = format_macos_launch_agent_plist(exe_path);
    let up_to_date = std::fs::read_to_string(plist_path)
        .map(|existing| existing == expected)
        .unwrap_or(false);
    if up_to_date {
        return Ok(());
    }

    if let Some(parent) = plist_path.parent()
        && !parent.as_os_str().is_empty()
    {
        std::fs::create_dir_all(parent).map_err(|err| {
            format!(
                "failed to create LaunchAgents directory '{}': {err}",
                parent.display()
            )
        })?;
    }

    let tmp_path = plist_path.with_extension("plist.tmp");
    std::fs::write(&tmp_path, expected.as_bytes()).map_err(|err| {
        format!(
            "failed to write temporary LaunchAgent '{}': {err}",
            tmp_path.display()
        )
    })?;
    std::fs::rename(&tmp_path, plist_path).map_err(|err| {
        let _ = std::fs::remove_file(&tmp_path);
        format!(
            "failed to install macOS LaunchAgent '{}': {err}",
            plist_path.display()
        )
    })
}

#[cfg(target_os = "macos")]
fn macos_launch_agent_path() -> Result<std::path::PathBuf, String> {
    let home = dirs::home_dir()
        .ok_or_else(|| "failed to resolve home directory for macOS LaunchAgents".to_string())?;
    Ok(home
        .join("Library")
        .join("LaunchAgents")
        .join(format!("{MACOS_LAUNCH_AGENT_LABEL}.plist")))
}

/// Seam abstracting per-user registry persistence so startup registration is unit-testable
/// without mutating the host Windows registry.
#[cfg(any(not(target_os = "macos"), test))]
trait RegistryStore {
    fn get_string(&self, subkey: &str, name: &str) -> Result<Option<String>, String>;
    fn set_string(&mut self, subkey: &str, name: &str, value: &str) -> Result<(), String>;
    fn delete_value(&mut self, subkey: &str, name: &str) -> Result<(), String>;
}

#[cfg(target_os = "windows")]
struct WinRegStore;

#[cfg(target_os = "windows")]
impl RegistryStore for WinRegStore {
    fn get_string(&self, subkey: &str, name: &str) -> Result<Option<String>, String> {
        use std::io::ErrorKind;
        use winreg::RegKey;
        use winreg::enums::HKEY_CURRENT_USER;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let key = match hkcu.open_subkey(subkey) {
            Ok(key) => key,
            Err(err) if err.kind() == ErrorKind::NotFound => return Ok(None),
            Err(err) => return Err(format!("failed to open HKCU\\{subkey}: {err}")),
        };

        match key.get_value::<String, _>(name) {
            Ok(val) => Ok(Some(val)),
            Err(err) if err.kind() == ErrorKind::NotFound => Ok(None),
            Err(err) => Err(format!("failed to read HKCU\\{subkey}\\{name}: {err}")),
        }
    }

    fn set_string(&mut self, subkey: &str, name: &str, value: &str) -> Result<(), String> {
        use winreg::RegKey;
        use winreg::enums::HKEY_CURRENT_USER;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (key, _) = hkcu
            .create_subkey(subkey)
            .map_err(|err| format!("failed to create HKCU\\{subkey}: {err}"))?;
        key.set_value(name, &value)
            .map_err(|err| format!("failed to write HKCU\\{subkey}\\{name}: {err}"))
    }

    fn delete_value(&mut self, subkey: &str, name: &str) -> Result<(), String> {
        use std::io::ErrorKind;
        use winreg::RegKey;
        use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let key = match hkcu.open_subkey_with_flags(subkey, KEY_SET_VALUE) {
            Ok(key) => key,
            Err(err) if err.kind() == ErrorKind::NotFound => return Ok(()),
            Err(err) => return Err(format!("failed to open HKCU\\{subkey} for delete: {err}")),
        };

        match key.delete_value(name) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
            Err(err) => Err(format!("failed to delete HKCU\\{subkey}\\{name}: {err}")),
        }
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
struct NoopRegistryStore;

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
impl RegistryStore for NoopRegistryStore {
    fn get_string(&self, _subkey: &str, _name: &str) -> Result<Option<String>, String> {
        Ok(None)
    }

    fn set_string(&mut self, _subkey: &str, _name: &str, _value: &str) -> Result<(), String> {
        Ok(())
    }

    fn delete_value(&mut self, _subkey: &str, _name: &str) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(any(not(target_os = "macos"), test))]
fn sync_with_store(
    store: &mut impl RegistryStore,
    exe_path: &Path,
    enabled: bool,
    clear_task_manager_override: bool,
) -> Result<(), String> {
    if enabled {
        let expected = format_run_command(exe_path);
        let current = store.get_string(RUN_SUBKEY, RUN_VALUE_NAME)?;
        if current.as_deref() != Some(expected.as_str()) {
            store.set_string(RUN_SUBKEY, RUN_VALUE_NAME, &expected)?;
        }
        if clear_task_manager_override {
            store.delete_value(STARTUP_APPROVED_SUBKEY, RUN_VALUE_NAME)?;
        }
    } else {
        store.delete_value(RUN_SUBKEY, RUN_VALUE_NAME)?;
    }
    Ok(())
}

#[cfg(any(not(target_os = "macos"), test))]
fn reconcile_with_store(
    store: &mut impl RegistryStore,
    exe_path: &Path,
    enabled: bool,
) -> Result<(), String> {
    if !enabled {
        return Ok(());
    }
    // Self-heal relocated/updated executable path while respecting any Windows Task Manager
    // StartupApproved override set by the user outside PhierDL.
    sync_with_store(store, exe_path, true, false)
}

/// Applies the user's explicit auto-start toggle for the currently running executable.
/// On Windows, clears any stale Task Manager disabled override; on macOS, writes or removes
/// `~/Library/LaunchAgents/dev.phierdl.app.plist`.
pub fn sync_for_current_exe(enabled: bool) -> Result<(), String> {
    let exe_path = std::env::current_exe()
        .map_err(|err| format!("failed to resolve current executable path: {err}"))?;
    #[cfg(target_os = "windows")]
    {
        let mut store = WinRegStore;
        sync_with_store(&mut store, &exe_path, enabled, true)
    }
    #[cfg(target_os = "macos")]
    {
        let plist_path = macos_launch_agent_path()?;
        sync_macos_launch_agent_at(&plist_path, &exe_path, enabled)
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let mut store = NoopRegistryStore;
        sync_with_store(&mut store, &exe_path, enabled, true)
    }
}

/// Reconciles the OS startup entry on app launch if `launch_on_startup` is enabled,
/// self-healing the executable path after an update or relocation.
pub fn reconcile_on_startup(enabled: bool) -> Result<(), String> {
    if !enabled {
        return Ok(());
    }
    let exe_path = std::env::current_exe()
        .map_err(|err| format!("failed to resolve current executable path: {err}"))?;
    #[cfg(target_os = "windows")]
    {
        let mut store = WinRegStore;
        reconcile_with_store(&mut store, &exe_path, enabled)
    }
    #[cfg(target_os = "macos")]
    {
        let plist_path = macos_launch_agent_path()?;
        sync_macos_launch_agent_at(&plist_path, &exe_path, true)
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let mut store = NoopRegistryStore;
        reconcile_with_store(&mut store, &exe_path, enabled)
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;
    use std::path::PathBuf;

    use super::*;

    #[derive(Default)]
    struct MemoryRegistryStore {
        entries: BTreeMap<(String, String), String>,
        writes: usize,
        deletes: usize,
    }

    impl RegistryStore for MemoryRegistryStore {
        fn get_string(&self, subkey: &str, name: &str) -> Result<Option<String>, String> {
            Ok(self
                .entries
                .get(&(subkey.to_string(), name.to_string()))
                .cloned())
        }

        fn set_string(&mut self, subkey: &str, name: &str, value: &str) -> Result<(), String> {
            self.writes += 1;
            self.entries
                .insert((subkey.to_string(), name.to_string()), value.to_string());
            Ok(())
        }

        fn delete_value(&mut self, subkey: &str, name: &str) -> Result<(), String> {
            self.deletes += 1;
            self.entries.remove(&(subkey.to_string(), name.to_string()));
            Ok(())
        }
    }

    #[test]
    fn is_autostart_launch_detects_flag_only_when_present() {
        assert!(is_autostart_launch(["PhierDL.exe", "--autostart"]));
        assert!(!is_autostart_launch(["PhierDL.exe"]));
        assert!(!is_autostart_launch(["PhierDL.exe", "--autostart=false"]));
    }

    #[test]
    fn format_run_command_quotes_executable_paths_with_spaces() {
        let exe = PathBuf::from(r"C:\Users\Alex Doe\AppData\Local\Programs\PhierDL\PhierDL.exe");
        assert_eq!(
            format_run_command(&exe),
            r#""C:\Users\Alex Doe\AppData\Local\Programs\PhierDL\PhierDL.exe" --autostart"#
        );
    }

    #[test]
    fn sync_enable_writes_run_entry_and_clears_task_manager_override() {
        let mut store = MemoryRegistryStore::default();
        store.entries.insert(
            (
                STARTUP_APPROVED_SUBKEY.to_string(),
                RUN_VALUE_NAME.to_string(),
            ),
            "disabled-by-taskmgr".to_string(),
        );
        let exe = PathBuf::from(r"C:\Apps\PhierDL\PhierDL.exe");

        sync_with_store(&mut store, &exe, true, true)
            .unwrap_or_else(|e| panic!("sync enable failed: {e}"));

        assert_eq!(
            store
                .entries
                .get(&(RUN_SUBKEY.to_string(), RUN_VALUE_NAME.to_string()))
                .map(String::as_str),
            Some(r#""C:\Apps\PhierDL\PhierDL.exe" --autostart"#)
        );
        assert!(
            !store.entries.contains_key(&(
                STARTUP_APPROVED_SUBKEY.to_string(),
                RUN_VALUE_NAME.to_string()
            ))
        );
    }

    #[test]
    fn sync_disable_deletes_run_entry_idempotently() {
        let mut store = MemoryRegistryStore::default();
        let exe = PathBuf::from(r"C:\Apps\PhierDL\PhierDL.exe");

        sync_with_store(&mut store, &exe, true, true)
            .unwrap_or_else(|e| panic!("enable failed: {e}"));
        sync_with_store(&mut store, &exe, false, true)
            .unwrap_or_else(|e| panic!("disable 1 failed: {e}"));
        sync_with_store(&mut store, &exe, false, true)
            .unwrap_or_else(|e| panic!("disable 2 failed: {e}"));

        assert!(
            !store
                .entries
                .contains_key(&(RUN_SUBKEY.to_string(), RUN_VALUE_NAME.to_string()))
        );
    }

    #[test]
    fn reconcile_self_heals_relocated_exe_without_clearing_task_manager_override() {
        let mut store = MemoryRegistryStore::default();
        store.entries.insert(
            (RUN_SUBKEY.to_string(), RUN_VALUE_NAME.to_string()),
            r#""C:\Old\PhierDL.exe" --autostart"#.to_string(),
        );
        store.entries.insert(
            (
                STARTUP_APPROVED_SUBKEY.to_string(),
                RUN_VALUE_NAME.to_string(),
            ),
            "disabled-by-taskmgr".to_string(),
        );

        let new_exe = PathBuf::from(r"C:\New\PhierDL.exe");
        reconcile_with_store(&mut store, &new_exe, true)
            .unwrap_or_else(|e| panic!("reconcile failed: {e}"));

        assert_eq!(
            store
                .entries
                .get(&(RUN_SUBKEY.to_string(), RUN_VALUE_NAME.to_string()))
                .map(String::as_str),
            Some(r#""C:\New\PhierDL.exe" --autostart"#)
        );
        assert!(store.entries.contains_key(&(
            STARTUP_APPROVED_SUBKEY.to_string(),
            RUN_VALUE_NAME.to_string()
        )));
        assert_eq!(store.writes, 1);

        // Second reconcile with identical path skips redundant registry write.
        reconcile_with_store(&mut store, &new_exe, true)
            .unwrap_or_else(|e| panic!("reconcile 2 failed: {e}"));
        assert_eq!(store.writes, 1);
    }

    #[test]
    fn reconcile_when_disabled_is_noop() {
        let mut store = MemoryRegistryStore::default();
        let exe = PathBuf::from(r"C:\Apps\PhierDL\PhierDL.exe");
        reconcile_with_store(&mut store, &exe, false)
            .unwrap_or_else(|e| panic!("reconcile disabled failed: {e}"));
        assert_eq!(store.writes, 0);
        assert_eq!(store.deletes, 0);
    }

    #[test]
    fn format_macos_launch_agent_plist_escapes_xml_and_includes_autostart_arg() {
        let exe = PathBuf::from("/Applications/PhierDL & Co.app/Contents/MacOS/phierdl-desktop");
        let plist = format_macos_launch_agent_plist(&exe);
        assert!(plist.contains("<string>dev.phierdl.app</string>"));
        assert!(plist.contains(
            "<string>/Applications/PhierDL &amp; Co.app/Contents/MacOS/phierdl-desktop</string>"
        ));
        assert!(plist.contains("<string>--autostart</string>"));
        assert!(plist.contains("<true/>"));
    }

    #[test]
    fn sync_macos_launch_agent_writes_updates_and_removes_plist_idempotently() {
        let tmp = tempfile::TempDir::new().unwrap_or_else(|e| panic!("tempdir: {e}"));
        let plist_path = tmp
            .path()
            .join("Library")
            .join("LaunchAgents")
            .join("dev.phierdl.app.plist");
        let exe = PathBuf::from("/Applications/PhierDL.app/Contents/MacOS/phierdl-desktop");

        sync_macos_launch_agent_at(&plist_path, &exe, true)
            .unwrap_or_else(|e| panic!("enable launch agent: {e}"));
        let written = std::fs::read_to_string(&plist_path).unwrap_or_else(|e| panic!("read: {e}"));
        assert_eq!(written, format_macos_launch_agent_plist(&exe));

        // Calling again with same path is a clean no-op.
        sync_macos_launch_agent_at(&plist_path, &exe, true)
            .unwrap_or_else(|e| panic!("enable idempotent: {e}"));

        // Disabling removes the plist and is idempotent when already removed.
        sync_macos_launch_agent_at(&plist_path, &exe, false)
            .unwrap_or_else(|e| panic!("disable 1: {e}"));
        assert!(!plist_path.exists());
        sync_macos_launch_agent_at(&plist_path, &exe, false)
            .unwrap_or_else(|e| panic!("disable 2: {e}"));
    }
}
