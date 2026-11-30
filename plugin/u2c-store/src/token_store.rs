//! Where the plugin keeps its store token: the OS keychain (Windows Credential
//! Manager, macOS Keychain, Linux keyutils), keyed by the store's origin.
//! Never in the FL Studio project, a preset or a plain file. Without the
//! `keychain` feature these are no-ops and the host keeps the token itself.

const SERVICE: &str = "u2c-store";

#[cfg(feature = "keychain")]
fn entry(store: &str) -> Option<keyring::Entry> {
    keyring::Entry::new(SERVICE, store.trim_end_matches('/')).ok()
}

/// The saved token for this store, if any.
pub fn load(store: &str) -> Option<String> {
    #[cfg(feature = "keychain")]
    {
        return entry(store)?.get_password().ok();
    }
    #[cfg(not(feature = "keychain"))]
    {
        let _ = (SERVICE, store);
        None
    }
}

pub fn save(store: &str, token: &str) -> bool {
    #[cfg(feature = "keychain")]
    {
        return entry(store).map(|e| e.set_password(token).is_ok()).unwrap_or(false);
    }
    #[cfg(not(feature = "keychain"))]
    {
        let _ = (store, token);
        false
    }
}

/// Sign out on this computer (the token stays valid until revoked in Settings → Access tokens).
pub fn forget(store: &str) -> bool {
    #[cfg(feature = "keychain")]
    {
        return entry(store).map(|e| e.delete_credential().is_ok()).unwrap_or(false);
    }
    #[cfg(not(feature = "keychain"))]
    {
        let _ = store;
        false
    }
}
