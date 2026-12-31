//! Windows: passwords of the sites in the Credential Manager. The service cannot reach it by itself and Windows has no
//! program that reads it, so the service starts this app (CredentialManager in apps/server/src/keyring.ts):
//!
//!   wp-assistant-app credential get <site>      the password on stdout, exit code 3 when there is none
//!   wp-assistant-app credential set <site>      the password from stdin
//!   wp-assistant-app credential delete <site>

use std::ffi::OsString;
use std::io::{Error, Read, Write};
use std::os::windows::ffi::OsStrExt;
use std::ptr::null_mut;
use windows_sys::Win32::Foundation::{ERROR_NOT_FOUND, FILETIME};
use windows_sys::Win32::Security::Credentials::{
    CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC,
};

const NOT_FOUND: i32 = 3;

fn wide(text: &OsString) -> Vec<u16> {
    text.encode_wide().chain([0]).collect()
}

/// The name in the Credential Manager.
fn target(site: &OsString) -> Vec<u16> {
    let mut name = OsString::from("wp-assistant:");
    name.push(site);
    wide(&name)
}

fn missing(err: &Error) -> bool {
    err.raw_os_error() == Some(ERROR_NOT_FOUND as i32)
}

fn get(site: &OsString) -> Result<Vec<u8>, Error> {
    let mut found: *mut CREDENTIALW = null_mut();
    // SAFETY: the name ends with 0; Windows allocates the credential, and it is freed after the copy.
    unsafe {
        if CredReadW(target(site).as_ptr(), CRED_TYPE_GENERIC, 0, &mut found) == 0 {
            return Err(Error::last_os_error());
        }
        let blob = (*found).CredentialBlob;
        let size = (*found).CredentialBlobSize as usize;
        let password = if blob.is_null() {
            Vec::new()
        } else {
            std::slice::from_raw_parts(blob, size).to_vec()
        };
        CredFree(found.cast());
        Ok(password)
    }
}

fn set(site: &OsString, password: &mut [u8]) -> Result<(), Error> {
    let (mut target, mut user) = (target(site), wide(site));
    let credential = CREDENTIALW {
        Flags: 0,
        Type: CRED_TYPE_GENERIC,
        TargetName: target.as_mut_ptr(),
        Comment: null_mut(),
        LastWritten: FILETIME {
            dwLowDateTime: 0,
            dwHighDateTime: 0,
        },
        CredentialBlobSize: password.len() as u32,
        CredentialBlob: password.as_mut_ptr(),
        Persist: CRED_PERSIST_LOCAL_MACHINE, // stays on this computer, also with a company account that roams
        AttributeCount: 0,
        Attributes: null_mut(),
        TargetAlias: null_mut(),
        UserName: user.as_mut_ptr(),
    };
    // SAFETY: everything that the credential points to lives until the end of this function.
    match unsafe { CredWriteW(&credential, 0) } {
        0 => Err(Error::last_os_error()),
        _ => Ok(()),
    }
}

fn delete(site: &OsString) -> Result<(), Error> {
    // SAFETY: the name ends with 0.
    match unsafe { CredDeleteW(target(site).as_ptr(), CRED_TYPE_GENERIC, 0) } {
        0 => Err(Error::last_os_error()).or_else(|e| if missing(&e) { Ok(()) } else { Err(e) }),
        _ => Ok(()),
    }
}

/// Returns the exit code.
pub fn run(args: &[OsString]) -> i32 {
    let done = match args {
        [action, site] if action == "get" => get(site).and_then(|password| std::io::stdout().write_all(&password)),
        [action, site] if action == "set" => {
            let mut password = Vec::new();
            std::io::stdin()
                .read_to_end(&mut password)
                .and_then(|_| set(site, &mut password))
        }
        [action, site] if action == "delete" => delete(site),
        _ => Err(Error::other("usage: credential get|set|delete <site>")),
    };
    match done {
        Ok(()) => 0,
        Err(err) if missing(&err) => NOT_FOUND,
        Err(err) => {
            eprintln!("{err}");
            1
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_password_is_stored_replaced_and_deleted() {
        let site = OsString::from(format!("test-{}-ä", std::process::id()));
        assert!(missing(&get(&site).unwrap_err()));
        for password in ["geheim", " äöü \"%$\\ 日本 "] {
            set(&site, &mut password.as_bytes().to_vec()).unwrap();
            assert_eq!(get(&site).unwrap(), password.as_bytes());
        }
        delete(&site).unwrap();
        delete(&site).unwrap(); // nothing left to delete
        assert_eq!(run(&["get".into(), site]), NOT_FOUND);
    }
}
