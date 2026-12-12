# Katib (كاتب)

An editor for **AlBurhan**, the Arabic programming language built on Lean 4, and
for plain Lean. It runs in your web browser, like Jupyter:

```
pip install alkatib
katib                      # opens the Lean project in this folder
katib "C:\Users\me\Desktop\Lean arabic"
katib example              # copies a small, fully Arabic example project
katib alburhan             # asks: Katib on this computer, or on GitHub Pages
```

`pip install alkatib` also installs `alburhan`, the AlBurhan library built
for its Lean version, and the `katib` command comes from that package: it
hands every word but `alburhan` to Katib. `.brhn` files therefore work in any
folder, even one without a lakefile: Katib gives Lean the AlBurhan library,
and, in a folder that names no Lean version, the version AlBurhan is built
with.

`katib` starts a small server on this computer only (127.0.0.1), with a secret
token in the address, and opens your browser on the project. The first time,
if Lean is missing, it offers to install elan (Lean's installer) and the Lean
version your project asks for in its `lean-toolchain` file.

Features: right-to-left Arabic and left-to-right Lean in the same editor, the
goals panel in Arabic, a warning when two names differ only by hamza, `\`
input for symbols, a file tree with tabs and a split view, go to definition and
references across files, a map of the project's modules, AlBurhan's keywords
learned from the project's own macros, and creating, renaming, moving and
deleting files with the imports updated.

Options: `--port N`, `--no-browser`, `--yes` (install Lean without asking).
Stop Katib with Ctrl+C.
