//! Project files: list, read and write `.lean` files inside the open project,
//! and set up the starter project on first run.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::ProjectState;

#[derive(Serialize)]
pub struct ProjectInfo {
    /// Absolute path of the project folder.
    root: String,
    /// `.lean` files, relative to `root`, with `/` separators.
    files: Vec<String>,
}

/// Folders that never hold the user's own sources.
const SKIP: &[&str] = &[".lake", ".git", "build", "lake-packages", "node_modules", "target"];

fn collect(root: &Path, dir: &Path, depth: usize, out: &mut Vec<String>) {
    if depth > 8 || out.len() > 2000 {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = entries.flatten().collect();
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if path.is_dir() {
            if !SKIP.contains(&name.as_str()) && !name.starts_with('.') {
                collect(root, &path, depth + 1, out);
            }
        } else if name.ends_with(".lean") {
            if let Ok(rel) = path.strip_prefix(root) {
                let parts: Vec<_> = rel
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy().into_owned())
                    .collect();
                out.push(parts.join("/"));
            }
        }
    }
}

fn current_root(project: &State<'_, ProjectState>) -> Result<PathBuf, String> {
    project
        .root
        .lock()
        .unwrap()
        .clone()
        .ok_or_else(|| "no project is open".to_string())
}

/// Resolve a path given by the webview and refuse anything outside the project.
fn inside_project(root: &Path, path: &str) -> Result<PathBuf, String> {
    let candidate = {
        let p = PathBuf::from(path);
        if p.is_absolute() { p } else { root.join(p) }
    };
    let root = fs::canonicalize(root).map_err(|e| e.to_string())?;
    // The file may not exist yet, so canonicalize its folder.
    let parent = candidate.parent().ok_or("bad path")?;
    let parent = fs::canonicalize(parent).map_err(|e| e.to_string())?;
    if !parent.starts_with(&root) {
        return Err("this file is outside the open project".into());
    }
    Ok(parent.join(candidate.file_name().ok_or("bad path")?))
}

#[tauri::command]
pub fn project_info(project: State<'_, ProjectState>) -> Result<ProjectInfo, String> {
    let root = current_root(&project)?;
    let mut files = Vec::new();
    collect(&root, &root, 0, &mut files);
    Ok(ProjectInfo { root: root.to_string_lossy().into_owned(), files })
}

#[tauri::command]
pub fn open_project(project: State<'_, ProjectState>, path: String) -> Result<ProjectInfo, String> {
    let dir = PathBuf::from(&path);
    if !dir.is_dir() {
        return Err(format!("not a folder: {path}"));
    }
    *project.root.lock().unwrap() = Some(dir);
    project_info(project)
}

#[tauri::command]
pub fn read_text_file(project: State<'_, ProjectState>, path: String) -> Result<String, String> {
    let root = current_root(&project)?;
    fs::read_to_string(inside_project(&root, &path)?).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_text_file(
    project: State<'_, ProjectState>,
    path: String,
    contents: String,
) -> Result<(), String> {
    let root = current_root(&project)?;
    fs::write(inside_project(&root, &path)?, contents).map_err(|e| e.to_string())
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.path().is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

/// Which project to open at start.
///
/// 1. `BURHAN_PROJECT` or the first command-line argument, if it is a folder.
/// 2. Development builds: `examples/hello` in the source tree.
/// 3. Installed app: `Documents/Burhan/hello`, copied from the bundled
///    starter project the first time.
pub fn initial_project(app: &AppHandle) -> Option<PathBuf> {
    let from_env = std::env::var("BURHAN_PROJECT").ok().map(PathBuf::from);
    let from_arg = std::env::args().nth(1).map(PathBuf::from);
    for p in [from_env, from_arg].into_iter().flatten() {
        if p.is_dir() {
            return Some(p);
        }
    }
    if cfg!(debug_assertions) {
        let dev = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/hello");
        if dev.is_dir() {
            return fs::canonicalize(dev).ok();
        }
    }
    let docs = app.path().document_dir().ok()?.join("Burhan").join("hello");
    if !docs.is_dir() {
        let bundled = app.path().resource_dir().ok()?.join("examples").join("hello");
        copy_dir(&bundled, &docs).ok()?;
    }
    Some(docs)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_paths_outside_the_project() {
        let root = std::env::temp_dir().join("burhan-test-root");
        fs::create_dir_all(root.join("Sub")).unwrap();
        assert!(inside_project(&root, "Sub/A.lean").is_ok());
        assert!(inside_project(&root, "../escape.lean").is_err());
    }
}
