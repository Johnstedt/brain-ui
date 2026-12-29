// Reads and changes the Markdown note files. No network or page code here.

const KEYS = ['due', 'area', 'for', 'done'];
const TASK = /^\s*[-*] \[([ xX])\] (.*)$/;

const clean = (v) => String(v ?? '').replace(/[\r\n|]+/g, ' ').replace(/\s+/g, ' ').trim();
const lines = (text) => text.split(/\r?\n/);

export function isDate(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v ?? '');
  if (!m) return false;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getMonth() === +m[2] - 1 && d.getDate() === +m[3];
}

export function dateString(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return dateString(new Date(y, m - 1, d + n));
}

export function parseTask(line) {
  const m = TASK.exec(line);
  if (!m) return null;
  const [text, ...rest] = m[2].split('|').map((s) => s.trim());
  const task = { raw: line, checked: m[1] !== ' ', text, due: '', area: '', for: '', done: '', extra: [] };
  for (const part of rest) {
    const kv = /^(\w+):\s*(.*)$/.exec(part);
    const key = kv?.[1].toLowerCase();
    if (KEYS.includes(key)) task[key] = kv[2];
    else if (part) task.extra.push(part); // keep anything we don't understand
  }
  return task;
}

export function formatTask(task) {
  const parts = [clean(task.text)];
  for (const key of KEYS) if (clean(task[key])) parts.push(`${key}: ${clean(task[key])}`);
  parts.push(...(task.extra ?? []).map(clean));
  return `- [${task.checked ? 'x' : ' '}] ${parts.join(' | ')}`;
}

export const parseTasks = (text) => lines(text).map(parseTask).filter(Boolean);

function insert(all, heading, line, atTop) {
  let at = all.findIndex((l) => l.trim().toLowerCase() === `## ${heading.toLowerCase()}`);
  if (at < 0) {
    while (all.length && !all.at(-1).trim()) all.pop();
    all.push('', `## ${heading}`, '', line, '');
    return;
  }
  let end = all.findIndex((l, i) => i > at && /^#{1,2} /.test(l));
  if (end < 0) end = all.length;
  const tasks = [];
  for (let i = at + 1; i < end; i++) if (TASK.test(all[i])) tasks.push(i);
  if (tasks.length) {
    all.splice(atTop ? tasks[0] : tasks.at(-1) + 1, 0, line);
    return;
  }
  // Empty section: put the task under the heading's own text, if any.
  let last = at;
  for (let i = at + 1; i < end; i++) if (all[i].trim()) last = i;
  const blanks = end - last - 1;
  all.splice(last + 1, blanks, '', line, '');
}

function locate(all, raw) {
  const i = all.indexOf(raw);
  if (i < 0) throw new Error('That task was changed somewhere else. The list has been reloaded.');
  return i;
}

export function addTask(text, task) {
  const all = lines(text);
  insert(all, 'Open', formatTask({ ...task, checked: false, done: '' }), false);
  return all.join('\n');
}

export function updateTask(text, raw, changes) {
  const all = lines(text);
  const i = locate(all, raw);
  all[i] = formatTask({ ...parseTask(raw), ...changes });
  return all.join('\n');
}

export function setChecked(text, raw, checked, today) {
  const all = lines(text);
  all.splice(locate(all, raw), 1);
  const line = formatTask({ ...parseTask(raw), checked, done: checked ? today : '' });
  insert(all, checked ? 'Done' : 'Open', line, checked);
  return all.join('\n');
}

export function removeTask(text, raw) {
  const all = lines(text);
  all.splice(locate(all, raw), 1);
  return all.join('\n');
}

// Splits open tasks into the Today view's sections. Each task appears once.
export function planDay(tasks, today) {
  const week = addDays(today, 7);
  const plan = { overdue: [], today: [], week: [], promises: [], later: [], undated: [] };
  for (const t of tasks) {
    if (t.checked) continue;
    const due = isDate(t.due) ? t.due : '';
    if (due && due < today) plan.overdue.push(t);
    else if (due === today) plan.today.push(t);
    else if (due && due <= week) plan.week.push(t);
    else if (t.for) plan.promises.push(t);
    else if (due) plan.later.push(t);
    else plan.undated.push(t);
  }
  const byDue = (a, b) => (a.due || '9').localeCompare(b.due || '9');
  for (const key of ['overdue', 'week', 'promises', 'later']) plan[key].sort(byDue);
  return plan;
}

export function parseResponsibilities(text) {
  const items = [];
  let section = '', item = null, field = null;
  for (const line of lines(text)) {
    const h = /^(#{1,3}) (.*)$/.exec(line);
    if (h) {
      item = field = null;
      if (h[1].length < 3) section = h[2].trim();
      else if (section.toLowerCase() !== 'template') {
        item = { name: h[2].trim(), section, note: '', fields: [] };
        items.push(item);
      }
      continue;
    }
    if (!item) continue;
    const f = /^- \*\*(.+?):?\*\*:?\s*(.*)$/.exec(line);
    if (f) item.fields.push((field = { name: f[1], value: f[2].trim() }));
    else if (!line.trim()) field = null;
    else if (field) field.value = `${field.value} ${line.trim()}`.trim();
    else item.note = `${item.note} ${line.trim()}`.trim();
  }
  return items;
}
