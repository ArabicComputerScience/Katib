//! AlBurhan editor: the Rust core.
//!
//! The Rust side does three small things and nothing else:
//! 1. starts Lean's language server (`lake serve`) and pipes LSP messages
//!    between it and the webview (see `lsp.rs`),
//! 2. reads and writes source files inside the open project (see `files.rs`),
//! 3. on first run, copies the bundled starter project to the user's
//!    Documents folder.

mod files;
mod lsp;

use std::path::PathBuf;
use std::sync::Mutex;
use tauri::Manager;

/// The project folder that is open right now.
pub struct ProjectState {
    pub root: Mutex<Option<PathBuf>>,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(lsp::LspState::default())
        .manage(ProjectState { root: Mutex::new(None) })
        .setup(|app| {
            let start = files::initial_project(app.handle());
            if let Some(dir) = start {
                *app.state::<ProjectState>().root.lock().unwrap() = Some(dir);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            lsp::lsp_start,
            lsp::lsp_send,
            lsp::lsp_stop,
            files::project_info,
            files::open_project,
            files::read_text_file,
            files::write_text_file,
            files::read_external_file,
            files::create_folder,
            files::delete_path,
            files::rename_path,
        ])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                lsp::stop_server(&window.app_handle().state::<lsp::LspState>());
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running the AlBurhan editor");
}
