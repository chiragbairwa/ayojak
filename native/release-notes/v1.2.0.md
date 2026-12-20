# Ayojak native v1.2.0

GPUI moves from a pinned Zed commit to the published 0.3.0 crates.

## What changed

- `gpui` and `gpui_platform` now come from crates.io (`0.3.0`) instead of a Zed git commit (`cd58537`). The features stay the same: `wayland`, `x11`, `font-kit`.
- `App::open_window` returns `Task<anyhow::Result<WindowHandle<V>>>` in 0.3.0. The window opener detaches the task with `detach_and_log_err`, since both callers ignored the handle. This was the only compile error in the workspace.

## Why

The 0.3.0 release has about 400 GPUI changes since the pinned commit, many of them performance work that matters for this app:

- Text: faster `paint_line`, a per-window glyph cache, bounded text and raster-bounds caches.
- Rendering: sprite atlas uploads only for visible images, atlas ownership on the renderer thread, Metal drawables acquired off the main thread.
- Allocation: fewer allocations when building and drawing interactive elements.
- Windows: the vsync worker parks when windows are minimized or hidden, and dedicated threads get a scheduling priority.

GPUI also has a platform split now: `gpui` for the UI and `gpui_platform` for the backend and `application()`.

## Release checks

- `cargo fmt --all --check` passes.
- A full `cargo check` of the workspace against GPUI 0.3.0 was done in a scratch environment (Windows GNU target, placeholder D3D11 shaders): it passed with the one fix above applied.
- `cargo test --workspace` runs in CI: this machine has no MSVC linker, so the native tests could not run here.

## Known limits

- The D3D11 shader step of `gpui_renderer_d3d11` needs the Windows SDK's `fxc.exe`. Normal Windows builds have it through the SDK.
