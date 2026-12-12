//! Project files: list, read and write the files of the open project, read
//! Lean sources outside it (for go-to-definition into Lean's own library),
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
    /// Files relative to `root`, with `/` separators: `.lean` sources plus the
    /// lakefile, lean-toolchain and Markdown notes.
    files: Vec<String>,
    /// `.lean` files of the project's Lake packages (`.lake/packages/...`),
    /// read only to learn the Arabic words they declare. Big libraries
    /// such as Mathlib are left out.
    packages: Vec<String>,
    /// True when the folder has a lakefile or a lean-toolchain.
    lake: bool,
    /// When a source file was opened rather than a folder: its path relative
    /// to `root`, with `/` separators.
    #[serde(skip_serializing_if = "Option::is_none")]
    file: Option<String>,
}

/// Folders that never hold the user's own sources.
const SKIP: &[&str] = &[".lake", ".git", "build", "lake-packages", "node_modules", "target"];

/// Lake packages that are large and declare no AlBurhan syntax.
const BIG_PACKAGES: &[&str] = &[
    "mathlib", "batteries", "aesop", "Qq", "proofwidgets", "plausible", "LeanSearchClient",
    "importGraph", "Cli", "lean4-cli", "std", "doc-gen4", "verso",
];

/// A file Lean checks: `.lean`, or `.brhn` (AlBurhan: a Lean file that starts
/// with `import AlBurhan`).
fn is_source(name: &str) -> bool {
    name.ends_with(".lean") || name.ends_with(".brhn")
}

fn shown(name: &str) -> bool {
    is_source(name)
        || name.ends_with(".md")
        || name == "lakefile.toml"
        || name == "lean-toolchain"
}

fn is_lake_project(dir: &Path) -> bool {
    ["lakefile.lean", "lakefile.toml", "lean-toolchain"]
        .iter()
        .any(|f| dir.join(f).is_file())
}

fn collect(root: &Path, dir: &Path, depth: usize, out: &mut Vec<String>) {
    collect_matching(root, dir, depth, out, &shown)
}

fn collect_matching(
    root: &Path,
    dir: &Path,
    depth: usize,
    out: &mut Vec<String>,
    keep: &dyn Fn(&str) -> bool,
) {
    if depth > 10 || out.len() > 3000 {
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
                collect_matching(root, &path, depth + 1, out, keep);
            }
        } else if keep(&name) {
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

/// Resolve a path given by the webview (relative to the project, with `/`)
/// and refuse anything outside the project. The file and its folders may
/// not exist yet (a new file).
fn inside_project(root: &Path, path: &str) -> Result<PathBuf, String> {
    use std::path::Component;
    let rel = Path::new(path);
    if rel.is_absolute()
        || rel
            .components()
            .any(|c| !matches!(c, Component::Normal(_) | Component::CurDir))
    {
        return Err("this file is outside the open project".into());
    }
    let root = fs::canonicalize(root).map_err(|e| e.to_string())?;
    let candidate = root.join(rel);
    // Follow links in the part that exists, and check it is still inside.
    let mut existing = candidate.as_path();
    while !existing.exists() {
        existing = existing.parent().ok_or("bad path")?;
    }
    let real = fs::canonicalize(existing).map_err(|e| e.to_string())?;
    if !real.starts_with(&root) {
        return Err("this file is outside the open project".into());
    }
    Ok(candidate)
}

fn info_for(root: &Path) -> ProjectInfo {
    let mut files = Vec::new();
    collect(root, root, 0, &mut files);
    let mut packages = Vec::new();
    if let Ok(entries) = fs::read_dir(root.join(".lake").join("packages")) {
        let mut entries: Vec<_> = entries.flatten().collect();
        entries.sort_by_key(|e| e.file_name());
        for e in entries {
            let name = e.file_name().to_string_lossy().into_owned();
            if e.path().is_dir() && !BIG_PACKAGES.iter().any(|b| b.eq_ignore_ascii_case(&name)) {
                collect_matching(root, &e.path(), 0, &mut packages, &|n: &str| n.ends_with(".lean"));
            }
        }
    }
    packages.truncate(1500);
    ProjectInfo {
        root: root.to_string_lossy().into_owned(),
        files,
        packages,
        lake: is_lake_project(root),
        file: None,
    }
}

/// The Lake project that holds `dir`: `dir` itself, or the nearest parent
/// folder with a lakefile (so opening a sub-folder still opens the project).
pub fn project_root_for(dir: &Path) -> PathBuf {
    if is_lake_project(dir) {
        return dir.to_path_buf();
    }
    let mut cur = dir.parent();
    while let Some(p) = cur {
        if is_lake_project(p) {
            return p.to_path_buf();
        }
        cur = p.parent();
    }
    dir.to_path_buf()
}

#[tauri::command]
pub fn project_info(project: State<'_, ProjectState>) -> Result<ProjectInfo, String> {
    let root = current_root(&project)?;
    Ok(info_for(&root))
}

#[tauri::command]
pub fn open_project(project: State<'_, ProjectState>, path: String) -> Result<ProjectInfo, String> {
    let given = PathBuf::from(&path);
    // A .lean or .brhn file opens the project that holds it, and the file.
    let picked_file = given.is_file();
    if picked_file && !is_source(&path) {
        return Err("only .lean and .brhn files open a project".into());
    }
    if !picked_file && !given.is_dir() {
        return Err(format!("not a folder: {path}"));
    }
    let real = strip_verbatim(fs::canonicalize(&given).unwrap_or(given));
    let dir = if picked_file { real.parent().map(Path::to_path_buf).unwrap_or_else(|| real.clone()) } else { real.clone() };
    let root = strip_verbatim(project_root_for(&dir));
    *project.root.lock().unwrap() = Some(root.clone());
    let mut info = info_for(&root);
    if picked_file {
        if let Ok(rel) = real.strip_prefix(&root) {
            let parts: Vec<_> = rel
                .components()
                .map(|c| c.as_os_str().to_string_lossy().into_owned())
                .collect();
            info.file = Some(parts.join("/"));
        }
    }
    Ok(info)
}

/// `canonicalize` on Windows gives `\\?\C:\...`; Lean and the URIs want `C:\...`.
fn strip_verbatim(p: PathBuf) -> PathBuf {
    let s = p.to_string_lossy();
    if let Some(rest) = s.strip_prefix(r"\\?\") {
        if !rest.starts_with("UNC") {
            return PathBuf::from(rest.to_string());
        }
    }
    p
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
    let target = inside_project(&root, &path)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(target, contents).map_err(|e| e.to_string())
}

/// A path inside the project that is not the project folder itself.
fn inside_not_root(root: &Path, path: &str) -> Result<PathBuf, String> {
    let target = inside_project(root, path)?;
    let root = fs::canonicalize(root).map_err(|e| e.to_string())?;
    if target == root || path.trim_matches(|c| c == '/' || c == '\\' || c == '.').is_empty() {
        return Err("this is the project folder itself".into());
    }
    Ok(target)
}

/// Make a new, empty folder in the project.
#[tauri::command]
pub fn create_folder(project: State<'_, ProjectState>, path: String) -> Result<(), String> {
    let root = current_root(&project)?;
    let target = inside_not_root(&root, &path)?;
    if target.exists() {
        return Err("a file or folder with this name already exists".into());
    }
    fs::create_dir_all(target).map_err(|e| e.to_string())
}

/// Delete a file, or a folder with everything in it. Katib asks first.
#[tauri::command]
pub fn delete_path(project: State<'_, ProjectState>, path: String) -> Result<(), String> {
    let root = current_root(&project)?;
    let target = inside_not_root(&root, &path)?;
    let meta = fs::symlink_metadata(&target).map_err(|e| e.to_string())?;
    if meta.is_dir() {
        fs::remove_dir_all(target).map_err(|e| e.to_string())
    } else {
        fs::remove_file(target).map_err(|e| e.to_string())
    }
}

/// Rename or move a file or folder inside the project. Refuses to overwrite.
#[tauri::command]
pub fn rename_path(project: State<'_, ProjectState>, from: String, to: String) -> Result<(), String> {
    let root = current_root(&project)?;
    let source = inside_not_root(&root, &from)?;
    let target = inside_not_root(&root, &to)?;
    if !source.exists() {
        return Err("the file to rename was not found".into());
    }
    // On Windows, a change of letter case only is a rename of the same file.
    let same = fs::canonicalize(&source).ok() == fs::canonicalize(&target).ok();
    if target.exists() && !same {
        return Err("a file or folder with the new name already exists".into());
    }
    if target.starts_with(&source) && target != source {
        return Err("a folder cannot move inside itself".into());
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::rename(source, target).map_err(|e| e.to_string())
}

/// Read a Lean source outside the project, such as Lean's own library or a
/// package, so go-to-definition can show it. Only `.lean` files, read-only.
#[tauri::command]
pub fn read_external_file(path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    if !p.is_absolute() || p.extension().and_then(|e| e.to_str()) != Some("lean") || !p.is_file() {
        return Err("only Lean source files can be opened this way".into());
    }
    fs::read_to_string(p).map_err(|e| e.to_string())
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
/// 1. `ALBURHAN_PROJECT` or the first command-line argument, if it is a folder.
/// 2. Development builds: `examples/hello` in the source tree.
/// 3. Installed app: `Documents/AlBurhan/hello`, copied from the bundled
///    starter project the first time.
pub fn initial_project(app: &AppHandle) -> Option<PathBuf> {
    let from_env = std::env::var("ALBURHAN_PROJECT").ok().map(PathBuf::from);
    let from_arg = std::env::args().nth(1).map(PathBuf::from);
    for p in [from_env, from_arg].into_iter().flatten() {
        if p.is_dir() {
            let p = fs::canonicalize(&p).map(strip_verbatim).unwrap_or(p);
            return Some(project_root_for(&p));
        }
    }
    if cfg!(debug_assertions) {
        let dev = Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/hello");
        if dev.is_dir() {
            return fs::canonicalize(dev).ok();
        }
    }
    let docs = app.path().document_dir().ok()?.join("AlBurhan").join("hello");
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
        let root = std::env::temp_dir().join("alburhan-test-root");
        fs::create_dir_all(root.join("Sub")).unwrap();
        assert!(inside_project(&root, "Sub/A.lean").is_ok());
        assert!(inside_project(&root, "New/Folder/B.lean").is_ok());
        assert!(inside_project(&root, "../escape.lean").is_err());
        assert!(inside_project(&root, "Sub/../../escape.lean").is_err());
    }

    #[test]
    fn never_touches_the_project_folder_itself() {
        let dir = std::env::temp_dir().join("katib-root-test");
        fs::create_dir_all(dir.join("A")).unwrap();
        assert!(inside_not_root(&dir, "").is_err());
        assert!(inside_not_root(&dir, ".").is_err());
        assert!(inside_not_root(&dir, "./").is_err());
        assert!(inside_not_root(&dir, "A").is_ok());
        assert!(inside_not_root(&dir, "A/../..").is_err());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn works_with_spaces_in_folder_names() {
        // Like C:\Users\hp UCGS.ma\Desktop\Lean arabic on Windows.
        let base = std::env::temp_dir().join("hp UCGS.ma").join("Lean arabic");
        fs::create_dir_all(base.join("AlBurhan Core")).unwrap();
        fs::write(base.join("lakefile.toml"), "name = \"x\"\n").unwrap();
        fs::write(base.join("AlBurhan Core").join("أساس.lean"), "-- x\n").unwrap();
        let info = info_for(&base);
        assert!(info.lake);
        assert!(info.files.contains(&"AlBurhan Core/أساس.lean".to_string()));
        assert!(info.files.contains(&"lakefile.toml".to_string()));
        assert_eq!(project_root_for(&base.join("AlBurhan Core")), base);
        assert!(inside_project(&base, "AlBurhan Core/أساس.lean").is_ok());
    }
}
