//! Port of `src/agents/index.ts`: the table of the agent adapters.

pub mod claude;
pub mod codex;
pub mod opencode;
pub mod types;

use std::collections::BTreeMap;

use anyhow::{Result, bail};
use serde_json::Value;

use crate::types::Worker;
use types::AgentAdapter;

/// The adapters by id, in the order claude, codex, opencode.
pub static ADAPTERS: [&dyn AgentAdapter; 3] = [&claude::Claude, &codex::Codex, &opencode::Opencode];

/// The adapter with this id, or `None`.
pub fn adapter_by_id(id: &str) -> Option<&'static dyn AgentAdapter> {
    ADAPTERS.iter().copied().find(|a| a.id() == id)
}

/// The ids of all adapters.
pub fn agent_ids() -> Vec<&'static str> {
    ADAPTERS.iter().map(|a| a.id()).collect()
}

/// Find a program on PATH. Windows also tries the usual executable endings.
pub fn which_on_path(bin: &str) -> Option<String> {
    let path = std::env::var_os("PATH")?;
    let names: Vec<String> = if cfg!(windows) {
        ["", ".exe", ".cmd", ".bat"]
            .iter()
            .map(|e| format!("{bin}{e}"))
            .collect()
    } else {
        vec![bin.to_string()]
    };
    for d in std::env::split_paths(&path) {
        for n in &names {
            let c = d.join(n);
            if !c.is_file() {
                continue;
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                if c.metadata()
                    .map(|m| m.permissions().mode() & 0o111 == 0)
                    .unwrap_or(true)
                {
                    continue;
                }
            }
            return Some(c.to_string_lossy().into_owned());
        }
    }
    None
}

/// True when the program of the agent is on PATH.
pub fn installed(id: &str, which: &dyn Fn(&str) -> Option<String>) -> bool {
    adapter_by_id(id).is_some_and(|a| which(a.bin()).is_some())
}

/// `wanted` when it is installed, else the first installed id of `ids`, else `wanted`.
/// An id that is not in `ids` is returned as it is, so the usual "unknown agent" error still names it.
pub fn installed_or(
    wanted: Option<&str>,
    ids: &[&str],
    installed: &dyn Fn(&str) -> bool,
) -> Option<String> {
    if let Some(w) = wanted
        && (!ids.contains(&w) || installed(w))
    {
        return Some(w.to_string());
    }
    ids.iter()
        .find(|id| installed(id))
        .map(|s| s.to_string())
        .or_else(|| wanted.map(str::to_string))
}

/// The result of `validate_agent`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ValidAgent {
    pub agent: Option<String>,
    pub options: BTreeMap<String, String>,
}

fn js_json(v: &Value) -> String {
    v.to_string()
}

/// Check the agent id and the options of a new worker. A missing agent means claude.
pub fn validate_agent(agent: Option<&str>, options: Option<&Value>) -> Result<ValidAgent> {
    if let Some(a) = agent
        && adapter_by_id(a).is_none()
    {
        bail!("unknown agent: {a} (known: {})", agent_ids().join(", "));
    }
    let obj = match options {
        None | Some(Value::Null) => None,
        Some(Value::Object(m)) => Some(m),
        Some(_) => bail!("bad option options: must be an object"),
    };
    let fields = adapter_by_id(agent.unwrap_or("claude"))
        .expect("known agent")
        .options();
    let mut out = BTreeMap::new();
    if let Some(m) = obj {
        for (k, v) in m {
            let f = fields.iter().find(|x| &x.key == k);
            let ok = match (f, v) {
                (Some(f), Value::String(s)) => {
                    f.kind != types::OptionKind::Select
                        || f.choices.as_ref().is_some_and(|c| c.contains(s))
                }
                _ => false,
            };
            if !ok {
                let shown = match v {
                    Value::String(s) => s.clone(),
                    other => js_json(other),
                };
                bail!("bad option {k}: {shown}");
            }
            if let Value::String(s) = v {
                out.insert(k.clone(), s.clone());
            }
        }
    }
    Ok(ValidAgent {
        agent: agent.map(str::to_string),
        options: out,
    })
}

/// Find the adapter of a worker. A missing agent means claude.
pub fn adapter_of(w: &Worker) -> Result<&'static dyn AgentAdapter> {
    let id = w.agent.as_deref().unwrap_or("claude");
    match adapter_by_id(id) {
        Some(a) => Ok(a),
        None => bail!("unknown agent: {id}"),
    }
}
