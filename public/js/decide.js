// Decides where a task runs. One rule for every task, based on how sensitive its inputs
// are, whether it needs something only the server has, and the state of the connection.
import { FIELD_SCHEMA, LEVELS } from './classifier.js';

// `needs`     what the task can't get on this computer (omit if it needs nothing)
// `summary`   how private inputs are turned into something safe to send
export const TASKS = {
  search: { label: 'Search people and projects', inputs: ['name', 'aadhaar', 'skills', 'workHistory'] },
  intake: { label: 'Read a resume or joining form', inputs: ['name', 'aadhaar', 'pan', 'bankAccount', 'address'] },
  duplicates: { label: 'Find duplicate identities', inputs: ['aadhaar', 'pan', 'email'] },
  health: { label: 'Project health and reminders', inputs: ['projects', 'name'] },
  market: { label: 'Compare pay with the market', inputs: ['salary', 'role', 'workHistory', 'city'], needs: 'market pay ranges', summary: 'job groups' },
  users: { label: 'Sign in and manage users', inputs: ['account'], needs: 'the account list' },
};

export const PLACES = {
  browser: 'This browser',
  both: 'Both',
  server: 'Server',
  wait: 'Waiting for a connection',
  blocked: 'Blocked',
};

// saved: the server's part of the answer is already stored in the vault
export function decide(task, { online = true, saved = false } = {}) {
  const level = Math.max(...task.inputs.map((f) => FIELD_SCHEMA[f]?.level ?? 3)); // unknown fields count as restricted
  const isPrivate = level >= 2;
  const inputs = `Its inputs are ${LEVELS[level].toLowerCase()}`;
  const answer = (place, why) => ({ place, level, isPrivate, why });

  if (!task.needs) return answer('browser', 'Everything it needs is already on this computer, so nothing is sent.');
  if (saved) return answer('browser', `The ${task.needs} it needs are already saved in your vault, so nothing is sent.`);
  if (isPrivate && !task.summary) return answer('blocked', `${inputs} and there is no safe summary to send instead.`);
  if (!online) return answer('wait', `It needs ${task.needs} from the server, and there is no connection right now.`);
  if (isPrivate) return answer('both', `${inputs}, but it needs ${task.needs} from the server. The browser sends only ${task.summary} and finishes the work here.`);
  return answer('server', `It needs ${task.needs}, and uses no employee data.`);
}
