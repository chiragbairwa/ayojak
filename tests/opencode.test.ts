import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ADVISOR_PROMPT } from '../src/advisor';
import { OPENCODE_EVENTS, PLUGIN_JS, majorOf, opencode, standaloneFor } from '../src/agents/opencode';
import { sessionDir } from '../src/paths';
import type { LaunchInput } from '../src/agents/types';
import type { Worker } from '../src/types';

beforeEach(() => { process.env.AC_CONFIG_DIR = mkdtempSync(join(tmpdir(), 'ac-oc-')); });

const worker = (over: Partial<Worker> = {}): Worker => ({
  id: 'oc', name: 'Oc', role: 'worker', cwd: '/r/x', repo: 'x',
  status: 'idle', task: '', x: 0, y: 0, agent: 'opencode', ...over,
});
const input = (over: Partial<LaunchInput> = {}): LaunchInput => ({
  w: worker(), dir: '', url: 'http://u', token: 'tok', bin: ['opencode'], resume: false, options: {}, ...over,
});
const configOf = (l: { env: Record<string, string> }) => JSON.parse(readFileSync(l.env.OPENCODE_CONFIG!, 'utf8'));
const pluginFile = () => join(sessionDir('oc'), 'opencode-plugin', 'index.js');

test('launch: cmd starts with opencode', () => {
  expect(opencode.launch(input()).cmd[0]).toBe('opencode');
});
test('launch: env', () => {
  const { env } = opencode.launch(input());
  expect(env.AC_URL).toBe('http://u');
  expect(env.AC_TOKEN).toBe('tok');
  expect(env.AC_ID).toBe('oc');
  expect(env.AC_ROLE).toBe('worker');
  expect(env.AC_PRETOOL_LIMIT_SEC).toBe('600');
});
test('launch: plugin file is written', () => {
  opencode.launch(input());
  const text = readFileSync(pluginFile(), 'utf8');
  expect(text).toBe(PLUGIN_JS);
  expect(text).toContain('"/hook/"');
  expect(text).toContain('id: "ayojak"');
  expect(OPENCODE_EVENTS).toContain('Stop');
});
test('launch: v2 and v1 mcp config, plugin and permissions', () => {
  const c = configOf(opencode.launch(input()));
  expect(c.mcp.servers.ayojak).toMatchObject({
    type: 'remote', url: 'http://u/mcp', oauth: false, codemode: false, protocol: 'legacy',
    headers: { 'x-ac-token': '{env:AC_TOKEN}', 'x-ac-id': '{env:AC_ID}' },
  });
  expect(c.mcp.ayojak).toMatchObject({
    type: 'remote', url: 'http://u/mcp', enabled: true,
    headers: { 'x-ac-token': '{env:AC_TOKEN}', 'x-ac-id': '{env:AC_ID}' },
  });
  const plugin = pluginFile().replaceAll('\\', '/').replace(/\/index\.js$/, '');
  expect(c.plugins).toEqual([plugin]);
  expect(c.plugin).toEqual([plugin]);
  expect(c.permissions).toEqual([{ action: '*', resource: '*', effect: 'allow' }]);
  expect(c.permission).toEqual({ '*': 'allow' });
});
test('launch: the token is not in the config file', () => {
  const { env } = opencode.launch(input());
  expect(env.OPENCODE_CONFIG).toBe(join(sessionDir('oc'), 'opencode.json').replaceAll('\\', '/'));
  expect(readFileSync(env.OPENCODE_CONFIG!, 'utf8')).not.toContain('"tok"');
  expect(env.AC_TOKEN).toBe('tok');
});
test('launch: no model/agent/instructions when unset', () => {
  const c = configOf(opencode.launch(input()));
  expect(c.model).toBeUndefined();
  expect(c.default_agent).toBeUndefined();
  expect(c.instructions).toBeUndefined();
});
test('launch: model and agent when set', () => {
  const c = configOf(opencode.launch(input({ options: { model: 'anthropic/claude-x', agent: 'plan' } })));
  expect(c.model).toBe('anthropic/claude-x');
  expect(c.default_agent).toBe('plan');
});
test('launch: rules file and instructions only for advisor and reviewer', () => {
  const adv = configOf(opencode.launch(input({ w: worker({ role: 'advisor' }), rules: 'RULES' })));
  const rulesPath = join(sessionDir('oc'), 'opencode-rules.md');
  expect(adv.instructions).toEqual([rulesPath.replaceAll('\\', '/')]);
  expect(readFileSync(rulesPath, 'utf8')).toBe('RULES');
  const wk = configOf(opencode.launch(input({ rules: 'RULES' })));
  expect(wk.instructions).toBeUndefined();
});
test('launch: --session <id> when resume and sessionId', () => {
  const { cmd } = opencode.launch(input({ resume: true, w: worker({ sessionId: 'ses_1' }) }));
  expect(cmd.slice(-2)).toEqual(['--session', 'ses_1']);
});
test('launch: no session flag without resume or id, never --continue', () => {
  expect(opencode.launch(input({ resume: true })).cmd).not.toContain('--session');
  expect(opencode.launch(input({ resume: true })).cmd).not.toContain('--continue');
  expect(opencode.launch(input({ w: worker({ sessionId: 's' }) })).cmd).not.toContain('--session');
});
test('launch: template prompt is last, after --prompt', () => {
  const { cmd } = opencode.launch(input({
    resume: true, w: worker({ sessionId: 'ses_1' }),
    template: { name: 't', prompt: 'do it', permissionMode: 'plan' },
  }));
  expect(cmd.slice(-4)).toEqual(['--session', 'ses_1', '--prompt', 'do it']);
  expect(cmd).not.toContain('--permission-mode');
});
test('launch: a prompt that starts with - stays text after --prompt', () => {
  const { cmd } = opencode.launch(input({ template: { name: 't', prompt: '--model x' } }));
  expect(cmd.slice(-2)).toEqual(['--prompt', '--model x']);
});
test('hookTimeoutSec gives the pretool limit env', () => {
  expect(opencode.launch(input({ hookTimeoutSec: 900 })).env.AC_PRETOOL_LIMIT_SEC).toBe('930');
  expect(opencode.launch(input({ hookTimeoutSec: 590 })).env.AC_PRETOOL_LIMIT_SEC).toBe('620');
  expect(opencode.launch(input({ hookTimeoutSec: 590.5 })).env.AC_PRETOOL_LIMIT_SEC).toBe('621');
});
test('majorOf parses version lines; standaloneFor gates v2+', () => {
  expect(majorOf('opencode v2.6.4')).toBe(2);
  expect(majorOf('1.18.34')).toBe(1);
  expect(majorOf('')).toBeNull();
  expect(majorOf('no digits')).toBeNull();
  expect(standaloneFor(2)).toBe(true);
  expect(standaloneFor(1)).toBe(false);
  expect(standaloneFor(null)).toBe(true);
});

const h = (e: string, p: object) => opencode.hook(e, p);
test('hook mapping', () => {
  expect(h('SessionStart', { session_id: 'ses_1' })).toEqual({ t: 'start', sessionId: 'ses_1' });
  expect(h('UserPromptSubmit', { prompt: 'hi' })).toEqual({ t: 'prompt', text: 'hi' });
  // The v2 shell tool.
  expect(h('PreToolUse', { tool_name: 'shell', tool_input: { command: 'ls' } }))
    .toEqual({ t: 'toolStart', tool: 'shell', input: { command: 'ls' }, shell: 'ls' });
  // The v1 shell tool had the Bash name.
  expect(h('PreToolUse', { tool_name: 'bash', tool_input: { command: 'ls' } }))
    .toMatchObject({ t: 'toolStart', tool: 'bash', shell: 'ls' });
  expect(h('PreToolUse', { tool_name: 'ayojak_list_connections', tool_input: {} }))
    .toEqual({ t: 'toolStart', tool: 'ayojak_list_connections', input: {}, shell: undefined });
  expect(h('PostToolUse', { tool_name: 'shell', tool_input: { command: 'ls' }, tool_response: 'x\n' }))
    .toEqual({ t: 'toolEnd', tool: 'shell', input: { command: 'ls' }, output: 'x\n' });
  expect(h('Stop', {})).toEqual({ t: 'stop' });
  expect(h('PreCompact', {})).toBeNull();
});
test('guardReply passes the decision through', () => {
  expect(opencode.guardReply('allow')).toEqual({ decision: 'allow' });
  expect(opencode.guardReply('deny', 'n')).toEqual({ decision: 'deny', reason: 'n' });
  expect(opencode.guardReply('ask', 'No answer in Ayojak')).toEqual({ decision: 'ask', reason: 'No answer in Ayojak' });
});
test('rules: removes the SendMessage line only', () => {
  const out = opencode.rules!('advisor', ADVISOR_PROMPT);
  const before = ADVISOR_PROMPT.split('\n');
  expect(before.some(l => l.includes('SendMessage'))).toBe(true);
  expect(out.includes('SendMessage')).toBe(false);
  expect(out.split('\n')).toEqual(before.filter(l => !l.includes('SendMessage')));
});
test('no checklist, no chat', () => {
  expect(opencode.checklist).toBeUndefined();
  expect(opencode.chat).toBeUndefined();
});

// ---------- the plugin itself, against a stub console ----------

const savedEnv: Record<string, string | undefined> = {};
for (const k of ['AC_URL', 'AC_TOKEN', 'AC_ID', 'AC_PRETOOL_LIMIT_SEC']) savedEnv[k] = process.env[k];
afterEach(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

interface Seen { path: string; body: any }
function stubConsole() {
  const seen: Seen[] = [];
  const srv = Bun.serve({
    port: 0,
    async fetch(req) {
      const body = await req.json().catch(() => ({}));
      seen.push({ path: new URL(req.url).pathname, body });
      const cmd = String((body as any)?.tool_input?.command ?? '');
      if (new URL(req.url).pathname === '/hook/PreToolUse' && /\bgit\s+push\b/.test(cmd))
        return Response.json({ decision: 'deny', reason: 'Denied in Ayojak' });
      return Response.json({});
    },
  });
  return { seen, url: `http://127.0.0.1:${srv.port}`, stop: () => srv.stop(true) };
}

let importSeq = 0;
async function loadPlugin() {
  const dir = mkdtempSync(join(tmpdir(), 'ac-oc-plugin-'));
  const file = join(dir, 'index.js');
  await Bun.write(file, PLUGIN_JS);
  const mod = await import(pathToFileURL(file).href + `?v=${++importSeq}`);
  return mod.default as any;
}

function pluginEnv(url: string) {
  process.env.AC_URL = url;
  process.env.AC_TOKEN = 't';
  process.env.AC_ID = 'oc';
  process.env.AC_PRETOOL_LIMIT_SEC = '620';
}

test('plugin v1: tool.execute.before blocks a denied command, allows the rest', async () => {
  const stub = stubConsole();
  try {
    pluginEnv(stub.url);
    const plugin = await loadPlugin();
    const hooks = await plugin.server();
    await hooks['tool.execute.before'](
      { tool: 'shell', sessionID: 'ses_allow' },
      { args: { command: 'echo hi' } },
    );
    await expect(hooks['tool.execute.before'](
      { tool: 'shell', sessionID: 'ses_allow' },
      { args: { command: 'git push origin main' } },
    )).rejects.toThrow('Denied in Ayojak');
    expect(stub.seen.map(s => s.path)).toEqual(['/hook/SessionStart', '/hook/PreToolUse', '/hook/PreToolUse']);
  } finally { stub.stop(); }
});

test('plugin v1: tool.execute.before fails closed when the console is down', async () => {
  pluginEnv('http://127.0.0.1:1');
  const plugin = await loadPlugin();
  const hooks = await plugin.server();
  await expect(hooks['tool.execute.before'](
    { tool: 'shell', sessionID: 'ses_down' },
    { args: { command: 'echo hi' } },
  )).rejects.toThrow();
});

test('plugin v2 setup: prompt and tool hooks post events and enforce the guard', async () => {
  const stub = stubConsole();
  try {
    pluginEnv(stub.url);
    const plugin = await loadPlugin();
    const captured: Record<string, Function> = {};
    const ctx = {
      session: { hook: async (name: string, fn: Function) => { captured[`session:${name}`] = fn; } },
      tool: { hook: async (name: string, fn: Function) => { captured[`tool:${name}`] = fn; } },
      event: { subscribe: async function* () { /* no events */ } },
    };
    await plugin.setup(ctx);
    await captured['session:prompt']!({ sessionID: 'ses_v2', prompt: { text: 'hello v2' } });
    await captured['tool:execute.before']!({ tool: 'shell', sessionID: 'ses_v2', input: { command: 'echo hi' } });
    await expect(captured['tool:execute.before']!({
      tool: 'shell', sessionID: 'ses_v2', input: { command: 'git push' },
    })).rejects.toThrow('Denied in Ayojak');
    await captured['tool:execute.after']!({ tool: 'shell', sessionID: 'ses_v2', status: 'completed', input: { command: 'echo hi' }, result: 'hi' });
    expect(stub.seen.map(s => s.path)).toEqual([
      '/hook/SessionStart', '/hook/UserPromptSubmit', '/hook/PreToolUse', '/hook/PreToolUse', '/hook/PostToolUse',
    ]);
    expect(stub.seen[1]!.body).toMatchObject({ prompt: 'hello v2', session_id: 'ses_v2' });
    expect(stub.seen[4]!.body).toMatchObject({ tool_name: 'shell', tool_response: 'hi' });
  } finally { stub.stop(); }
});

test('plugin v2 setup: a missing console does not stop a prompt', async () => {
  pluginEnv('http://127.0.0.1:1');
  const plugin = await loadPlugin();
  const captured: Record<string, Function> = {};
  const ctx = {
    session: { hook: async (name: string, fn: Function) => { captured[`session:${name}`] = fn; } },
    tool: { hook: async (name: string, fn: Function) => { captured[`tool:${name}`] = fn; } },
    event: { subscribe: async function* () { /* no events */ } },
  };
  await plugin.setup(ctx);
  await captured['session:prompt']!({ sessionID: 'ses_down2', prompt: { text: 'still fine' } });
  await captured['tool:execute.after']!({ tool: 'shell', sessionID: 'ses_down2', status: 'completed', input: {}, result: null });
});
