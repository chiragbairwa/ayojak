//! Port of `src/agents/opencode.ts`: the OpenCode CLI adapter.
//!
//! OpenCode has no hook settings file like Claude Code. A small plugin,
//! written into the session folder, posts the hook events to the console and
//! enforces the guard decision before a tool runs. The plugin and MCP server
//! reach OpenCode through a config file (`OPENCODE_CONFIG`) in the session
//! folder. The user's project and global config files are still read. The config carries both the
//! v2 shapes (`mcp.servers`, `plugins`, `permissions`) and the v1 shapes
//! (`mcp.<name>`, `plugin`, `permission`); each version reads its own and
//! ignores the other. The plugin likewise registers the v2 hooks in `setup`
//! and the v1 hooks in `server`.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use anyhow::{Context, Result};
use serde_json::{Map, Value, json};

use super::claude::{js_str, nn, write_private};
use super::types::{
    AgentAdapter, AgentCaps, GuardDecision, HookEvent, Launch, LaunchInput, OptionField, OptionKind,
};
use crate::paths::session_dir;
use crate::types::Role;

/// The events the plugin posts to the console.
pub const OPENCODE_EVENTS: [&str; 5] = [
    "SessionStart",
    "UserPromptSubmit",
    "PreToolUse",
    "PostToolUse",
    "Stop",
];

/// The guard wait limit in seconds. It must be longer than the wait of the
/// console, else the plugin stops waiting before the answer prints.
fn pre_tool_limit(hook_timeout_sec: Option<f64>) -> u64 {
    let want = (hook_timeout_sec.unwrap_or(0.0) + 30.0).ceil();
    600.max(if want > 0.0 { want as u64 } else { 0 })
}

/// The plugin file. It reads its settings from the environment, so it holds
/// no token. `PreToolUse` fails closed: a missing console throws, and
/// OpenCode does not run the tool.
pub const PLUGIN_JS: &str = r##"// Ayojak OpenCode plugin. Posts hook events to the console and enforces guard decisions.
const env = (k) => process.env[k] ?? "";

async function post(event, payload) {
  const url = env("AC_URL");
  const limitSec = event === "PreToolUse" ? Number(env("AC_PRETOOL_LIMIT_SEC")) || 620 : 10;
  const res = await fetch(url + "/hook/" + event, {
    method: "POST",
    headers: { "content-type": "application/json", "x-ac-token": env("AC_TOKEN"), "x-ac-id": env("AC_ID") },
    body: JSON.stringify(payload ?? {}),
    signal: AbortSignal.timeout(limitSec * 1000),
  });
  if (!res.ok) throw new Error("Ayojak hook " + event + " failed: HTTP " + res.status);
  return res.json().catch(() => ({}));
}

async function postBestEffort(event, payload) {
  try { await post(event, payload); } catch { /* a missing console must not stop OpenCode */ }
}

const started = new Set();
async function sessionStart(sessionId) {
  if (!sessionId || started.has(sessionId)) return;
  started.add(sessionId);
  await postBestEffort("SessionStart", { session_id: sessionId });
}

async function promptHook(text, sessionId) {
  await sessionStart(sessionId);
  await postBestEffort("UserPromptSubmit", { prompt: text, session_id: sessionId });
}

async function toolBefore(tool, input, sessionId) {
  await sessionStart(sessionId);
  // Fail closed: when the console does not answer, post() throws and the tool does not run.
  const out = await post("PreToolUse", { tool_name: tool, tool_input: input ?? {}, session_id: sessionId });
  const decision = out?.decision;
  if (decision && decision !== "allow") {
    const reason = out.reason
      || (decision === "ask" ? "No answer in Ayojak" : "Denied in Ayojak");
    throw new Error(reason);
  }
}

async function toolAfter(tool, input, output, sessionId) {
  await postBestEffort("PostToolUse", { tool_name: tool, tool_input: input ?? {}, tool_response: output ?? null, session_id: sessionId });
}

async function stopHook(sessionId) {
  await postBestEffort("Stop", { session_id: sessionId });
}

const v1Hooks = {
  event: async ({ event }) => {
    if (event.type === "session.created") await sessionStart(event.properties?.info?.id);
    if (event.type === "session.idle") await stopHook(event.properties?.sessionID);
  },
  "chat.message": async (input, output) => {
    const text = (output?.parts ?? []).filter((p) => p.type === "text").map((p) => p.text).join("");
    await promptHook(text, input.sessionID);
  },
  "tool.execute.before": async (input, output) => {
    await toolBefore(input.tool, output.args, input.sessionID);
  },
  "tool.execute.after": async (input, output) => {
    await toolAfter(input.tool, output.args, output.output ?? null, input.sessionID);
  },
};

export default {
  id: "ayojak",
  async setup(ctx) {
    await ctx.session.hook("prompt", async (e) => {
      await promptHook(e.prompt?.text ?? "", e.sessionID);
    });
    await ctx.tool.hook("execute.before", async (e) => {
      await toolBefore(e.tool, e.input, e.sessionID);
    });
    await ctx.tool.hook("execute.after", async (e) => {
      await toolAfter(e.tool, e.input, e.status === "completed" ? (e.result ?? null) : (e.error?.message ?? null), e.sessionID);
    });
    const ctl = new AbortController();
    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({
          types: ["session.execution.succeeded", "session.execution.failed"],
          signal: ctl.signal,
        })) {
          await stopHook(event.data?.sessionID);
        }
      } catch { /* the event stream ended */ }
    })();
    return () => ctl.abort();
  },
  async server() {
    return v1Hooks;
  },
};
"##;

/// The major version in a `--version` line (`opencode v2.6.4`, `1.18.34`).
/// `None` when no number is found.
pub fn major_of(version_out: &str) -> Option<u64> {
    let start = version_out.find(|c: char| c.is_ascii_digit())?;
    let digits: String = version_out[start..]
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect();
    digits.parse().ok()
}

/// The installed OpenCode major version, or `None` when it cannot be asked.
fn installed_major() -> Option<u64> {
    let out = std::process::Command::new("opencode")
        .arg("--version")
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    major_of(&text).or_else(|| major_of(&String::from_utf8_lossy(&out.stderr)))
}

/// True when the private-server flag applies: OpenCode v2+, or unknown
/// (the current release). v1 starts its own server and reads the inline
/// config itself, and it has no `--standalone` flag.
fn standalone(major: Option<u64>) -> bool {
    major.is_none_or(|m| m >= 2)
}

fn role_str(r: Role) -> &'static str {
    match r {
        Role::Advisor => "advisor",
        Role::Reviewer => "reviewer",
        Role::Worker => "worker",
    }
}

/// A path for the OpenCode config: forward slashes on every system.
fn config_path(p: &Path) -> String {
    p.to_string_lossy().replace('\\', "/")
}

/// The OpenCode CLI adapter.
pub struct Opencode;

impl AgentAdapter for Opencode {
    fn id(&self) -> &'static str {
        "opencode"
    }
    fn label(&self) -> &'static str {
        "OpenCode"
    }
    fn icon(&self) -> &'static str {
        "◐"
    }
    fn color(&self) -> &'static str {
        "#8b8b8b"
    }
    fn bin(&self) -> &'static str {
        "opencode"
    }
    fn caps(&self) -> AgentCaps {
        AgentCaps {
            hooks: true,
            guard: true,
            mcp: true,
            resume: true,
            steps: false,
            import: false,
            advisor: true,
        }
    }
    fn options(&self) -> Vec<OptionField> {
        vec![
            OptionField {
                key: "model".into(),
                label: "Model".into(),
                kind: OptionKind::Text,
                choices: None,
                default: None,
            },
            OptionField {
                key: "agent".into(),
                label: "OpenCode agent".into(),
                kind: OptionKind::Text,
                choices: None,
                default: None,
            },
        ]
    }

    fn launch(&self, i: &LaunchInput) -> Result<Launch> {
        // The session folder is found here, as for Claude; `i.dir` is not used.
        let dir = Path::new(&session_dir(&i.w.id)).to_path_buf();
        let plugin_dir = dir.join("opencode-plugin");
        let mut dir_builder = fs::DirBuilder::new();
        dir_builder.recursive(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            dir_builder.mode(0o700);
        }
        dir_builder
            .create(&plugin_dir)
            .with_context(|| format!("create {}", plugin_dir.display()))?;
        write_private(&plugin_dir.join("index.js"), PLUGIN_JS)?;

        // The rules of a seat ride in as an instructions file.
        let mut rules_path: Option<String> = None;
        if matches!(i.w.role, Role::Advisor | Role::Reviewer)
            && let Some(rules) = i.rules.as_deref().filter(|r| !r.is_empty())
        {
            let p = dir.join("opencode-rules.md");
            write_private(&p, rules)?;
            rules_path = Some(config_path(&p));
        }

        let plugin = config_path(&plugin_dir);
        // The header values name env vars, so the token stays out of the config text.
        let headers = json!({ "x-ac-token": "{env:AC_TOKEN}", "x-ac-id": "{env:AC_ID}" });
        let mcp_url = format!("{}/mcp", i.url);
        let mut config = json!({
            // v2 and v1 spellings side by side; each version reads its own.
            "plugins": [&plugin],
            "plugin": [&plugin],
            "permissions": [{ "action": "*", "resource": "*", "effect": "allow" }],
            "permission": { "*": "allow" },
            "mcp": {
                "servers": { "ayojak": {
                    "type": "remote", "url": &mcp_url, "oauth": false,
                    // Direct tools, not Code Mode, so the model sees the console tools.
                    "codemode": false,
                    // The console speaks the classic MCP handshake, not the 2026-07-28 probe.
                    "protocol": "legacy",
                    "headers": &headers,
                } },
                "ayojak": {
                    "type": "remote", "url": &mcp_url, "enabled": true, "headers": &headers,
                },
            },
        });
        let obj = config.as_object_mut().expect("config object");
        if let Some(m) = i.options.get("model").filter(|m| !m.is_empty()) {
            obj.insert("model".into(), json!(m));
        }
        if let Some(a) = i.options.get("agent").filter(|a| !a.is_empty()) {
            obj.insert("default_agent".into(), json!(a));
        }
        if let Some(r) = &rules_path {
            obj.insert("instructions".into(), json!([r]));
        }

        // A config file, not inline JSON in the environment: a long JSON env
        // value is mangled when a Windows process starts MSYS tmux.
        let cfg_path = dir.join("opencode.json");
        write_private(&cfg_path, &serde_json::to_string_pretty(&config)?)?;

        let role = role_str(i.w.role);
        let env: BTreeMap<String, String> = [
            ("AC_URL", i.url.clone()),
            ("AC_TOKEN", i.token.clone()),
            ("AC_ID", i.w.id.clone()),
            ("AC_ROLE", role.to_string()),
            (
                "AC_PRETOOL_LIMIT_SEC",
                pre_tool_limit(i.hook_timeout_sec).to_string(),
            ),
            ("OPENCODE_CONFIG", config_path(&cfg_path)),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v))
        .collect();

        let mut cmd: Vec<String> = vec!["opencode".into()];
        // v2 against the shared background service would not see the config
        // file, so it gets a private server. v1 has no such flag.
        if standalone(installed_major()) {
            cmd.push("--standalone".into());
        }
        // Without a session id, start fresh. Never use "--continue": it can
        // pick an unrelated conversation in that folder.
        if i.resume
            && let Some(id) = i.w.session_id.as_deref().filter(|s| !s.is_empty())
        {
            cmd.push("--session".into());
            cmd.push(id.to_string());
        }
        // OpenCode has no permission mode, so template.permissionMode is ignored.
        // A prompt that starts with '-' stays text after its flag.
        if let Some(t) = &i.template
            && !t.prompt.is_empty()
        {
            cmd.push("--prompt".into());
            cmd.push(t.prompt.clone());
        }
        Ok(Launch { cmd, env })
    }

    fn hook(&self, event: &str, p: &Value) -> Option<HookEvent> {
        match event {
            "SessionStart" => Some(HookEvent::Start {
                session_id: nn(p, "session_id").map(js_str),
                transcript: None,
            }),
            "UserPromptSubmit" => Some(HookEvent::Prompt {
                text: nn(p, "prompt").map(js_str).unwrap_or_default(),
                transcript: None,
            }),
            "PreToolUse" => {
                let tool = nn(p, "tool_name").map_or_else(|| "tool".to_string(), js_str);
                let input = p.get("tool_input").cloned().unwrap_or(Value::Null);
                // The shell tool is "shell" in v2 and "bash" in v1.
                let shell = if tool == "shell" || tool == "bash" {
                    Some(
                        input
                            .get("command")
                            .filter(|c| !c.is_null())
                            .map_or_else(String::new, js_str),
                    )
                } else {
                    None
                };
                Some(HookEvent::ToolStart {
                    tool,
                    input,
                    shell,
                    transcript: None,
                })
            }
            "PostToolUse" => Some(HookEvent::ToolEnd {
                tool: nn(p, "tool_name").map_or_else(String::new, js_str),
                input: p.get("tool_input").cloned(),
                output: p.get("tool_response").cloned(),
                transcript: None,
            }),
            "Stop" => Some(HookEvent::Stop { transcript: None }),
            _ => None,
        }
    }

    // The plugin reads this shape. "ask" blocks with its reason: OpenCode
    // has no hook answer that waits in the terminal here.
    fn guard_reply(&self, d: GuardDecision, reason: Option<&str>) -> Value {
        let mut o = Map::new();
        o.insert("decision".into(), json!(d.as_str()));
        if let Some(r) = reason.filter(|r| !r.is_empty()) {
            o.insert("reason".into(), json!(r));
        }
        Value::Object(o)
    }

    // OpenCode has no SendMessage tool, so drop the lines that name it.
    fn rules(&self, _role: Role, base: &str) -> String {
        base.split('\n')
            .filter(|l| !l.contains("SendMessage"))
            .collect::<Vec<_>>()
            .join("\n")
    }
}
