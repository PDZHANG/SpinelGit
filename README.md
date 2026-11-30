<p align="center">
  <img src="public/spinel.svg" width="80" height="80" alt="SpinelGit logo" />
</p>

# SpinelGit

**A focused Git desktop client for Linux.**

English · [简体中文](README.zh-CN.md)

SpinelGit brings a GitHub Desktop-inspired workflow to Linux: review changes, write commits, manage branches, and sync with your remotes in one compact workspace. Built with Tauri, React, and Rust, it uses your system WebView and Git installation.

## Why SpinelGit?

- **A workspace that stays out of your way.** Changes and History on the left, a readable diff on the right, and your next commit always within reach.
- **A lean desktop foundation.** Tauri uses the system WebView, with Rust handling Git operations. The installed app runs without Node.js or a development server.
- **Your existing Git setup.** Work with local repositories and configured remotes, using your system Git credentials, SSH agent, hooks, and signing configuration.
- **Careful with your work.** File selection leaves the staging area untouched until you commit. Branch switches check for local changes, and pulls use fast-forward updates with clear feedback when they cannot proceed.

## What you can do

| Feature         | Details                                                                                                                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Switch projects | Keep a searchable list of local repositories, switch from the toolbar, and return to the last project after restarting.                                |
| Review changes  | Filter files, inspect staged, unstaged, or combined changes, and switch between unified and split diffs.                                               |
| Make commits    | Select files, write a summary and description, and keep a separate draft for each repository. Configure the repository author in Preferences.          |
| Explore history | Browse commits, changed files, and diffs side by side in resizable panes, with lazy history loading and a virtualized commit list.                     |
| Manage branches | Search local and remote branches, create a branch from a chosen base, and switch with checks for local changes and other worktrees.                    |
| Sync remotes    | Fetch updates, pull the current upstream with fast-forward only, push new commits, or publish a branch. Fetch and Pull share one context-aware button. |
| Make it yours   | Choose light or dark mode, with independent commit drafts and working selections for each repository.                                                  |

Commits include **all current changes in each selected file**. Existing staged or partially staged changes in unselected files are preserved. Selecting files does not immediately stage them.

Pull stops when histories have diverged or local files would be overwritten. Staged changes must be committed before pulling; non-overlapping unstaged changes can remain in the working tree. Git diagnostics stay available so you can see what needs attention.

## Get started on Linux

Arch Linux and Arch-based systems are the primary target. The setup script also supports Debian and Ubuntu; runtime compatibility depends on the target system's native libraries.

### Build and run

Development requires Node.js **22.12 or newer**, pnpm, Rust stable, and the Linux native dependencies. The setup script installs missing tools on Arch and provides the native dependencies on Debian / Ubuntu. Use the environment check to identify anything else that needs installing.

```bash
git clone https://github.com/PDZHANG/SpinelGit.git
cd SpinelGit
bash scripts/install-linux-deps.sh
bash scripts/doctor.sh
pnpm install
pnpm tauri dev
```

The dependency installer may request administrator privileges for system packages. Run pnpm and Cargo as your normal user. If Cargo is installed but missing from your shell's PATH, run `source "$HOME/.cargo/env"` first.

### Build a standalone app

Once the development dependencies are installed:

```bash
pnpm package:linux
```

The `releases/` directory contains the native executable, a `.tar.gz` archive, an AppImage, build information, and SHA256 checksums. These files are generated locally.

- **Native app:** run `./releases/spinel-git`, or extract the archive and run `SpinelGit/spinel-git`. It uses the system Git, GTK 3, and WebKitGTK 4.1.
- **AppImage:** make the file executable if needed, then launch it from your file manager or terminal. System Git is still required.

Packaged builds run without pnpm, Cargo, or a development server. See the [Linux guide](docs/development.md) for dependency details and troubleshooting.

To install the native build for your user and add an application-menu entry, run `pnpm install:linux` after packaging. Updates replace the executable and refresh desktop icons.

## Your first commit

1. Choose **Open repository** and select an existing local Git repository.
2. Review the **Changes** tab and select the files you want to commit.
3. Enter a summary, optionally add a description, and commit. If needed, set the repository author in **Preferences**.
4. Use **Fetch** to check the remote. When incoming commits are known, the same button becomes **Pull**. After handling incoming updates, use **Push** to send outgoing commits; a new branch uses **Publish branch**.

Use **Current branch** to create or switch branches, **History** to review recent commits, and return to the app to automatically refresh local changes made by another tool. **Ctrl R** remains available for a manual refresh. Drag the dividers to resize the panes; widths are remembered separately for Changes and History. Double-click a divider to reset widths.

Open each project once with **Open repository**. After that, use **Current repository** to search by name or path and switch directly. The list and last project survive restarts; removing an entry only removes it from the list. Switching projects keeps commit drafts separate and restores each project's file selection, filter, and diff scope during the session.

## Browser preview

```bash
pnpm dev
```

Open <http://localhost:1420> to explore the interface. The browser preview is labeled **Demo workspace** and uses sample data. Local repository access and real Git operations are available in the desktop app.

## For contributors

The frontend uses React and TypeScript, the desktop shell uses Tauri 2, and the Rust core calls system Git. Shared UI components and design tokens keep the workspace consistent across themes.

The [development guide](docs/development.md), [architecture](docs/architecture.md), and [design system](docs/design-system.md) describe setup, checks, and implementation conventions. These detailed documents are currently in Chinese.
