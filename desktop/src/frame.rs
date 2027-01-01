//! The parts only Windows has: the title bar in the colour of the paper, PDFs, and where a dropped file came from.
use tauri::WebviewWindow;

type Rgb = (u8, u8, u8);

/// Windows 11 takes the colour; Windows 10 only light or dark.
#[tauri::command]
#[cfg_attr(not(windows), allow(unused_variables))]
pub fn colour_frame(window: WebviewWindow, paper: Rgb, ink: Rgb) {
    #[cfg(windows)]
    {
        use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR, DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWINDOWATTRIBUTE};
        let Ok(hwnd) = window.hwnd() else { return };
        let set = |what: DWMWINDOWATTRIBUTE, value: u32| unsafe {
            let _ = DwmSetWindowAttribute(hwnd, what, &value as *const u32 as *const _, 4);
        };
        let number = |(r, g, b): Rgb| u32::from_le_bytes([r, g, b, 0]);
        let sum = |(r, g, b): Rgb| r as u32 + g as u32 + b as u32;
        set(DWMWA_USE_IMMERSIVE_DARK_MODE, (sum(paper) < sum(ink)) as u32);
        set(DWMWA_CAPTION_COLOR, number(paper));
        set(DWMWA_TEXT_COLOR, number(ink));
    }
}

/// The page as a PDF, in base64. The print window would add its own header, footer and a few more steps.
#[tauri::command]
#[cfg_attr(not(windows), allow(unused_variables))]
pub async fn print_pdf(window: WebviewWindow) -> Result<String, String> {
    #[cfg(windows)]
    {
        use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
        use windows::core::HSTRING;
        let (send, mut answer) = tauri::async_runtime::channel(1);
        let ask = move |webview: tauri::webview::PlatformWebview| unsafe {
            let failed = send.clone();
            let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |result, json| {
                let _ = send.try_send(result.map(|()| json).map_err(|e| e.to_string()));
                Ok(())
            }));
            let wishes = HSTRING::from(r#"{"preferCSSPageSize":true,"printBackground":true,"generateTaggedPDF":true,"generateDocumentOutline":true}"#);
            let asked = webview.controller().CoreWebView2().and_then(|core| core.CallDevToolsProtocolMethod(&HSTRING::from("Page.printToPDF"), &wishes, &handler));
            if let Err(e) = asked {
                let _ = failed.try_send(Err(e.to_string()));
            }
        };
        window.with_webview(ask).map_err(|e| e.to_string())?;
        let json = answer.recv().await.ok_or("no answer")??;
        let mut json: serde_json::Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
        match json["data"].take() {
            serde_json::Value::String(data) => Ok(data),
            _ => Err("no data".into()),
        }
    }
    #[cfg(not(windows))]
    Err("only on Windows".into())
}

/// Answers the page's `{ file: id }` with the path of the file sent along, as `desktop.found(id, path)`.
#[cfg_attr(not(windows), allow(unused_variables))]
pub fn tell_paths(window: &WebviewWindow) {
    #[cfg(windows)]
    {
        use webview2_com::{take_pwstr, Microsoft::Web::WebView2::Win32::*, WebMessageReceivedEventHandler};
        use windows::core::{Interface, PWSTR};
        let page = window.clone();
        let _ = window.with_webview(move |webview| unsafe {
            let Ok(core) = webview.controller().CoreWebView2() else { return };
            let handler = WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut message = PWSTR::null();
                args.WebMessageAsJson(&mut message)?;
                let message: serde_json::Value = serde_json::from_str(&take_pwstr(message)).unwrap_or_default();
                let Some(id) = message["file"].as_u64() else { return Ok(()) };
                let path = (|| {
                    let files = args.cast::<ICoreWebView2WebMessageReceivedEventArgs2>()?.AdditionalObjects()?;
                    let mut path = PWSTR::null();
                    files.GetValueAtIndex(0)?.cast::<ICoreWebView2File>()?.Path(&mut path)?;
                    Ok::<_, windows::core::Error>(take_pwstr(path))
                })();
                let path = serde_json::json!(path.ok().filter(|p| !p.is_empty()));
                let _ = page.eval(format!("desktop.found({id}, {path})"));
                Ok(())
            }));
            let mut token = Default::default();
            let _ = core.add_WebMessageReceived(&handler, &mut token);
        });
    }
}
