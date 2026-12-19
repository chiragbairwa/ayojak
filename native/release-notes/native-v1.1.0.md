# Ayojak native v1.1.0

OpenCode joins Claude and Codex as an agent.

## New in the app

- **OpenCode workers:** in Add Worker, set **Agent** to OpenCode. The model (`provider/model`) and the OpenCode agent are options.
- **OpenCode in the advisor and reviewer seats:** the agent picker of the Advisor button and of Add Reviewer… lists OpenCode.
- **`ayojak doctor` checks `opencode`:** a missing binary is a warning, as for Codex.
- **Native Windows:** tmux session names are read with `#S`. The MSYS runtime strips `{}` from an argument, so `#{session_name}` arrived as literal text and every session looked stopped.

## How OpenCode connects

- OpenCode has no hook settings file like Claude Code. Ayojak writes a small plugin into the session folder and passes it, and the Ayojak MCP server, through an `opencode.json` config file (`OPENCODE_CONFIG`). The project and global `opencode.jsonc` files are still read.
- The plugin posts the hook events (start, prompt, tool start and end, stop) to the console and enforces the guard before a tool runs. When the console does not answer, the tool does not run (fail closed).
- The config carries the v2 and the v1 shapes of OpenCode, so both versions work. OpenCode 2 runs in a private server (`--standalone`) so the inline config applies; OpenCode 1 has no such flag.
- `spawn_worker` takes `agent: "opencode"`.

## Release checks

- `cargo fmt --all --check` passes.
- `cargo clippy -p ac-core --all-targets -- -D warnings` passes.
- `cargo check -p ac-core --tests` passes.
- `cargo test --workspace` runs in CI: this machine has no MSVC linker, so the native tests could not run here.

## Known limits

- An OpenCode worker shows no Flow plan steps. Terminals shows the box as usual.
- The session runs with every permission allowed, as Codex runs without a sandbox. The console guard is the only gate for guarded commands, such as `git push`.
