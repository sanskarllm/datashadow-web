// On-device "AI Assistant". A simulated LLM: intent detection + entity matching +
// templated reasoning over the vault data. No model download and no network calls,
// so no employee data ever leaves the tab.
import { projectStats, workload, detectRisks, nudgeDraft, briefingDraft, digestDraft, shortDate, daysUntil, uid, isoIn } from './workspace.js';

const first = (n = '') => n.split(' ')[0];
const pct = (x) => `${Math.round(x * 100)}%`;

const INTENTS = [
  ['scope', /\b(scope|descope|cut|trim|reduce|drop|mvp|hit the deadline|make the deadline)\b/i],
  ['tasks', /\b(generate|create|break ?down|plan out|task list|subtasks?|backlog for|tasks for)\b/i],
  ['onboarding', /\b(onboard\w*|briefing|new hire|ramp[- ]?up|welcome)\b/i],
  ['draft', /\b(draft|write|compose|message|email|announce\w*|slack|update for)\b/i],
  ['reminders', /\b(remind\w*|follow[- ]?ups?|nudge|chase|overdue|due soon)\b/i],
  ['risks', /\b(risks?|issues?|problems?|blockers?|behind|late|delay\w*|worr\w*|attention)\b/i],
  ['workload', /\b(workload|capacity|busy|overload\w*|bandwidth|who has|free|available|utili[sz]ation)\b/i],
  ['status', /\b(status|progress|how is|how's|how are|update on|overview|summary|health)\b/i],
];

export function detect(q, state) {
  const intent = (INTENTS.find(([, re]) => re.test(q)) || ['help'])[0];
  const lq = q.toLowerCase();
  const project = state.projects.find((p) => lq.includes(p.name.toLowerCase()) || lq.includes(p.name.split(' ')[0].toLowerCase()));
  const person = state.employees.find((e) => e.status !== 'exited' && (lq.includes(e.name.toLowerCase()) || new RegExp(`\\b${first(e.name).toLowerCase()}\\b`).test(lq)));
  return { intent, project, person };
}

const TASK_TEMPLATES = {
  default: [['Define success metrics', 'planning', 'high'], ['Stakeholder kickoff', 'planning', 'medium'], ['Draft technical approach', 'engineering', 'high'], ['Build first milestone', 'engineering', 'high'], ['QA & acceptance testing', 'qa', 'medium'], ['Launch communication', 'content', 'low']],
  data: [['Audit source data quality', 'data', 'high'], ['Define feature set', 'data', 'high'], ['Train baseline model', 'data', 'medium'], ['Offline evaluation report', 'research', 'medium'], ['Productionise scoring job', 'engineering', 'high'], ['Monitoring & drift alerts', 'infra', 'low']],
  design: [['Audit current components', 'design', 'medium'], ['Token naming convention', 'design', 'high'], ['Figma library update', 'design', 'medium'], ['Accessibility contrast pass', 'design', 'high'], ['Usage documentation', 'docs', 'low']],
  launch: [['Positioning & messaging', 'marketing', 'high'], ['Sales enablement session', 'sales', 'medium'], ['Pricing sign-off', 'finance', 'high'], ['Press & partner outreach', 'marketing', 'medium'], ['Post-launch review', 'planning', 'low']],
  people: [['Map current journey', 'people', 'medium'], ['Draft new checklist', 'people', 'high'], ['Pilot with next cohort', 'people', 'high'], ['Collect feedback survey', 'research', 'low'], ['Roll out to all teams', 'ops', 'medium']],
};
function templateFor(p) {
  const s = `${p.name} ${p.description}`.toLowerCase();
  if (/data|model|churn|ml|analytics/.test(s)) return TASK_TEMPLATES.data;
  if (/design|token|component/.test(s)) return TASK_TEMPLATES.design;
  if (/launch|market|sales|go-to/.test(s)) return TASK_TEMPLATES.launch;
  if (/onboard|people|hire|hr/.test(s)) return TASK_TEMPLATES.people;
  return TASK_TEMPLATES.default;
}

function bestAssignee(state, p, tag) {
  const wl = workload(state);
  const members = new Set(projectStats(state, p).members.map((m) => m.id));
  const cand = wl.filter((w) => members.has(w.e.id)).sort((a, b) => {
    const fa = (a.e.skills || []).some((s) => s.toLowerCase().includes(tag)) ? -2 : 0;
    const fb = (b.e.skills || []).some((s) => s.toLowerCase().includes(tag)) ? -2 : 0;
    return fa + a.score - (fb + b.score);
  });
  return cand[0]?.e || null;
}

// Returns { text, actions: [{ label, act, data }] }
export function respond(q, state) {
  const { intent, project, person } = detect(q, state);
  const projects = state.projects.map((p) => ({ p, s: projectStats(state, p) }));
  const live = projects.filter((x) => x.s.health !== 'Done');
  const risks = detectRisks(state);

  switch (intent) {
    case 'status': {
      if (project) {
        const s = projectStats(state, project);
        const byStatus = (k) => s.tasks.filter((t) => t.status === k).length;
        const r = risks.filter((x) => x.projectId === project.id);
        return {
          text: `### ${project.name} — ${s.health}\n\n- **Progress:** ${s.done} of ${s.total} tasks done (${pct(s.progress)}), with ${pct(s.elapsed)} of the timeline elapsed.\n- **Board:** ${byStatus('todo')} to do · ${byStatus('in-progress')} in progress · ${byStatus('review')} in review.\n- **Deadline:** ${shortDate(project.due)} (${s.daysLeft} days left).\n- **Team:** ${s.members.map((m) => first(m.name)).join(', ') || 'nobody assigned yet'}.\n\n${r.length ? `**Needs attention:**\n${r.slice(0, 3).map((x) => `- ${x.text}`).join('\n')}` : 'Nothing is flagged on this project right now. 👍'}`,
          actions: [{ label: `Open ${project.name} board`, act: 'ai-open-board', data: project.id }],
        };
      }
      return {
        text: `### Portfolio status\n\n${live.map(({ p, s }) => `- **${p.name}**: ${pct(s.progress)} complete · ${s.health}${s.overdue.length ? ` · ${s.overdue.length} overdue` : ''} · due ${shortDate(p.due)}`).join('\n')}\n\n${risks.filter((r) => r.sev >= 2).length} item(s) need attention. Ask me *“what are the risks?”* for details.`,
      };
    }
    case 'workload': {
      const wl = workload(state);
      const heavy = wl.filter((w) => w.score >= 3);
      const light = [...wl].reverse().filter((w) => w.open.length <= 1).slice(0, 3);
      return {
        text: `### Team workload\n\n${wl.slice(0, 6).map((w) => `- **${w.e.name}**: ${w.open.length} open (${w.high} high) across ${w.projects} project${w.projects === 1 ? '' : 's'}${w.overdue ? ` · ⚠ ${w.overdue} overdue` : ''}`).join('\n')}\n\n${heavy.length ? `**Stretched:** ${heavy.map((w) => first(w.e.name)).join(', ')}. ` : ''}${light.length ? `**Has capacity:** ${light.map((w) => `${first(w.e.name)} (${w.e.role})`).join(', ')}. Consider rebalancing one high-priority task.` : ''}`,
      };
    }
    case 'risks': {
      const list = (project ? risks.filter((r) => r.projectId === project.id) : risks).slice(0, 6);
      if (!list.length) return { text: `I don't see any risks${project ? ` on ${project.name}` : ''} right now. Everything is on plan.` };
      return {
        text: `### ${list.length} risk${list.length > 1 ? 's' : ''} detected${project ? ` on ${project.name}` : ''}\n\n${list.map((r) => `- ${r.sev === 3 ? '🔴' : r.sev === 2 ? '🟠' : '🟡'} ${r.text}`).join('\n')}\n\n**Recommended next steps:**\n- Send the drafted reminders for overdue and stalled items.\n- Review scope on the most at-risk project.\n- Rebalance work away from anyone with 4+ open tasks.`,
        actions: [{ label: 'Queue smart reminders in Inbox', act: 'ai-reminders' }],
      };
    }
    case 'reminders': {
      const items = state.tasks.filter((t) => t.status !== 'done' && t.assigneeId).map((t) => ({ t, n: daysUntil(t.due) })).filter((x) => x.n !== null && x.n <= 3).sort((a, b) => a.n - b.n);
      if (!items.length) return { text: 'No tasks are overdue or due in the next 3 days. No reminders needed.' };
      return {
        text: `### Suggested reminders\n\n${items.slice(0, 6).map(({ t, n }) => { const e = state.employees.find((x) => x.id === t.assigneeId); return `- **${first(e?.name)}** · “${t.title}” · ${n < 0 ? `${-n}d overdue` : n === 0 ? 'due today' : `due in ${n}d`}`; }).join('\n')}\n\nHere's the first one, ready to send:\n\n> ${nudgeDraft(state, items[0].t, items[0].n < 0 ? 'overdue' : 'due').replace(/\n/g, '\n> ')}`,
        actions: [{ label: `Queue ${items.length} reminder(s) in Inbox`, act: 'ai-reminders' }],
      };
    }
    case 'scope': {
      const target = project ? { p: project, s: projectStats(state, project) } : [...live].sort((a, b) => b.s.gap - a.s.gap)[0];
      if (!target) return { text: 'There are no active projects to analyse.' };
      const open = target.s.tasks.filter((t) => t.status !== 'done');
      const order = { low: 0, medium: 1, high: 2 };
      const todo = open.filter((t) => t.status === 'todo').sort((a, b) => order[a.priority] - order[b.priority]);
      const n = Math.max(1, Math.ceil(open.length / 3));
      const soft = todo.filter((t) => t.priority !== 'high');
      const cut = (soft.length ? soft : todo).slice(0, n);
      const after = (target.s.done) / Math.max(1, target.s.total - cut.length);
      return {
        text: `### Scope options for ${target.p.name}\n\nRight now it's **${pct(target.s.progress)} done with ${pct(target.s.elapsed)} of the time used** (${target.s.health}). To protect the ${shortDate(target.p.due)} deadline, move these to a follow-up phase:\n\n${cut.map((t) => `- “${t.title}” (${t.priority}, ${t.tag})`).join('\n') || '- Nothing obvious to cut. All remaining work is already in progress.'}\n\nWith a smaller Phase 1, completion jumps from ${pct(target.s.progress)} to **${pct(Math.min(1, after))}** and frees roughly ${cut.length * 3} working days for the high-priority work already in progress. Deferred tasks stay in the vault and can be restored from the Board.`,
        actions: cut.length ? [{ label: `Move ${cut.length} task(s) to “Phase 2”`, act: 'ai-descope', data: cut.map((t) => t.id) }] : [],
      };
    }
    case 'tasks': {
      const p = project || [...live].sort((a, b) => a.s.total - b.s.total)[0]?.p;
      if (!p) return { text: 'Create a project first, then I can break it down into tasks.' };
      const have = new Set(state.tasks.filter((t) => t.projectId === p.id).map((t) => t.title.toLowerCase()));
      const gen = templateFor(p).filter(([title]) => !have.has(title.toLowerCase())).map(([title, tag, priority], i) => {
        const who = bestAssignee(state, p, tag);
        return { id: uid('tsk'), title, tag, priority, projectId: p.id, status: 'todo', assigneeId: who?.id || null, due: isoIn(7 + i * 5), statusSince: Date.now(), createdAt: Date.now() };
      });
      return {
        text: `### Proposed tasks for ${p.name}\n\n${gen.map((t) => { const e = state.employees.find((x) => x.id === t.assigneeId); return `- **${t.title}** · ${t.tag} · ${t.priority} · ${e ? first(e.name) : 'unassigned'} · due ${shortDate(t.due)}`; }).join('\n')}\n\nAssignees were picked by skill match and current workload.`,
        actions: [{ label: `Add ${gen.length} tasks to the Board`, act: 'ai-add-tasks', data: gen }],
      };
    }
    case 'draft': {
      if (person && !/leadership|team|everyone|stakeholder/i.test(q)) {
        const t = state.tasks.find((x) => x.assigneeId === person.id && x.status !== 'done');
        return { text: t ? `Here's a message for ${first(person.name)}:\n\n> ${nudgeDraft(state, t, daysUntil(t.due) < 0 ? 'overdue' : 'due').replace(/\n/g, '\n> ')}` : `${first(person.name)} has no open tasks. Here's a quick thank-you note:\n\n> Hi ${first(person.name)}, thanks for closing out your work this sprint. Really appreciated! 🙌` };
      }
      const healthy = live.filter((x) => ['Healthy', 'On track'].includes(x.s.health));
      const atRisk = live.filter((x) => x.s.health === 'At risk');
      return {
        text: `Here's a status update you can send to leadership:\n\n> **Weekly update: ${state.employees.filter((e) => e.status === 'active').length}-person team, ${live.length} active projects**\n>\n> ✅ **On track:** ${healthy.map((x) => `${x.p.name} (${pct(x.s.progress)})`).join(', ') || '—'}\n> ⚠️ **Needs attention:** ${atRisk.map((x) => `${x.p.name}: ${pct(x.s.gap)} behind plan`).join(', ') || 'none'}\n> 📌 **This week:** ${risks.filter((r) => r.sev >= 2).length} open issues; reminders are going out to owners and we're reviewing scope where needed.\n>\n> Happy to go deeper on any of these.`,
      };
    }
    case 'onboarding': {
      const e = person || [...state.employees].filter((x) => x.status === 'active').sort((a, b) => (b.joinDate || '').localeCompare(a.joinDate || ''))[0];
      const p = project || state.projects.find((x) => (e?.projects || []).some((y) => y.name === x.name && y.status === 'active')) || live[0]?.p;
      if (!e || !p) return { text: 'I need at least one employee and one project to write a briefing.' };
      return { text: `Onboarding briefing for **${e.name}** on **${p.name}**:\n\n> ${briefingDraft(state, e, p).replace(/\n/g, '\n> ')}`, actions: [{ label: `Open assign flow for ${first(e.name)}`, act: 'ai-assign', data: { empId: e.id, projectId: p.id } }] };
    }
    default:
      return {
        text: `I can help with your projects and team. All analysis runs **in this tab**, so nothing is sent to a server. Try:\n\n- *“What's the status of ${live[0]?.p.name || 'a project'}?”*\n- *“Who is overloaded?”* or *“What are the risks?”*\n- *“Which reminders should I send?”*\n- *“How can we cut scope to hit the deadline?”*\n- *“Generate tasks for ${live[live.length - 1]?.p.name || 'a project'}”*\n- *“Draft a status update for leadership”*\n- *“Write an onboarding briefing for ${state.employees[0] ? first(state.employees[0].name) : 'a new hire'}”*\n\n${digestDraft(state)}`,
      };
  }
}
