//! Tests of `src/agents/opencode.ts` (`tests/opencode.test.ts`).

mod agents_support;

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

use ac_core::agents::opencode::{OPENCODE_EVENTS, Opencode, PLUGIN_JS, major_of};
use ac_core::agents::types::{AgentAdapter, GuardDecision, HookEvent, LaunchInput};
use ac_core::types::{Role, Template, Worker};
use agents_support::{config_dir, opts, worker as base_worker};
use serde_json::{Value, json};

/// Stands in for ADVISOR_PROMPT: it has lines with SendMessage.
const SAMPLE_PROMPT: &str = "You are the advisor.\n- Some workers are linked. To message one, use your built-in SendMessage tool.\nUse send_to_worker for the others.\n\nSendMessage last line";

fn worker(role: Role) -> Worker {
    // Each input gets its own session folder, so the tests can run in parallel.
    static NEXT: AtomicUsize = AtomicUsize::new(0);
    let id = format!("oc{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let mut w = base_worker(&id, role);
    w.name = "Oc".into();
    w.cwd = "/r/x".into();
    w.repo = "x".into();
    w.agent = Some("opencode".into());
    w
}

fn input() -> LaunchInput {
    config_dir();
    LaunchInput {
        w: worker(Role::Worker),
        dir: String::new(),
        file_dir: None,
        url: "http://u".into(),
        token: "tok".into(),
        rules: None,
        resume: false,
        template: None,
        options: BTreeMap::new(),
        bin: vec!["opencode".into()],
        inherited_otel_attrs: None,
        hook_timeout_sec: None,
        has_transcript: None,
    }
}

fn launch(i: &LaunchInput) -> ac_core::agents::types::Launch {
    Opencode.launch(i).unwrap()
}

fn config(i: &LaunchInput) -> Value {
    let l = launch(i);
    serde_json::from_str(&std::fs::read_to_string(&l.env["OPENCODE_CONFIG"]).unwrap()).unwrap()
}

fn session_dir(i: &LaunchInput) -> PathBuf {
    config_dir().join("sessions").join(&i.w.id)
}

fn tmpl(prompt: &str, mode: Option<&str>) -> Option<Template> {
    Some(Template {
        name: "t".into(),
        prompt: prompt.into(),
        permission_mode: mode.map(Into::into),
    })
}

#[test]
fn launch_cmd_starts_with_opencode() {
    assert_eq!(launch(&input()).cmd[0], "opencode");
}

#[test]
fn launch_env() {
    let i = input();
    let env = launch(&i).env;
    assert_eq!(env["AC_URL"], "http://u");
    assert_eq!(env["AC_TOKEN"], "tok");
    assert_eq!(env["AC_ID"], i.w.id);
    assert_eq!(env["AC_ROLE"], "worker");
    assert_eq!(env["AC_PRETOOL_LIMIT_SEC"], "600");
}

#[test]
fn launch_writes_the_plugin_file() {
    let i = input();
    let _ = launch(&i);
    let text =
        std::fs::read_to_string(session_dir(&i).join("opencode-plugin").join("index.js")).unwrap();
    assert_eq!(text, PLUGIN_JS);
    assert!(text.contains("/hook/"));
    assert!(text.contains("PreToolUse"));
    assert!(text.contains("id: \"ayojak\""));
    assert!(OPENCODE_EVENTS.contains(&"Stop"));
}

#[test]
fn launch_config_mcp_v2_and_v1_shapes() {
    let i = input();
    let c = config(&i);
    let v2 = &c["mcp"]["servers"]["ayojak"];
    assert_eq!(v2["type"], "remote");
    assert_eq!(v2["url"], "http://u/mcp");
    assert_eq!(v2["oauth"], false);
    assert_eq!(v2["codemode"], false);
    assert_eq!(v2["protocol"], "legacy");
    assert_eq!(
        v2["headers"],
        json!({ "x-ac-token": "{env:AC_TOKEN}", "x-ac-id": "{env:AC_ID}" })
    );
    let v1 = &c["mcp"]["ayojak"];
    assert_eq!(v1["type"], "remote");
    assert_eq!(v1["url"], "http://u/mcp");
    assert_eq!(v1["enabled"], true);
    let plugin_dir = session_dir(&i).join("opencode-plugin");
    let plugin = plugin_dir.to_string_lossy().replace('\\', "/");
    assert_eq!(c["plugins"], json!([plugin]));
    assert_eq!(c["plugin"], json!([plugin]));
    assert_eq!(
        c["permissions"],
        json!([{ "action": "*", "resource": "*", "effect": "allow" }])
    );
    assert_eq!(c["permission"], json!({ "*": "allow" }));
}

#[test]
fn launch_the_token_is_not_in_the_config_file() {
    let mut i = input();
    i.token = "tok-9f3a-secret".into();
    let l = launch(&i);
    assert_eq!(
        l.env["OPENCODE_CONFIG"],
        session_dir(&i)
            .join("opencode.json")
            .to_string_lossy()
            .replace('\\', "/")
    );
    let c = serde_json::to_string(&config(&i)).unwrap();
    assert!(!c.contains("tok-9f3a-secret"), "{c}");
}

#[test]
fn launch_no_model_or_agent_when_unset() {
    let c = config(&input());
    assert!(c.get("model").is_none());
    assert!(c.get("default_agent").is_none());
    assert!(c.get("instructions").is_none());
}

#[test]
fn launch_model_and_agent_when_set() {
    let mut i = input();
    i.options = opts(&[("model", "anthropic/claude-x"), ("agent", "plan")]);
    let c = config(&i);
    assert_eq!(c["model"], "anthropic/claude-x");
    assert_eq!(c["default_agent"], "plan");
}

#[test]
fn launch_rules_only_for_advisor_and_reviewer() {
    let mut adv = input();
    adv.w = worker(Role::Advisor);
    adv.rules = Some("RULES".into());
    let c = config(&adv);
    let want = session_dir(&adv).join("opencode-rules.md");
    assert_eq!(
        c["instructions"],
        json!([want.to_string_lossy().replace('\\', "/")])
    );
    assert_eq!(std::fs::read_to_string(&want).unwrap(), "RULES");

    let mut wk = input();
    wk.rules = Some("RULES".into());
    assert!(config(&wk).get("instructions").is_none());
}

#[test]
fn launch_resume_session_id() {
    let mut i = input();
    i.resume = true;
    i.w.session_id = Some("ses_1".into());
    let cmd = launch(&i).cmd;
    assert_eq!(cmd[cmd.len() - 2..], ["--session", "ses_1"]);
}

#[test]
fn launch_no_resume_without_session_id_or_without_resume_flag() {
    let mut a = input();
    a.resume = true;
    assert!(!launch(&a).cmd.contains(&"--session".to_string()));
    assert!(!launch(&a).cmd.contains(&"--continue".to_string()));
    let mut b = input();
    b.w.session_id = Some("s".into());
    assert!(!launch(&b).cmd.contains(&"--session".to_string()));
}

#[test]
fn launch_template_prompt_is_last() {
    let mut i = input();
    i.resume = true;
    i.w.session_id = Some("ses_1".into());
    i.template = tmpl("do it", Some("plan"));
    let cmd = launch(&i).cmd;
    assert_eq!(
        cmd[cmd.len() - 4..],
        ["--session", "ses_1", "--prompt", "do it"]
    );
    assert!(!cmd.contains(&"--permission-mode".to_string()));
}

#[test]
fn launch_a_prompt_that_starts_with_dash_stays_text() {
    let mut i = input();
    i.template = tmpl("--model x", None);
    let cmd = launch(&i).cmd;
    assert_eq!(cmd[cmd.len() - 2..], ["--prompt", "--model x"]);
}

#[test]
fn hook_timeout_sec_gives_the_pretool_limit_env() {
    let mut i = input();
    i.hook_timeout_sec = Some(900.0);
    assert_eq!(launch(&i).env["AC_PRETOOL_LIMIT_SEC"], "930");
    let mut j = input();
    j.hook_timeout_sec = Some(590.0);
    assert_eq!(launch(&j).env["AC_PRETOOL_LIMIT_SEC"], "620");
    let mut k = input();
    k.hook_timeout_sec = Some(590.5);
    assert_eq!(launch(&k).env["AC_PRETOOL_LIMIT_SEC"], "621");
}

#[test]
fn major_of_parses_version_lines() {
    assert_eq!(major_of("opencode v2.6.4"), Some(2));
    assert_eq!(major_of("1.18.34"), Some(1));
    assert_eq!(major_of(""), None);
    assert_eq!(major_of("no digits"), None);
}

fn h(e: &str, p: Value) -> Option<HookEvent> {
    Opencode.hook(e, &p)
}

#[test]
fn hook_mapping() {
    assert_eq!(
        h("SessionStart", json!({ "session_id": "ses_1" })),
        Some(HookEvent::Start {
            session_id: Some("ses_1".into()),
            transcript: None
        })
    );
    assert_eq!(
        h("UserPromptSubmit", json!({ "prompt": "hi" })),
        Some(HookEvent::Prompt {
            text: "hi".into(),
            transcript: None
        })
    );
    // The v2 shell tool.
    assert_eq!(
        h(
            "PreToolUse",
            json!({ "tool_name": "shell", "tool_input": { "command": "ls" } })
        ),
        Some(HookEvent::ToolStart {
            tool: "shell".into(),
            input: json!({ "command": "ls" }),
            shell: Some("ls".into()),
            transcript: None
        })
    );
    // The v1 shell tool had the Bash name.
    assert_eq!(
        h(
            "PreToolUse",
            json!({ "tool_name": "bash", "tool_input": { "command": "ls" } })
        )
        .map(|e| match e {
            HookEvent::ToolStart { shell, .. } => shell,
            _ => None,
        }),
        Some(Some("ls".into()))
    );
    assert_eq!(
        h(
            "PreToolUse",
            json!({ "tool_name": "ayojak_list_connections", "tool_input": {} })
        ),
        Some(HookEvent::ToolStart {
            tool: "ayojak_list_connections".into(),
            input: json!({}),
            shell: None,
            transcript: None
        })
    );
    assert_eq!(
        h(
            "PostToolUse",
            json!({ "tool_name": "shell", "tool_input": { "command": "ls" }, "tool_response": "x\n" })
        ),
        Some(HookEvent::ToolEnd {
            tool: "shell".into(),
            input: Some(json!({ "command": "ls" })),
            output: Some(json!("x\n")),
            transcript: None
        })
    );
    assert_eq!(
        h("Stop", json!({})),
        Some(HookEvent::Stop { transcript: None })
    );
    assert_eq!(h("PreCompact", json!({})), None);
}

#[test]
fn guard_reply_passes_the_decision_through() {
    assert_eq!(
        Opencode.guard_reply(GuardDecision::Allow, None),
        json!({ "decision": "allow" })
    );
    assert_eq!(
        Opencode.guard_reply(GuardDecision::Deny, Some("n")),
        json!({ "decision": "deny", "reason": "n" })
    );
    assert_eq!(
        Opencode.guard_reply(GuardDecision::Ask, Some("No answer in Ayojak")),
        json!({ "decision": "ask", "reason": "No answer in Ayojak" })
    );
}

#[test]
fn rules_removes_the_send_message_line_only() {
    let out = Opencode.rules(Role::Advisor, SAMPLE_PROMPT);
    let before: Vec<&str> = SAMPLE_PROMPT.split('\n').collect();
    assert!(before.iter().any(|l| l.contains("SendMessage")));
    assert!(!out.contains("SendMessage"));
    let want: Vec<&str> = before
        .into_iter()
        .filter(|l| !l.contains("SendMessage"))
        .collect();
    assert_eq!(out.split('\n').collect::<Vec<_>>(), want);
}

#[test]
fn no_checklist_no_chat() {
    let t = ac_core::steps::empty_track();
    let ev = HookEvent::ToolStart {
        tool: "todowrite".into(),
        input: json!({ "todos": [] }),
        shell: None,
        transcript: None,
    };
    assert_eq!(Opencode.checklist(&ev, &t, 0.0), None);
    assert_eq!(Opencode.chat("/nope", 0), None);
}

#[test]
fn opencode_adapter_facts() {
    assert_eq!(
        (
            Opencode.label(),
            Opencode.icon(),
            Opencode.color(),
            Opencode.bin()
        ),
        ("OpenCode", "◐", "#8b8b8b", "opencode")
    );
    assert!(!Opencode.required());
    assert_eq!(Opencode.install_hint(), None);
    let c = Opencode.caps();
    assert!(c.hooks && c.guard && c.mcp && c.resume && c.advisor && !c.steps && !c.import);
    let keys: Vec<String> = Opencode.options().into_iter().map(|o| o.key).collect();
    assert_eq!(keys, ["model", "agent"]);
}
