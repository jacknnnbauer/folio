//! Files, by path.
use rfd::AsyncFileDialog;
use serde::Serialize;
use std::{fs, io, io::Write, path::Path, time::UNIX_EPOCH};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::WebviewWindow;

/// What went wrong, in the browser's own words, so the page can treat it as it always has.
#[derive(Serialize)]
pub struct Trouble {
    name: &'static str,
    message: String,
}
impl From<io::Error> for Trouble {
    fn from(e: io::Error) -> Self {
        let name = if e.kind() == io::ErrorKind::NotFound { "NotFoundError" } else { "NoModificationAllowedError" };
        Trouble { name, message: e.to_string() }
    }
}
type Answer<T> = Result<T, Trouble>;

#[derive(Serialize)]
pub struct Stat {
    folder: bool,
    modified: u64,
}

fn chosen(file: Option<rfd::FileHandle>) -> Option<String> {
    file.map(|f| f.path().to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn pick_open(window: WebviewWindow, label: String, extensions: Vec<String>) -> Option<String> {
    chosen(AsyncFileDialog::new().set_parent(&window).add_filter(label, &extensions).pick_file().await)
}

#[tauri::command]
pub async fn pick_save(window: WebviewWindow, name: String, label: String, extensions: Vec<String>) -> Option<String> {
    chosen(AsyncFileDialog::new().set_parent(&window).set_file_name(name).add_filter(label, &extensions).save_file().await)
}

#[tauri::command]
pub async fn pick_folder(window: WebviewWindow) -> Option<String> {
    chosen(AsyncFileDialog::new().set_parent(&window).pick_folder().await)
}

fn modified(about: &fs::Metadata) -> io::Result<u64> {
    Ok(about.modified()?.duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64)
}

#[tauri::command]
pub async fn stat(path: String) -> Answer<Stat> {
    let about = fs::metadata(path)?;
    Ok(Stat { folder: about.is_dir(), modified: modified(&about)? })
}

#[tauri::command]
pub async fn read_file(path: String) -> Answer<Response> {
    Ok(Response::new(fs::read(path)?))
}

/// The contents are the body of the request and the path is a header, so nothing is turned into JSON on the way.
/// Answers with the date of what was written here, which looking afterwards could not tell from someone else's change.
#[tauri::command]
pub async fn write_file(request: Request<'_>) -> Answer<u64> {
    let bad = || Trouble { name: "TypeError", message: "no path or no contents".into() };
    let path = request.headers().get("path").and_then(|p| p.to_str().ok()).ok_or_else(bad)?;
    let path = percent_encoding::percent_decode_str(path).decode_utf8().map_err(|_| bad())?;
    let date = match request.body() {
        InvokeBody::Raw(bytes) => write(Path::new(&*path), bytes)?,
        InvokeBody::Json(list) => write(Path::new(&*path), &serde_json::from_value::<Vec<u8>>(list.clone()).map_err(|_| bad())?)?,
    };
    Ok(date)
}

#[tauri::command]
pub async fn remove_file(path: String) -> Answer<()> {
    Ok(fs::remove_file(path)?)
}

#[tauri::command]
pub async fn make_folder(path: String) -> Answer<()> {
    Ok(fs::create_dir_all(path)?)
}

/// Writes beside the file and then changes places, so a power cut leaves the old text or the new, never half.
fn write(path: &Path, bytes: &[u8]) -> io::Result<u64> {
    if !path.exists() {
        return fill(fs::File::create(path)?, bytes);
    }
    // A link stays a link: what it points at is written.
    let path = fs::canonicalize(path)?;
    if fs::metadata(&path)?.permissions().readonly() {
        return Err(io::Error::new(io::ErrorKind::PermissionDenied, "the file is read-only"));
    }
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let beside = path.with_file_name(format!("~{name}.{}.tmp", std::process::id()));
    let ready = fs::OpenOptions::new().write(true).create_new(true).open(&beside).and_then(|file| fill(file, bytes));
    if let Ok(date) = ready.and_then(|date| replace(&path, &beside).map(|()| date)) {
        return Ok(date);
    }
    // Some folders allow neither: then straight into the file, as Notepad does.
    let _ = fs::remove_file(&beside);
    fill(fs::OpenOptions::new().write(true).truncate(true).open(&path)?, bytes)
}

fn fill(mut file: fs::File, bytes: &[u8]) -> io::Result<u64> {
    file.write_all(bytes)?;
    file.sync_all()?;
    modified(&file.metadata()?)
}

/// Keeps the file's own permissions and its date of creation, which a plain rename would not.
#[cfg(windows)]
fn replace(path: &Path, with: &Path) -> io::Result<()> {
    use windows::{core::HSTRING, Win32::Storage::FileSystem::{ReplaceFileW, REPLACE_FILE_FLAGS}};
    unsafe { ReplaceFileW(&HSTRING::from(path), &HSTRING::from(with), None, REPLACE_FILE_FLAGS(0), None, None) }.map_err(io::Error::from)
}
#[cfg(not(windows))]
fn replace(path: &Path, with: &Path) -> io::Result<()> {
    fs::rename(with, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_new_and_old_files_and_leaves_nothing_behind() {
        let folder = std::env::temp_dir().join(format!("文匣 测试 {}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let file = folder.join("稿 子.md");
        write(&file, "一".as_bytes()).unwrap();
        let date = write(&file, "二二".as_bytes()).unwrap();
        assert_eq!(date, modified(&fs::metadata(&file).unwrap()).unwrap());
        assert_eq!(fs::read_to_string(&file).unwrap(), "二二");
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);

        let mut rights = fs::metadata(&file).unwrap().permissions();
        rights.set_readonly(true);
        fs::set_permissions(&file, rights.clone()).unwrap();
        assert!(write(&file, b"x").is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "二二");
        #[allow(clippy::permissions_set_readonly_false)]
        rights.set_readonly(false);
        fs::set_permissions(&file, rights).unwrap();
        fs::remove_dir_all(&folder).unwrap();
    }
}
