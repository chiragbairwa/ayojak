# Ayojak

Ayojak is a local canvas for coding agents. Each box on the canvas is a live terminal running Claude Code, Codex or OpenCode in tmux. One **advisor** session is your single point of contact: it sends work to the **worker** sessions, watches them, and decides which ones may talk to each other.

- **Local.** The server listens on `127.0.0.1` only. The agents use your own logins.
- **Persistent.** The sessions live in tmux. Closing the window does not stop the work.
- **Guarded.** Pushes, deploys and gate approvals wait for your **Allow** or **Deny**.
- **Multi-machine.** Workers can run on remote hosts over SSH.
- **Two views.** Watch the live terminals, or the steps of each agent in Flow.

## Showcase

[`showcase/`](showcase/) is the product tour: the screens, how it works, features, the guard, install steps for every OS and the FAQ. It is a static page with no dependencies, ready for Vercel (deploy the folder as the root).

## Requirements

- **tmux.** All sessions run in tmux.
- **An agent CLI, logged in.** Claude Code is the default advisor and worker. Codex and OpenCode are optional.
- Linux or macOS. On Windows, the native app has an installer and tmux comes from [MSYS2](https://www.msys2.org/) (see the Windows steps below); the Bun app can also run in WSL with Ubuntu.

## Install

There are two builds of Ayojak:

- **The native desktop app** (Rust + GPUI) is the main app. It runs the console service in its own process and shows the canvas in a native window.
- **The Bun app** is the `ayojak` CLI with the browser interface, plus an optional Electrobun desktop wrapper.

Both use the same config folder, the same tmux sessions and the same web interface.

### The desktop app

The desktop app is the [latest release](https://github.com/chiragbairwa/agent-console/releases/latest). Download the file for your system:

| System | File |
|---|---|
| Debian, Ubuntu | `ayojak_<version>_amd64.deb` |
| Other Linux | `Ayojak-<version>-x86_64.AppImage` |
| macOS, Apple silicon | `Ayojak-<version>-darwin-arm64.dmg` |
| Windows, x64 | `Ayojak-<version>-windows-x64.msi` |

#### Debian or Ubuntu

1. Install tmux:

   ```bash
   sudo apt install tmux
   ```

2. Download the `.deb` and install it. Replace `<version>` with the version of the file:

   ```bash
   sudo apt install ~/Downloads/ayojak_<version>_amd64.deb
   ```

   The package installs the app, the `ayojak` command and the app-menu entry.

#### Linux AppImage

1. Install tmux:

   ```bash
   sudo apt install tmux        # Debian, Ubuntu
   sudo dnf install tmux        # Fedora
   sudo pacman -S tmux          # Arch
   ```

2. Download `Ayojak-<version>-x86_64.AppImage`.
3. Make it executable and run it:

   ```bash
   chmod +x ~/Downloads/Ayojak-*-x86_64.AppImage
   ~/Downloads/Ayojak-*-x86_64.AppImage
   ```

#### macOS (Apple silicon)

1. Install tmux with [Homebrew](https://brew.sh):

   ```bash
   brew install tmux
   ```

2. Download `Ayojak-<version>-darwin-arm64.dmg`, open it, and drag **Ayojak** to **Applications**.
3. The app is not signed with an Apple Developer ID, so macOS blocks it after a browser download. Run this one time:

   ```bash
   xattr -dr com.apple.quarantine "/Applications/Ayojak.app"
   ```

4. Give the app **Full Disk Access** before the first start:
   1. Open **System Settings** → **Privacy & Security** → **Full Disk Access**.
   2. Click **+** and choose **/Applications/Ayojak.app**.
   3. Turn on the switch next to **Ayojak**.
   4. If Ayojak is open, quit it and open it again.

   macOS protects Desktop, Documents, Downloads and other folders. Without Full Disk Access, the sessions, the folder chooser and the **Files** viewer cannot read them. A session then stops with "macOS blocks access to …".

5. To use the `ayojak` command in a terminal too, download `ayojak-<version>-darwin-arm64.tar.gz` and unpack it into `~/.local/bin`:

   ```bash
   mkdir -p ~/.local/bin
   tar -xzf ~/Downloads/ayojak-*-darwin-arm64.tar.gz -C ~/.local/bin
   chmod 755 ~/.local/bin/ayojak
   ```

   Make sure that `~/.local/bin` is on your `PATH`.

**Intel Mac:** use `ayojak-<version>-darwin-x64.tar.gz`. There is no `.dmg` for Intel; run `ayojak` in a terminal.

**The command in a terminal:** when you start `ayojak` from Terminal or iTerm, it inherits the permissions of that terminal app. Give **Full Disk Access** to the terminal app as well.

#### Windows

Ayojak runs `tmux` by name, so Windows must be able to find it. tmux has no native Windows build — install it with [MSYS2](https://www.msys2.org/), which provides a Windows build of tmux that Ayojak works with.

1. Install [MSYS2](https://www.msys2.org/) (the default folder is `C:\msys64`).
2. Open the **MSYS2 MSYS** shell from the Start menu, update, and install tmux:

   ```bash
   pacman -Syu        # update the base system; run it again if it asks you to restart MSYS2
   pacman -S tmux
   tmux -V            # prints the tmux version
   ```

   This puts tmux at `C:\msys64\usr\bin\tmux.exe` (or `<your-folder>\usr\bin\tmux.exe` if you installed MSYS2 somewhere else).

3. Point Windows at that folder, so the desktop app can find `tmux`:

   1. Open **Settings → System → About → Advanced system settings → Environment Variables**.
   2. Under **User variables**, select `Path`, click **Edit…**, then **New**, and add `C:\msys64\usr\bin`.
   3. Click **OK** on every dialog.

   Or, in PowerShell (the same change, for your user account only):

   ```powershell
   $p = [Environment]::GetEnvironmentVariable('Path', 'User')
   [Environment]::SetEnvironmentVariable('Path', "$p;C:\msys64\usr\bin", 'User')
   ```

   Replace `C:\msys64\usr\bin` with your MSYS2 `usr\bin` folder if you installed it elsewhere. A program only sees a PATH change after it starts, so open a new terminal — and restart Ayojak if it is already running — before the next step.

4. Check that Windows finds tmux, in a new PowerShell:

   ```powershell
   where.exe tmux     # C:\msys64\usr\bin\tmux.exe
   tmux -V
   ```

5. Install Ayojak with `Ayojak-<version>-windows-x64.msi` and start it. If a box says tmux is not found, the app still has the old PATH: quit it and start it again.
6. Point Ayojak at your repositories. Set `roots` and `advisorCwd` in `%USERPROFILE%\.config\ayojak\config.json`, then restart the app:

   ```json
   {
     "roots": ["C:/Users/you/code"],
     "advisorCwd": "C:/Users/you/code"
   }
   ```

   Without this file, the Desktop (`%USERPROFILE%\Desktop`, or the OneDrive Desktop) is the default root.

**Bun app in WSL:** the sessions run in tmux, and tmux is not a native Windows program. Install [WSL](https://learn.microsoft.com/windows/wsl/install) with Ubuntu, then follow the Debian or Ubuntu steps inside WSL. Inside WSL the config file and the `roots` paths are the Linux ones (`~/.config/ayojak/config.json`, `/home/you/code`).

### The CLI and browser app

The Bun app has its own releases, tagged `electron-v*`: see [all releases](https://github.com/chiragbairwa/agent-console/releases). Download the `ayojak` archive for your system (`ayojak-<platform>-<arch>.tar.gz`, or the `.zip` on Windows), unpack it, and put `ayojak` on your `PATH`. The same releases also include the Electrobun desktop wrapper for Linux, macOS and Windows. To build it yourself, see [Build from source](#build-from-source).

### Check a download

The releases have a `SHA256SUMS` file. Put it in the same folder as your download, then run:

```bash
sha256sum -c SHA256SUMS --ignore-missing     # Linux
shasum -a 256 -c SHA256SUMS --ignore-missing # macOS
```

## First start

1. Start the app. It starts its server and opens the canvas.
2. The **Advisor** box starts a Claude session. Talk to it in the command bar at the bottom.
3. Tell Ayojak where your repositories are. Set `roots` and `advisorCwd` in `~/.config/ayojak/config.json`, then restart the app. See [Configuration](#configuration).

   ```json
   {
     "roots": ["/home/you/code"],
     "advisorCwd": "/home/you/code"
   }
   ```

4. If something does not work, run `ayojak doctor` in a terminal. It checks tmux, the agents, the config folder and the port.

## Concepts

- **The canvas.** Every agent session is a box. Drag a title bar to move it, drag the grip to resize it, drag the background to pan and use the wheel to zoom.
- **The advisor.** One session talks to you and coordinates the rest. It starts in the Advisor box.
- **Workers.** The sessions that do the work in their own repositories or folders. The advisor spawns, reads, messages and stops them through the console tools.
- **The reviewer.** An optional second advisor seat that only reads and advises the lead. Add it from the advisor `⋯` menu with **Add Reviewer…**.
- **Connections.** A line between two boxes means they may exchange messages. The advisor makes the purple links; the yellow links are yours. Click a line to cut it. The advisor cannot re-make a connection that you cut.
- **Hosts.** Other machines, reached over SSH, that run workers. Their boxes show a host badge.
- **Needs You.** The list on the right of everything that waits for you: guarded commands, advisor questions and permission prompts.

## Using Ayojak

### Command bar

- Plain text goes to the advisor.
- `@name text` goes straight to one worker. `@reviewer text` goes to the reviewer.
- Shift+click title bars to select several boxes. The text then goes to each selected box.
- Press `/` to jump to the command bar.

### Boxes and connections

- **Connect:** drag the purple ● port of one box onto another box.
- **Cut:** click the line between the boxes.
- **Focus:** double-click a title bar to open the box full size. **Shift+Esc** or **Back to Map** returns to the canvas; a plain Esc goes to the agent in the terminal.
- **Resize:** drag the grip in the bottom-right corner. Double-click the grip to return to the default size.

### Files viewer

In focus mode, click **Files**. The list shows the `.md`, `.html` and `.pdf` files below the folder of the worker, newest first.

- Type in the filter to find a file. Click a file to read it. **Source** shows the plain text (Markdown and HTML only).
- Click a `.md`, `.html` or `.pdf` path in the focus terminal to open that file in the viewer.
- Markdown shows in GitHub style: tables, task lists and code blocks. A `mermaid` block shows a diagram (this needs the network).
- A PDF opens in the PDF viewer of the browser.
- The viewer shows only files below the folder of the worker, and no hidden files or folders such as `.env` or `.git`. In a Git repository, `.gitignore` applies.
- **Esc** closes the viewer. The terminal keeps running behind it.
- Each file shows in a sandbox with its own origin. A script in a file cannot read the console cookie or call the console API.

### Terminals and Flow

- The **Terminals | Flow** switch in the top bar changes all boxes. Terminals is the default.
- The **⇄** button on a box changes only that box. The browser keeps your choice.
- In Flow, a box shows the checklist of the agent as steps: done ✓, running, and next, with the time of each step on the right.
- The advisor box and the strip above the canvas show the KPIs: agents running, steps done, needs you, longest step, and finished.
- Hover a step to see its tool calls (✓ done, ▶ running) and result. Hover a KPI to see the current step of each agent.
- The steps come from the hooks:
  - A Markdown checklist in the replies of the agent (`- [ ] 1. …`, `1. [x] …`, `[~]`). The console reads the transcript.
  - `TodoWrite` and `TaskCreate`/`TaskUpdate`, when the session has these tools.
  - With no checklist: one step for each prompt.

### Add Worker

- Pick a repository under your roots, or click **Browse Folders…** for any folder. The chooser starts on your Desktop, with shortcuts to Desktop, Home and your roots. ⎇ marks a Git repository.
- **Host:** with remote hosts connected, pick which computer runs the new worker.
- **Agent:** Claude, Codex or OpenCode. Codex takes a model and a reasoning level; OpenCode takes a model (`provider/model`) and an OpenCode agent.
- **New worktree branch** works in a Git worktree. **From branch** then lists the local and remote branches; the current branch is the default.
- A **name** and a **template** are optional.

### Other actions

- **Import Sessions** pulls in Claude sessions that run in your own terminals as linked boxes. You can read them and message them, but Ayojak does not type into them.
- **Auto Layout** arranges the boxes. **Group by Host** puts them in one lane for each host. **Fit All** (F) zooms to show everything. **Select All** (A) selects every box.
- **Stop All** stops every AI session and tmux terminal on the canvas. It asks first. Sessions in your own terminal tabs keep running.
- **Theme: Auto** follows the system theme, or you can force light or dark.

## Agents

All three agents get the same console tools, the same guard and the same resume. They differ in what their hooks can report.

| Agent | Flow steps | Import Sessions |
|---|---|---|
| Claude Code | yes | yes |
| Codex | no | no |
| OpenCode | no | no |

### Claude Code

The default agent. Its hooks post each event to the console over HTTP, so no process starts for a hook. The MCP tools are also reached over HTTP. The session files are passed with `--settings` and `--mcp-config`; your global `~/.claude/settings.json` is never changed.

### Codex

- Start one with **Agent: Codex** in Add Worker, or `POST /api/workers` with `agent: "codex"` and `options`.
- A Codex box runs without a sandbox and without Codex approval prompts. The Ayojak guard is the only gate for guarded commands.
- The guard fails closed: when the console is down or does not answer, the tool call is denied. A timeout gives `deny`.
- Ayojak marks the folder as trusted for this start, so Codex does not ask "Trust this folder?".
- Restart with resume keeps the same Codex conversation.

### OpenCode

- Start one with **Agent: OpenCode** in Add Worker, or `POST /api/workers` with `agent: "opencode"` and `options`.
- Ayojak writes a small OpenCode plugin into the session folder and passes it, and the Ayojak MCP server, through an `opencode.json` config file (`OPENCODE_CONFIG`). Your project and global `opencode.jsonc` files are still read.
- OpenCode has no hook settings file, so the plugin posts the events and enforces the guard before each tool runs. When the console does not answer, the tool does not run (fail closed).
- The session runs with every permission allowed, as Codex runs without a sandbox. The Ayojak guard is the only gate.
- OpenCode 2 runs in a private server (`--standalone`), so the inline config applies. OpenCode 1 starts as before; it has no such flag. Ayojak checks `opencode --version`.
- Restart with resume keeps the same OpenCode conversation.

## Remote hosts

Ayojak can run workers on other machines over SSH. A remote worker runs in tmux on the host. Its box appears on your canvas with a host badge.

### What the host needs

- `tmux`, `claude` and `curl` on the `PATH` of a non-interactive SSH login. SSH runs the commands without the interactive shell profile, so a `PATH` set in `~/.zshrc` does not apply. On macOS with Homebrew, add `export PATH=/opt/homebrew/bin:$PATH` to `~/.zshenv` on the host.
- `rsync` 3.0 or newer on both machines, only for the Extra folder in Send to Host. On macOS, run `brew install rsync`; the macOS default is too old.
- A Claude login that works over SSH. On macOS the keychain can stay locked in an SSH session. Then run `claude setup-token` on the host and put the token in the shell profile of the host as `CLAUDE_CODE_OAUTH_TOKEN`.
- A Mac host must not sleep. Run `sudo pmset -a sleep 0` on it.

### Add a host

1. Click **Hosts**, then **+ Add Host**. Or click **Import ~/.ssh/config** to take the entries of your SSH config.
2. Enter the SSH alias or `user@host`. Use `ssh-agent` or a key file for the login.
3. Click **Save and Connect**. Click **Run Doctor** to check the host.

Ayojak stores no password. It only stores aliases and key file paths. A `password` key in the host data is refused.

Each host has a **Tunnel port**. A reverse tunnel carries the hooks and the console tools from the host to this console. Give each host a port that nothing else uses on that host. When a console also runs on the host, change **Tunnel port** to a different number. A port in use makes the connect fail, and the error names the port.

To check one host from the shell:

```bash
ayojak doctor --host <id>
```

### Send to Host

Use **Send to Host** in the focus header of a worker to move its work to another host. The dialog sends:

- the branch, as a git bundle,
- the uncommitted changes of tracked files (untracked files are not sent),
- the brief of the task,
- an optional extra folder, sent with `rsync`. The home folder is refused. A hidden folder in your home folder is refused, unless it is inside the worker folder.

### Shell box

Click **Open Shell** on a connected host. A shell box opens a plain login shell on the host. No agent runs in it, and only you can type into it. The advisor and the workers cannot link to it. This is not a security boundary; see [Security and known limits](#security-and-known-limits).

### When the connection drops

The remote workers keep running in tmux. Their boxes show `Host offline`. Ayojak reconnects on its own. When the laptop sleeps, the hooks of the remote workers fail fast. The guard cannot check a command while the console does not answer.

### Limits of remote hosts

- Send to Host works only from a local worker.
- Send to Host does not send untracked files.
- The patch of uncommitted changes must be UTF-8 text.
- The console token is visible for a short time in the process lists of both machines.
- The step checklist and the transcript view are empty for a remote worker.
- The Extra folder needs `rsync` 3.0 or newer on both machines.

### Security

- The web server stays on `127.0.0.1`. The reverse tunnel binds to `127.0.0.1` on the host. Nothing listens on the network.
- The token travels in the SSH tunnel and in files of mode 600 on the host.
- SSH runs with `BatchMode`. A host that needs a password or a prompt fails instead of waiting.
- Every argument of a remote command is quoted. A repo path or branch name from the UI cannot inject a command.

## Configuration

The file is `~/.config/ayojak/config.json`. All keys are optional:

```json
{
  "roots": ["/home/you/code"],
  "port": 7878,
  "advisorCwd": "/home/you/code",
  "guardPatterns": ["\\bnpm publish\\b"],
  "templates": [{ "name": "qa", "prompt": "Run the QA checklist", "permissionMode": "plan" }],
  "hookTimeoutSec": 590,
  "advisorDigestMin": 5
}
```

- **`roots`** is the list of folders that Add Worker offers. The default is your Desktop.
- **`advisorCwd`** is the folder of the advisor session. The default is the first root.
- **`port`** is the server port. The default is 7878. `AC_PORT` overrides it.
- **`guardPatterns`** adds regular expressions to the guard. The built-in patterns cover `git push`, `az pipelines … run`, `terraform apply` and `az pipelines … approv`.
- **`templates`** are the entries of the template menu in Add Worker: a name, a prompt, and an optional permission mode.
- **`hookTimeoutSec`** is how long a guard waits for your answer. The default is 590.
- **`advisorDigestMin`** is the time between status checks sent to the advisor. The default is 5 minutes; `0` turns them off. A check sends one line for each worker (state, current step, time in the step, what it waits on). When nothing changed, nothing is sent, so a quiet fleet costs no tokens.
- **`agents`** sets default options for each agent id. Worker options win.
- **`advisorAgent`** and **`defaultWorkerAgent`** pick the agent for a new advisor or worker. The default is `claude`.
- **`hosts`** holds the remote hosts. The Hosts UI writes it; you rarely edit it by hand.

The Desktop is the default root on each system: the OneDrive Desktop on Windows when it exists, else `%USERPROFILE%\Desktop`; `~/Desktop` on macOS; `XDG_DESKTOP_DIR` on Linux, else `~/Desktop`. With no Desktop, it is the home folder.

Other files and variables:

- **Token:** `~/.config/ayojak/token` (mode 0600). `ayojak rotate-token` makes a new one. Restart the server and the sessions after you rotate it.
- **State:** `~/.config/ayojak/state.json` holds the boxes, positions, connections and activity.
- **Per-session files:** `~/.config/ayojak/sessions/<id>/`. They hold the hooks and the MCP config of each session.
- **`AC_CONFIG_DIR`** moves the config folder. **`AC_PORT`** sets the port. **`AC_TMUX_SOCKET`** sets the tmux socket.

## CLI

```text
ayojak                       start the server and open the page
ayojak --no-open             start the server, but do not open the page
ayojak open [--browser]      open the desktop app, or a browser window; starts the console first
ayojak install-launcher      Linux: add Ayojak to the app menu
ayojak doctor                check tmux, agents, config dir, port
ayojak doctor --host <id>    check one remote host over SSH
ayojak rotate-token          make a new access token
ayojak hook <Event>          used by the agent hooks
ayojak mcp                   used by the agents as an MCP server
```

## Security and known limits

- **The guard is light.** It is a regex on the Bash command text: `git push`, `az pipelines … run`, gate approvals, `terraform apply`, and your `guardPatterns`. A push through an alias, a script or `sh -c` is not caught. The permission prompt of the agent is then the only check.
- **Not a sandbox.** All sessions run as your own user. A worker (or a script it runs) can read the token file, call the console API, or drive tmux directly. The role checks and the guard stop mistakes, not a hostile process. Do not run untrusted code in a worker.
- **Claude's HTTP guard fails open.** When the console does not answer, the HTTP guard hook fails and Claude Code runs the command. Codex and OpenCode fail closed instead.
- **Typing in a direct tmux attach is not seen.** It does not hold back queued messages. Only typing in the UI does.
- **Queued messages are kept in memory only.** A server restart drops them.
- **Messages are one line.** Line breaks and control characters in advisor and worker messages become spaces or are removed.
- **macOS privacy.** A session that stops with "macOS blocks access to …" needs Full Disk Access for Ayojak (and for your terminal app when you run `ayojak doctor` from it). Another option is to keep your repositories outside Desktop, Documents and Downloads.
- **Windows.** tmux is not a native Windows program. On Windows, Ayojak finds the MSYS2 build of tmux from your `PATH` (`C:\msys64\usr\bin` by default — see the Windows steps under [Install](#install)); or run the Bun app in WSL.

## Build from source

Do this only when you want to change the code, or when there is no download for your system.

### The Bun app

You need [Bun](https://bun.sh), git, tmux and Claude Code.

```bash
git clone https://github.com/chiragbairwa/agent-console.git ayojak
cd ayojak
bun install
mkdir -p ~/.local/bin && bun run install-bin
ayojak doctor
ayojak
```

`bun run install-bin` builds `dist/ayojak` and copies it to `~/.local/bin`. On macOS, make sure that `~/.local/bin` is on your `PATH` (add it to `~/.zprofile`).

### The native app

The native app is a Cargo workspace in `native/`. The Rust toolchain is pinned in `native/rust-toolchain.toml`.

On Linux, install the GPUI build libraries first:

```bash
sudo apt-get install -y clang libxkbcommon-x11-dev libx11-xcb-dev libvulkan-dev \
  libwayland-dev libfontconfig-dev libfreetype-dev libssl-dev libzstd-dev libasound2-dev \
  libgtk-3-dev libayatana-appindicator3-1
```

Then build and test:

```bash
cd native
cargo build --release -p ac-ui --bin ayojak-desktop
cargo test --workspace
```

The binary is `target/release/ayojak-desktop`. It also gives the `ayojak` command.

### The Electrobun desktop wrapper

`desktop/` holds a small Electrobun app that shows the console in a native window (WebKitGTK on Linux, WKWebView on macOS, WebView2 on Windows). It does not contain the console: it starts the installed `ayojak` server when it is not running, then opens the page.

```bash
cd desktop
npx -y electrobun@2.0.7 build --env=stable
```

On macOS, make the icon first: `sh scripts/mac-iconset.sh`. The build writes the app to `desktop/artifacts/`.

## Develop

```bash
bun test                     # the Bun test suite
bun run typecheck            # tsc --noEmit
bun src/cli.ts serve         # run from source
```

For the native app, run these in `native/`:

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```
