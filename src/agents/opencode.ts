import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sessionDir } from '../paths';
import type { AgentAdapter, HookEvent, Launch, LaunchInput } from './types';

/** The events the plugin posts to the console. */
export const OPENCODE_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop'] as const;

/**
 * The plugin file. It reads its settings from the environment, so it holds no token.
 * PreToolUse fails closed: a missing console throws, and OpenCode does not run the tool.
 * The text has no backticks or `${`, so the Rust port carries it word for word.
 */
export const PLUGIN_JS = String.raw`// Ayojak OpenCode plugin. Posts hook events to the console and enforces guard decisions.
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
`;

/** The guard wait limit in seconds. It must be longer than the wait of the console. */
const preToolLimit = (hookTimeoutSec?: number) => Math.max(600, Math.ceil((hookTimeoutSec ?? 0) + 30));

/** The major version in a `--version` line (`opencode v2.6.4`, `1.18.34`). */
export function majorOf(versionOut: string): number | null {
  const m = versionOut.match(/\d+/);
  return m ? Number.parseInt(m[0], 10) : null;
}

/** The installed OpenCode major version, or null when it cannot be asked. */
function installedMajor(): number | null {
  try {
    const p = Bun.spawnSync(['opencode', '--version'], { stdout: 'pipe', stderr: 'pipe' });
    const text = p.stdout ? new TextDecoder().decode(p.stdout) : '';
    return majorOf(text) ?? majorOf(p.stderr ? new TextDecoder().decode(p.stderr) : '');
  } catch { return null; }
}

/** True when the private-server flag applies: OpenCode v2+, or unknown (the current release).
 *  v1 starts its own server and reads the inline config itself, and it has no `--standalone` flag. */
export function standaloneFor(major: number | null): boolean {
  return major === null || major >= 2;
}

/** A path for the OpenCode config: forward slashes on every system. */
const configPathOf = (p: string) => p.replaceAll('\\', '/');

/** The OpenCode CLI adapter. */
export const opencode: AgentAdapter = {
  id: 'opencode', label: 'OpenCode', icon: '◐', color: '#8b8b8b', bin: 'opencode',
  caps: { hooks: true, guard: true, mcp: true, resume: true, steps: false, import: false, advisor: true },
  options: [
    { key: 'model', label: 'Model', kind: 'text' },
    { key: 'agent', label: 'OpenCode agent', kind: 'text' },
  ],
  launch(i: LaunchInput): Launch {
    // The session folder is found here, as for Claude; `i.dir` is not used.
    const dir = sessionDir(i.w.id);
    const pluginDir = join(dir, 'opencode-plugin');
    mkdirSync(pluginDir, { recursive: true, mode: 0o700 });
    writeFileSync(join(pluginDir, 'index.js'), PLUGIN_JS, { mode: 0o600 });

    // The rules of a seat ride in as an instructions file.
    let rulesPath: string | undefined;
    if ((i.w.role === 'advisor' || i.w.role === 'reviewer') && i.rules) {
      rulesPath = join(dir, 'opencode-rules.md');
      writeFileSync(rulesPath, i.rules, { mode: 0o600 });
    }

    const plugin = configPathOf(pluginDir);
    // The header values name env vars, so the token stays out of the config text.
    const headers = { 'x-ac-token': '{env:AC_TOKEN}', 'x-ac-id': '{env:AC_ID}' };
    const mcpUrl = `${i.url}/mcp`;
    const config: Record<string, unknown> = {
      // v2 and v1 spellings side by side; each version reads its own.
      plugins: [plugin],
      plugin: [plugin],
      permissions: [{ action: '*', resource: '*', effect: 'allow' }],
      permission: { '*': 'allow' },
      mcp: {
        servers: { ayojak: {
          type: 'remote', url: mcpUrl, oauth: false,
          // Direct tools, not Code Mode, so the model sees the console tools.
          codemode: false,
          // The console speaks the classic MCP handshake, not the 2026-07-28 probe.
          protocol: 'legacy',
          headers,
        } },
        ayojak: { type: 'remote', url: mcpUrl, enabled: true, headers },
      },
    };
    if (i.options.model) config.model = i.options.model;
    if (i.options.agent) config.default_agent = i.options.agent;
    if (rulesPath) config.instructions = [configPathOf(rulesPath)];

    // A config file, not inline JSON in the environment: a long JSON env
    // value is mangled when a Windows process starts MSYS tmux.
    const configPath = join(dir, 'opencode.json');
    writeFileSync(configPath, JSON.stringify(config, null, 2), { mode: 0o600 });
    const env = {
      AC_URL: i.url, AC_TOKEN: i.token, AC_ID: i.w.id, AC_ROLE: i.w.role,
      AC_PRETOOL_LIMIT_SEC: String(preToolLimit(i.hookTimeoutSec)),
      OPENCODE_CONFIG: configPathOf(configPath),
    };

    const cmd = ['opencode'];
    // v2 against the shared background service would not see the inline config,
    // so it gets a private server. v1 has no such flag.
    if (standaloneFor(installedMajor())) cmd.push('--standalone');
    // Without a session id, start fresh. Never use "--continue": it can pick an unrelated conversation in that folder.
    if (i.resume && i.w.sessionId) cmd.push('--session', i.w.sessionId);
    // OpenCode has no permission mode, so template.permissionMode is ignored.
    // A prompt that starts with '-' stays text after its flag.
    if (i.template?.prompt) cmd.push('--prompt', i.template.prompt);
    return { cmd, env };
  },
  hook(event: string, p: any): HookEvent | null {
    switch (event) {
      case 'SessionStart': return { t: 'start', sessionId: p?.session_id };
      case 'UserPromptSubmit': return { t: 'prompt', text: String(p?.prompt ?? '') };
      case 'PreToolUse': {
        const tool = String(p?.tool_name ?? 'tool');
        // The shell tool is "shell" in v2 and "bash" in v1.
        const shell = tool === 'shell' || tool === 'bash' ? String(p?.tool_input?.command ?? '') : undefined;
        return { t: 'toolStart', tool, input: p?.tool_input, shell };
      }
      case 'PostToolUse':
        return { t: 'toolEnd', tool: p?.tool_name ? String(p.tool_name) : '', input: p?.tool_input, output: p?.tool_response };
      case 'Stop': return { t: 'stop' };
      default: return null;
    }
  },
  // The plugin reads this shape. "ask" blocks with its reason: OpenCode has no
  // hook answer that waits in the terminal here.
  guardReply: (d, reason) => ({ decision: d, ...(reason ? { reason } : {}) }),
  // OpenCode has no SendMessage tool, so drop the lines that name it.
  rules: (_role, base) => base.split('\n').filter(l => !l.includes('SendMessage')).join('\n'),
};
