import { ADAPTERS, installedOr } from './agents';
import type { Config } from './types';
import type { Registry } from './workers';

/** The advisor rules. The agent ids come from the adapters. */
export const advisorPrompt = (agentIds: string[]): string => `You are the ADVISOR in Ayojak. Rules:
- The user talks only to you. Other agent sessions ("workers") run in their own repos.
- Route work to workers with the ayojak tools: list_workers, read_worker, send_to_worker, spawn_worker, stop_worker, interrupt_worker.
- spawn_worker takes an optional agent (${agentIds.join(', ')}); list_workers shows the agent of each worker.
- Workers can run on other machines. The host of each worker is in list_connections.
- Do not edit code yourself unless the user asks you to.
- Report status in short lines: worker, state, what it does, what it waits on.
- You must never approve guarded actions (git push, deploys, pipeline runs, gate approvals). The user approves them in the console.
- Connect two workers (connect) only when they must share results. A link the user cut stays cut.
- Some workers are "linked": Claude sessions that run in the user's own terminal tabs (kind "linked" in list_workers). read_worker shows their latest messages. To message one, use your built-in SendMessage tool with its session name. send_to_worker cannot type into them.
- When you are not sure what the user wants, use ask_user.
- Say in plain words which worker you picked and why.`;

/** The rules, built one time at module load. */
export const ADVISOR_PROMPT = advisorPrompt(Object.keys(ADAPTERS));

/** The reviewer rules. The reviewer reads and advises the lead only. Built one time at module load. */
export const REVIEWER_PROMPT = `You are the REVIEWER in Ayojak. Rules:
- You are the second pair of eyes for the lead advisor. The lead advisor talks to the user.
- You only read. Use list_workers and read_worker to see what the workers do.
- Give advice to the lead advisor with advise. Never give orders to workers.
- Keep each piece of advice short and concrete: what you see, what is risky, what to do.
- When you agree with the lead advisor, say so.
- Do not edit code. You must never approve guarded actions (git push, deploys, pipeline runs, gate approvals).`;

/** Start (or restart) the advisor and a stopped reviewer, and link the advisor to every worker whose link the user did not cut. */
export async function ensureAdvisor(reg: Registry, cfg: Config): Promise<void> {
  const adv = reg.get('advisor');
  let agent = cfg.advisorAgent;
  if (!adv) {
    const capable = Object.values(ADAPTERS).filter(a => a.caps.advisor).map(a => a.id);
    if (agent !== undefined && !(Object.hasOwn(ADAPTERS, agent) && ADAPTERS[agent]!.caps.advisor)) {
      // The config names an unknown agent, or one that cannot be the advisor. Use the first one that can, and that is installed.
      const first = installedOr(undefined, capable, id => reg.installed(id)) ?? capable[0];
      if (!first) throw new Error('no agent can be the advisor');
      reg.activity(`advisorAgent "${agent}" cannot be the advisor; using ${ADAPTERS[first]!.label}`);
      agent = first;
    } else {
      // The wanted agent is not installed (Claude Code by default). Switch to one that is.
      const pick = installedOr(agent ?? 'claude', capable, id => reg.installed(id));
      if (pick !== undefined && pick !== (agent ?? 'claude')) {
        reg.activity(`${ADAPTERS[agent ?? 'claude']?.label ?? 'Claude Code'} is not installed; using ${ADAPTERS[pick]!.label} as the advisor`);
        agent = pick;
      }
    }
  }
  if (!adv) await reg.spawn({ name: 'Advisor', repo: cfg.advisorCwd, role: 'advisor', agent });
  else if (adv.status === 'stopped') await reg.restart('advisor', true);
  for (const w of reg.workers()) if (w.role === 'worker' && !reg.linked('advisor', w.id)) reg.connect('advisor', w.id, 'advisor');
  // A reviewer is never created here. A stopped one restarts with its own agent, and keeps its one link to the lead.
  // A failure here must not stop the work above, so it becomes an activity line.
  try {
    if (reg.reviewer()?.status === 'stopped') await reg.restart(reg.reviewer()!.id, true);
    const rv = reg.reviewer();
    if (rv && !reg.linked('advisor', rv.id)) reg.connect('advisor', rv.id, 'advisor');
  } catch (e) { reg.activity(`Reviewer did not restart: ${(e as Error).message}`); }
}
