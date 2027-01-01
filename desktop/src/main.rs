// The window around the editor. The page is the same one the website has; what it gets here is files:
// real paths, so nothing has to be allowed again and a double click on a .md can open it.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod disk;
mod frame;

use std::sync::atomic::{AtomicBool, Ordering};
use std::{sync::Mutex, thread, time::Duration};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{Manager, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_window_state::StateFlags;

/// The file this window was started with. Given out once, so a reload does not open it again.
struct Given(Mutex<Option<String>>);
/// Whether the page has answered the last request to close.
struct Answered(AtomicBool);

#[tauri::command]
fn opened(given: State<Given>) -> Option<String> {
    given.0.lock().unwrap().take()
}

#[tauri::command]
fn closing(answered: State<Answered>) {
    answered.0.store(true, Ordering::SeqCst);
}

#[tauri::command]
fn close_window(window: WebviewWindow) {
    let _ = window.destroy();
}

fn open_outside(url: &Url) {
    if matches!(url.scheme(), "http" | "https" | "mailto") {
        let _ = open::that_detached(url.as_str());
    }
}

/// The page itself. Anything else a link leads to belongs in the browser.
fn is_ours(url: &Url) -> bool {
    url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost")
}

fn need_webview() {
    let page = "https://developer.microsoft.com/microsoft-edge/webview2/";
    let answer = rfd::MessageDialog::new()
        .set_title("文匣 Folio")
        .set_description("这台电脑缺少微软的 WebView2 组件，文匣要用它来显示界面。点“确定”打开微软的下载页。\n\nFolio needs Microsoft WebView2, which this computer does not have. Press OK to open Microsoft's download page.")
        .set_buttons(rfd::MessageButtons::OkCancel)
        .show();
    if answer == rfd::MessageDialogResult::Ok {
        let _ = open::that_detached(page);
    }
}

fn main() {
    if tauri::webview_version().is_err() {
        return need_webview();
    }
    let given = std::env::args_os().nth(1).map(std::path::PathBuf::from).and_then(|p| std::path::absolute(p).ok());
    let given = given.filter(|p| p.is_file()).map(|p| p.to_string_lossy().into_owned());

    tauri::Builder::default()
        // Not the place on the screen: a second window would cover the first exactly.
        .plugin(tauri_plugin_window_state::Builder::new().with_state_flags(StateFlags::SIZE | StateFlags::MAXIMIZED).build())
        .manage(Given(Mutex::new(given)))
        .manage(Answered(AtomicBool::new(false)))
        .invoke_handler(tauri::generate_handler![
            opened,
            closing,
            close_window,
            disk::pick_open,
            disk::pick_save,
            disk::pick_folder,
            disk::stat,
            disk::read_file,
            disk::write_file,
            disk::remove_file,
            disk::make_folder,
            frame::colour_frame,
            frame::print_pdf,
        ])
        .setup(|app| {
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("文匣")
                .inner_size(1120.0, 800.0)
                .min_inner_size(380.0, 320.0)
                .prevent_overflow()
                .center()
                // Shown once there is something to see, so a dark page does not begin with a white flash.
                .visible(false)
                // Files dropped on the window go to the page, which also lets text be dragged about in it.
                .disable_drag_drop_handler()
                .initialization_script(include_str!("bridge.js"))
                .on_document_title_changed(|window, title| {
                    let _ = window.set_title(&title);
                })
                .on_navigation(|url| {
                    let ours = is_ours(url);
                    if !ours {
                        open_outside(url);
                    }
                    ours
                })
                .on_new_window(|url, _| {
                    open_outside(&url);
                    NewWindowResponse::Deny
                })
                .on_page_load(|window, page| {
                    if page.event() == PageLoadEvent::Finished && !window.is_visible().unwrap_or(true) {
                        let _ = window.show();
                        let _ = window.set_focus();
                    }
                })
                .build()?;
            frame::tell_paths(&window);
            Ok(())
        })
        .on_window_event(|window, event| {
            let WindowEvent::CloseRequested { api, .. } = event else { return };
            let Some(page) = window.app_handle().get_webview_window(window.label()) else { return };
            // The page puts away the last words first, or asks about them.
            api.prevent_close();
            window.state::<Answered>().0.store(false, Ordering::SeqCst);
            let _ = page.eval("desktop.closing()");
            thread::spawn(move || {
                thread::sleep(Duration::from_secs(3));
                if !page.state::<Answered>().0.load(Ordering::SeqCst) {
                    let _ = page.destroy();
                }
            });
        })
        .run(tauri::generate_context!())
        .expect("the window could not be opened");
}
