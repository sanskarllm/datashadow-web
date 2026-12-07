// Workspace model (projects, tasks, inbox, activity) + local "AI" heuristics:
// project health, risk detection, workload, smart reminders and drafted messages.
// Everything runs in the browser on data held in memory.
import { toDate } from './transforms.js';

const DAY = 86400000;
export const COLORS = ['#7c3aed', '#0891b2', '#059669', '#d97706', '#db2777', '#2563eb', '#65a30d', '#dc2626'];
export const STATUSES = [
  ['todo', 'To Do', '#9ca3af'],
  ['in-progress', 'In Progress', '#f59e0b'],
  ['review', 'Review', '#8b5cf6'],
  ['done', 'Done', '#10b981'],
];
export const PRIORITIES = ['high', 'medium', 'low'];
export const uid = (p) => `${p}_${crypto.randomUUID().slice(0, 8)}`;

export const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
export function isoIn(n) {
  const d = today0();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const daysUntil = (iso) => { const d = toDate(iso); return d ? Math.round((d - today0()) / DAY) : null; };
export const shortDate = (iso) => { const d = toDate(iso); return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—'; };
const first = (name = '') => name.split(' ')[0];
const pctS = (x) => `${Math.round(x * 100)}%`;

const PROJECT_SEED = {
  'Atlas Payments': { desc: 'Rebuild of checkout and the payments ledger with redesigned UX flows', start: -120, due: 45, color: 0 },
  'Orion Data Platform': { desc: 'Unified data lake with streaming ingestion and an ML feature store', start: -200, due: 25, color: 1 },
  'Beacon Churn Model': { desc: 'Predictive churn scoring with automated retention playbooks', start: -60, due: 70, color: 3 },
  'Nimbus Enterprise Launch': { desc: 'Go-to-market for the enterprise tier across EMEA and APAC', start: -90, due: 12, color: 2 },
  'Helix Design System': { desc: 'Shared component library, design tokens and accessibility guidelines', start: -150, due: 60, color: 4 },
  'Quartz Onboarding Revamp': { desc: 'New-hire onboarding journey, checklists and buddy programme', start: -40, due: 50, color: 5 },
};

// [project, title, status, priority, assignee, dueOffset, tag, daysInStatus]
const TASK_SEED = [
  ['Atlas Payments', 'Checkout flow redesign', 'in-progress', 'high', 'Arjun Reddy', 6, 'design', 3],
  ['Atlas Payments', 'Payment retries & idempotency', 'in-progress', 'high', 'Ananya Iyer', 3, 'engineering', 5],
  ['Atlas Payments', 'Ledger reconciliation service', 'todo', 'high', 'Ananya Iyer', 12, 'engineering', 9],
  ['Atlas Payments', 'Card form accessibility audit', 'review', 'medium', 'Neha Gupta', -1, 'frontend', 6],
  ['Atlas Payments', 'Load test payment API', 'todo', 'medium', 'Sameer Khan', 14, 'engineering', 9],
  ['Atlas Payments', 'Release notes v2', 'done', 'low', 'Neha Gupta', -5, 'docs', 5],
  ['Orion Data Platform', 'Streaming ingestion pipeline', 'in-progress', 'high', 'Ishaan Bose', 4, 'engineering', 4],
  ['Orion Data Platform', 'Feature store schema', 'done', 'medium', 'Priya Nair', -2, 'data', 2],
  ['Orion Data Platform', 'Kubernetes autoscaling', 'done', 'high', 'Sameer Khan', -10, 'infra', 10],
  ['Orion Data Platform', 'Data quality checks', 'done', 'medium', 'Ishaan Bose', -20, 'data', 20],
  ['Orion Data Platform', 'Airflow migration', 'done', 'medium', 'Ishaan Bose', -30, 'infra', 30],
  ['Orion Data Platform', 'Lineage dashboard', 'done', 'low', 'Priya Nair', -15, 'data', 15],
  ['Orion Data Platform', 'Dataset access controls', 'done', 'high', 'Rohan Mehta', -8, 'security', 8],
  ['Beacon Churn Model', 'Churn label definition', 'done', 'high', 'Priya Nair', -20, 'research', 20],
  ['Beacon Churn Model', 'Baseline model', 'done', 'high', 'Priya Nair', -6, 'data', 6],
  ['Beacon Churn Model', 'Retention playbook copy', 'review', 'medium', 'Aditya Joshi', 1, 'content', 5],
  ['Beacon Churn Model', 'Scoring regression tests', 'todo', 'medium', 'Rahul K. Verma', 9, 'qa', 4],
  ['Nimbus Enterprise Launch', 'Pricing page', 'done', 'high', 'Aditya Joshi', -12, 'product', 12],
  ['Nimbus Enterprise Launch', 'EMEA partner list', 'done', 'medium', 'Vikram Singh', -9, 'sales', 9],
  ['Nimbus Enterprise Launch', 'Sales enablement deck', 'done', 'medium', 'Vikram Singh', -4, 'sales', 4],
  ['Nimbus Enterprise Launch', 'Launch webinar', 'in-progress', 'high', 'Vikram Singh', 3, 'marketing', 2],
  ['Nimbus Enterprise Launch', 'Contract templates', 'done', 'low', 'Meera Krishnan', -14, 'finance', 14],
  ['Nimbus Enterprise Launch', 'Launch FAQ', 'done', 'low', 'Aditya Joshi', -3, 'content', 3],
  ['Helix Design System', 'Colour tokens', 'done', 'high', 'Arjun Reddy', -40, 'design', 40],
  ['Helix Design System', 'Typography scale', 'done', 'medium', 'Arjun Reddy', -30, 'design', 30],
  ['Helix Design System', 'Button & input components', 'done', 'high', 'Ananya Iyer', -18, 'frontend', 18],
  ['Helix Design System', 'Accessibility guidelines', 'done', 'medium', 'Arjun Reddy', -7, 'docs', 7],
  ['Helix Design System', 'Data table component', 'in-progress', 'medium', 'Neha Gupta', 16, 'frontend', 3],
  ['Quartz Onboarding Revamp', 'Onboarding checklist v2', 'done', 'high', 'Kavya Sharma', -6, 'people', 6],
  ['Quartz Onboarding Revamp', 'Buddy programme guide', 'in-progress', 'medium', 'Kavya Sharma', 2, 'people', 6],
  ['Quartz Onboarding Revamp', 'Laptop provisioning flow', 'todo', 'medium', 'Divya Menon', 7, 'ops', 10],
  ['Quartz Onboarding Revamp', 'Welcome kit vendors', 'todo', 'low', 'Divya Menon', 20, 'ops', 10],
];

function newProject(name, i) {
  const s = PROJECT_SEED[name];
  return {
    id: uid('prj'), name, color: COLORS[(s?.color ?? i) % COLORS.length], description: s?.desc || '',
    start: isoIn(s?.start ?? -14), due: isoIn(s?.due ?? 60), createdAt: Date.now(),
  };
}

// Brings any vault (new, demo or older) up to the workspace model.
export function ensureWorkspace(state, { demo = false } = {}) {
  state.projects ||= [];
  state.tasks ||= [];
  state.inbox ||= [];
  state.activity ||= [];
  const names = new Set(state.projects.map((p) => p.name.toLowerCase()));
  for (const e of state.employees) for (const p of e.projects || []) {
    if (p.name && !names.has(p.name.toLowerCase())) {
      names.add(p.name.toLowerCase());
      state.projects.push(newProject(p.name, state.projects.length));
    }
  }
  if (demo && !state.tasks.length) seedDemo(state);
  return state;
}

function seedDemo(state) {
  const empBy = (n) => state.employees.find((e) => e.name === n);
  const prjBy = (n) => state.projects.find((p) => p.name === n);
  const now = Date.now();
  for (const [pn, title, status, priority, who, due, tag, since] of TASK_SEED) {
    const p = prjBy(pn);
    if (!p) continue;
    state.tasks.push({ id: uid('tsk'), title, projectId: p.id, status, priority, assigneeId: empBy(who)?.id || null, due: isoIn(due), tag, statusSince: now - since * DAY, createdAt: now - (since + 5) * DAY });
  }
  const act = (minsAgo, text, ai = false) => state.activity.push({ ts: now - minsAgo * 60000, text, ai });
  act(25, 'AI flagged Atlas Payments velocity below plan', true);
  act(70, 'Priya Nair completed “Feature store schema” in Orion Data Platform');
  act(140, 'AI scheduled a reminder to Neha Gupta about the accessibility audit', true);
  act(200, 'Vikram Singh moved “Launch webinar” to In Progress');
  act(320, 'Kavya Sharma completed “Onboarding checklist v2” in Quartz Onboarding Revamp');
  act(600, 'AI generated the weekly digest', true);
  refreshInbox(state);
  const digest = state.inbox.find((n) => n.type === 'digest');
  if (digest) digest.read = true;
}

// ---------------------------------------------------------------- analysis
export const liveTasks = (state) => state.tasks.filter((t) => !t.deferred);

export function projectMembers(state, p) {
  const ids = new Set();
  for (const e of state.employees) {
    if (e.status === 'exited') continue;
    if ((e.projects || []).some((x) => x.name.toLowerCase() === p.name.toLowerCase() && x.status !== 'completed')) ids.add(e.id);
  }
  for (const t of liveTasks(state)) if (t.projectId === p.id && t.assigneeId && t.status !== 'done') ids.add(t.assigneeId);
  return [...ids].map((id) => state.employees.find((e) => e.id === id)).filter((e) => e && e.status !== 'exited');
}

export function projectStats(state, p) {
  const tasks = liveTasks(state).filter((t) => t.projectId === p.id);
  const total = tasks.length;
  const done = tasks.filter((t) => t.status === 'done').length;
  const progress = total ? done / total : 0;
  const s = toDate(p.start), d = toDate(p.due), now = today0();
  const elapsed = s && d && d > s ? Math.min(1, Math.max(0, (now - s) / (d - s))) : 0;
  const overdue = tasks.filter((t) => t.status !== 'done' && t.due && daysUntil(t.due) < 0);
  const stalled = tasks.filter((t) => t.status === 'review' && t.statusSince && (Date.now() - t.statusSince) / DAY >= 4);
  const gap = elapsed - progress;
  let health;
  if (total && done === total) health = 'Done';
  else if (!total) health = 'Monitoring';
  else if (gap > 0.25 || overdue.length >= 2) health = 'At risk';
  else if (gap > 0.1 || stalled.length || overdue.length) health = 'Monitoring';
  else if (gap <= -0.05) health = 'Healthy';
  else health = 'On track';
  return { tasks, total, done, progress, elapsed, gap, overdue, stalled, health, members: projectMembers(state, p), daysLeft: daysUntil(p.due) };
}

export function workload(state) {
  return state.employees.filter((e) => e.status === 'active').map((e) => {
    const open = liveTasks(state).filter((t) => t.assigneeId === e.id && t.status !== 'done');
    const projects = new Set([...open.map((t) => t.projectId), ...state.projects.filter((p) => (e.projects || []).some((x) => x.name === p.name && x.status === 'active')).map((p) => p.id)]);
    return {
      e, open, projects: projects.size,
      high: open.filter((t) => t.priority === 'high').length,
      dueSoon: open.filter((t) => { const n = daysUntil(t.due); return n !== null && n <= 7; }).length,
      overdue: open.filter((t) => daysUntil(t.due) < 0).length,
      score: open.length + open.filter((t) => t.priority === 'high').length * 0.5,
    };
  }).sort((a, b) => b.score - a.score);
}

export function detectRisks(state) {
  const out = [];
  for (const p of state.projects) {
    const st = projectStats(state, p);
    if (st.health === 'Done') continue;
    if (st.gap > 0.15) out.push({ sev: st.gap > 0.25 ? 3 : 2, kind: 'velocity', projectId: p.id, short: `${p.name} velocity is ${pctS(st.gap)} below plan`, text: `${p.name} is ${pctS(st.gap)} behind plan: ${st.done} of ${st.total} tasks done with ${pctS(st.elapsed)} of the timeline used.` });
    for (const t of st.stalled) {
      const d = Math.floor((Date.now() - t.statusSince) / DAY);
      out.push({ sev: 2, kind: 'stalled', projectId: p.id, taskId: t.id, short: `“${t.title}” is stalled in Review`, text: `“${t.title}” (${p.name}) has been in Review for ${d} days.` });
    }
    for (const t of st.overdue) {
      const d = -daysUntil(t.due);
      out.push({ sev: 2, kind: 'overdue', projectId: p.id, taskId: t.id, short: `“${t.title}” is ${d} day${d > 1 ? 's' : ''} overdue`, text: `“${t.title}” (${p.name}) was due ${d} day${d > 1 ? 's' : ''} ago.` });
    }
  }
  for (const w of workload(state)) if (w.open.length >= 4) out.push({ sev: 1, kind: 'overload', empId: w.e.id, short: `${w.e.name} has ${w.open.length} open tasks`, text: `${w.e.name} is carrying ${w.open.length} open tasks (${w.high} high priority) across ${w.projects} projects.` });
  return out.sort((a, b) => b.sev - a.sev);
}

// ---------------------------------------------------------------- drafted messages
const sign = (state) => `— ${state.signature || 'People Ops'}`;

export function nudgeDraft(state, t, kind) {
  const e = state.employees.find((x) => x.id === t.assigneeId);
  const p = state.projects.find((x) => x.id === t.projectId);
  const n = daysUntil(t.due);
  const hi = `Hi ${first(e?.name) || 'there'},`;
  if (kind === 'overdue') return `${hi}\n\nQuick check-in on “${t.title}” for ${p?.name}. It was due ${-n} day${-n > 1 ? 's' : ''} ago. Is anything blocking you? If it needs more time, share a new date and I'll update the plan.\n\nThanks!\n${sign(state)}`;
  if (kind === 'stalled') return `${hi}\n\n“${t.title}” has been waiting in Review for a few days. Could you ping your reviewer, or tell me who should pick it up? Getting it merged keeps ${p?.name} on schedule.\n\n${sign(state)}`;
  return `${hi}\n\nFriendly reminder: “${t.title}” for ${p?.name} is due ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`} (${shortDate(t.due)}). Let me know if you need anything.\n\n${sign(state)}`;
}

export function briefingDraft(state, e, p) {
  const st = projectStats(state, p);
  const mine = (e.skills || []).map((s) => s.toLowerCase());
  const open = st.tasks.filter((t) => t.status !== 'done');
  const fit = open.filter((t) => mine.some((s) => t.tag && (s.includes(t.tag) || t.tag.includes(s.split(' ')[0])))).concat(open.filter((t) => t.priority === 'high'));
  const picks = [...new Set(fit)].slice(0, 3);
  const team = st.members.filter((m) => m.id !== e.id).slice(0, 4);
  const risk = detectRisks(state).find((r) => r.projectId === p.id);
  const lines = [
    `Hi ${first(e.name)},`,
    '',
    `You're joining **${p.name}**. ${p.description ? p.description + '.' : ''} Here's where things stand right now:`,
    '',
    `- **Progress:** ${st.done} of ${st.total} tasks done (${pctS(st.progress)}). Due ${shortDate(p.due)}, ${st.daysLeft} days left. Health: ${st.health}.`,
    `- **Team:** ${team.length ? team.map((m) => `${m.name} (${m.role})`).join(', ') : 'you are the first member'}.`,
    `- **Where you can help first:** ${picks.length ? picks.map((t) => `“${t.title}” (${t.priority}, due ${shortDate(t.due)})`).join('; ') : 'sync with the team to pick up the next item'}.`,
    `- **Watch out for:** ${risk ? risk.text : 'nothing flagged at the moment.'}`,
    '',
    `As a ${e.role}, your ${(e.skills || []).slice(0, 2).join(' and ') || 'experience'} will be useful here. Suggested first step: a 20-minute intro with ${team[0] ? first(team[0].name) : 'the project lead'}.`,
    '',
    `Welcome aboard!`,
    sign(state),
  ];
  return lines.join('\n');
}

export function digestDraft(state) {
  const done = liveTasks(state).filter((t) => t.status === 'done' && Date.now() - (t.statusSince || 0) < 7 * DAY);
  const risks = detectRisks(state);
  const lines = [
    `**Weekly digest**`,
    '',
    `- ${done.length} task${done.length === 1 ? '' : 's'} completed this week`,
    `- ${liveTasks(state).filter((t) => t.status !== 'done').length} open tasks across ${state.projects.length} projects`,
    `- ${risks.filter((r) => r.sev >= 2).length} issue(s) need attention`,
    '',
    ...state.projects.map((p) => { const s = projectStats(state, p); return `- ${p.name}: ${pctS(s.progress)} complete · ${s.health}`; }),
  ];
  return lines.join('\n');
}

// ---------------------------------------------------------------- smart inbox generation
function weekKey() { const d = today0(); const onejan = new Date(d.getFullYear(), 0, 1); return `${d.getFullYear()}-w${Math.ceil(((d - onejan) / DAY + onejan.getDay() + 1) / 7)}`; }

export function refreshInbox(state) {
  const have = new Set(state.inbox.map((n) => n.key));
  const add = [];
  const push = (n) => { if (!have.has(n.key)) { have.add(n.key); add.push({ id: uid('ntf'), ts: Date.now(), read: false, ...n }); } };
  const tomorrow9 = (() => { const d = today0(); d.setDate(d.getDate() + 1); d.setHours(9); return d.getTime(); })();

  for (const t of liveTasks(state)) {
    if (t.status === 'done' || !t.assigneeId) continue;
    const e = state.employees.find((x) => x.id === t.assigneeId);
    const n = daysUntil(t.due);
    let kind = null;
    if (n !== null && n < 0) kind = 'overdue';
    else if (t.status === 'review' && (Date.now() - (t.statusSince || Date.now())) / DAY >= 4) kind = 'stalled';
    else if (n !== null && n <= 2) kind = 'due';
    if (!kind) continue;
    push({
      key: `rem:${t.id}:${kind}`, type: 'reminder', taskId: t.id, projectId: t.projectId, to: e?.id,
      title: kind === 'overdue' ? `Overdue: ${t.title}` : kind === 'stalled' ? `Stalled in Review: ${t.title}` : `Due ${n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`}: ${t.title}`,
      preview: `Nudge for ${e?.name || 'assignee'}, ready to send`,
      draft: nudgeDraft(state, t, kind), channel: 'slack', status: kind === 'due' ? 'scheduled' : 'draft', scheduledFor: kind === 'due' ? tomorrow9 : null,
    });
  }
  for (const r of detectRisks(state)) {
    if (r.kind === 'overdue') continue;
    const p = state.projects.find((x) => x.id === r.projectId);
    push({
      key: `ins:${r.kind}:${r.projectId || r.empId}:${r.taskId || ''}`, type: 'insight', projectId: r.projectId,
      title: r.short, preview: r.text,
      body: r.text + (r.kind === 'velocity' ? `\n\nSuggestion: ask the AI Assistant to “cut scope on ${p?.name}” for a list of tasks that could move to a later phase.` : r.kind === 'overload' ? '\n\nSuggestion: move one high-priority task to someone with spare capacity (see Team).' : '\n\nSuggestion: nudge the reviewer or reassign the review.'),
      status: 'info',
    });
  }
  push({ key: `dig:${weekKey()}`, type: 'digest', title: 'Your weekly digest is ready', preview: 'Completed work, open tasks and project health', body: digestDraft(state), status: 'info' });
  state.inbox.unshift(...add);
  return add.length;
}
