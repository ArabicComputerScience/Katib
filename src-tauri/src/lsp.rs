//! Bridge between the webview and Lean's language server.
//!
//! The server speaks LSP over stdin/stdout with `Content-Length` framing.
//! Every message read from the server is pushed, unchanged, to the webview
//! through a Tauri channel; the webview sends messages back with `lsp_send`.

use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
pub struct LspState {
    child: Mutex<Option<Child>>,
    stdin: Mutex<Option<ChildStdin>>,
    /// Increases on every start, so a late "exit" from an old server
    /// is not mistaken for the current one.
    generation: AtomicU64,
}

#[derive(Clone, Serialize)]
struct ExitEvent {
    generation: u64,
    code: Option<i32>,
}

#[derive(Clone, Serialize)]
pub struct StartInfo {
    generation: u64,
    command: String,
}

/// Work out which command starts the language server.
///
/// Order: `ALBURHAN_LSP_CMD` (a full command line, for testing), the Lean
/// toolchain bundled inside the app, `lake` on PATH, then `~/.elan/bin/lake`.
fn server_command(app: &AppHandle) -> (PathBuf, Vec<String>) {
    if let Ok(cmd) = std::env::var("ALBURHAN_LSP_CMD") {
        let mut parts = cmd.split_whitespace().map(String::from);
        if let Some(program) = parts.next() {
            return (PathBuf::from(program), parts.collect());
        }
    }
    let exe = if cfg!(windows) { "lake.exe" } else { "lake" };
    if let Ok(res) = app.path().resource_dir() {
        let bundled = res.join("toolchain").join("bin").join(exe);
        if bundled.exists() {
            return (bundled, vec!["serve".into()]);
        }
    }
    if let Some(found) = find_on_path(exe) {
        return (found, vec!["serve".into()]);
    }
    if let Ok(home) = app.path().home_dir() {
        let elan = home.join(".elan").join("bin").join(exe);
        if elan.exists() {
            return (elan, vec!["serve".into()]);
        }
    }
    (PathBuf::from(exe), vec!["serve".into()])
}

fn find_on_path(exe: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .map(|dir| dir.join(exe))
        .find(|p| p.is_file())
}

/// Read one LSP message (headers, blank line, body). `None` at end of stream.
fn read_message(reader: &mut impl BufRead) -> Option<String> {
    let mut length: Option<usize> = None;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).ok()? == 0 {
            return None;
        }
        let line = line.trim_end();
        if line.is_empty() {
            if length.is_some() {
                break;
            }
            continue;
        }
        if let Some((name, value)) = line.split_once(':') {
            if name.trim().eq_ignore_ascii_case("content-length") {
                length = value.trim().parse().ok();
            }
        }
    }
    let mut body = vec![0u8; length?];
    reader.read_exact(&mut body).ok()?;
    Some(String::from_utf8_lossy(&body).into_owned())
}

pub fn stop_server(state: &LspState) {
    state.stdin.lock().unwrap().take();
    if let Some(mut child) = state.child.lock().unwrap().take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[tauri::command]
pub fn lsp_start(
    app: AppHandle,
    state: State<'_, LspState>,
    project: State<'_, crate::ProjectState>,
    on_message: Channel<String>,
) -> Result<StartInfo, String> {
    stop_server(&state);
    let root = project
        .root
        .lock()
        .unwrap()
        .clone()
        .ok_or("no project is open")?;
    let (program, args) = server_command(&app);
    let mut cmd = Command::new(&program);
    cmd.args(&args)
        .current_dir(&root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd.spawn().map_err(|e| {
        format!("could not start {} {}: {e}", program.display(), args.join(" "))
    })?;

    let generation = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let stderr = child.stderr.take().ok_or("no stderr")?;
    *state.stdin.lock().unwrap() = child.stdin.take();
    *state.child.lock().unwrap() = Some(child);

    // Server -> webview.
    let app_out = app.clone();
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        while let Some(msg) = read_message(&mut reader) {
            if on_message.send(msg).is_err() {
                break;
            }
        }
        let code = app_out
            .state::<LspState>()
            .child
            .lock()
            .unwrap()
            .as_mut()
            .and_then(|c| c.try_wait().ok().flatten())
            .and_then(|s| s.code());
        let _ = app_out.emit("lsp-exit", ExitEvent { generation, code });
    });

    // Server log lines, shown in the log panel.
    let app_err = app.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            let _ = app_err.emit("lsp-stderr", line);
        }
    });

    Ok(StartInfo {
        generation,
        command: format!("{} {}", program.display(), args.join(" ")),
    })
}

#[tauri::command]
pub fn lsp_send(state: State<'_, LspState>, message: String) -> Result<(), String> {
    let mut guard = state.stdin.lock().unwrap();
    let stdin = guard.as_mut().ok_or("the language server is not running")?;
    let framed = format!("Content-Length: {}\r\n\r\n{}", message.len(), message);
    stdin
        .write_all(framed.as_bytes())
        .and_then(|_| stdin.flush())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn lsp_stop(state: State<'_, LspState>) {
    stop_server(&state);
}


#[cfg(test)]
mod tests {
    use super::read_message;
    use std::io::BufReader;

    #[test]
    fn reads_framed_messages_with_utf8() {
        let body = r#"{"x":"برهان ∀"}"#;
        let raw = format!(
            "Content-Length: {}\r\nContent-Type: application/vscode-jsonrpc\r\n\r\n{}Content-Length: 2\r\n\r\n{{}}",
            body.len(),
            body
        );
        let mut r = BufReader::new(raw.as_bytes());
        assert_eq!(read_message(&mut r).as_deref(), Some(body));
        assert_eq!(read_message(&mut r).as_deref(), Some("{}"));
        assert_eq!(read_message(&mut r), None);
    }
}
