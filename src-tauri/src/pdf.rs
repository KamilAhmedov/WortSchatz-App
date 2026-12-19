//! "PDF olarak dışa aktar": WebView2 prints the page into a PDF file. The page shows
//! only its print view (a styled word table) while printing, so the PDF looks exactly
//! like the preview and needs no extra renderer or font files.

use std::path::Path;
use std::sync::mpsc;
use std::time::Duration;
use tauri::WebviewWindow;

#[cfg(windows)]
pub async fn print_to_pdf(window: &WebviewWindow, path: &Path, landscape: bool) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment6, ICoreWebView2_7, COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE, COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
    };
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{Interface, HSTRING};

    let (tx, rx) = mpsc::channel::<Result<(), String>>();
    let target = HSTRING::from(path.as_os_str());
    window
        .with_webview(move |wv| {
            let start = || -> windows::core::Result<()> {
                unsafe {
                    let core = wv.controller().CoreWebView2()?;
                    let core7: ICoreWebView2_7 = core.cast()?;
                    let env6: ICoreWebView2Environment6 = wv.environment().cast()?;
                    let settings = env6.CreatePrintSettings()?;
                    settings.SetOrientation(if landscape { COREWEBVIEW2_PRINT_ORIENTATION_LANDSCAPE } else { COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT })?;
                    settings.SetPageWidth(8.27)?;
                    settings.SetPageHeight(11.69)?;
                    settings.SetMarginTop(0.4)?;
                    settings.SetMarginBottom(0.45)?;
                    settings.SetMarginLeft(0.4)?;
                    settings.SetMarginRight(0.4)?;
                    settings.SetShouldPrintBackgrounds(true)?;
                    settings.SetShouldPrintHeaderAndFooter(false)?;
                    let done = tx.clone();
                    let handler = PrintToPdfCompletedHandler::create(Box::new(move |res, ok| {
                        let out = match res {
                            Err(e) => Err(format!("PDF oluşturulamadı: {e}")),
                            Ok(()) if !ok => Err("PDF oluşturulamadı (dosya açık olabilir)".to_string()),
                            Ok(()) => Ok(()),
                        };
                        let _ = done.send(out);
                        Ok(())
                    }));
                    core7.PrintToPdf(&target, &settings, &handler)
                }
            };
            if let Err(e) = start() {
                let _ = tx.send(Err(format!("PDF başlatılamadı: {e}")));
            }
        })
        .map_err(|e| format!("PDF başlatılamadı: {e}"))?;
    tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(Duration::from_secs(120)).unwrap_or_else(|_| Err("PDF oluşturma zaman aşımına uğradı".to_string()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(not(windows))]
pub async fn print_to_pdf(window: &WebviewWindow, _path: &Path, _landscape: bool) -> Result<(), String> {
    window.print().map_err(|e| e.to_string())
}
