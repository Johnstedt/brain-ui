import test from 'node:test';
import assert from 'node:assert/strict';
import * as n from '../notes.js';

const FILE = `# Todo

Intro.

## Open

- [ ] Alpha | due: 2027-01-05 | area: AB | for: Sam
- [ ] Beta | custom thing

## Done
`;

test('parses fields and keeps unknown parts', () => {
  const [a, b] = n.parseTasks(FILE);
  assert.deepEqual([a.text, a.due, a.area, a.for], ['Alpha', '2027-01-05', 'AB', 'Sam']);
  assert.equal(n.formatTask(a), a.raw);
  assert.equal(n.formatTask(b), b.raw);
});

test('adds to the end of Open, without letting text break the format', () => {
  const out = n.addTask(FILE, { text: 'Ring | mormor\nnu', due: '', area: '', for: '' });
  assert.match(out, /custom thing\n- \[ \] Ring mormor nu\n\n## Done/);
});

test('completing and reopening moves the task', () => {
  const [a] = n.parseTasks(FILE);
  const done = n.setChecked(FILE, a.raw, true, '2027-01-02');
  assert.match(done, /## Done\n\n- \[x\] Alpha .*\| done: 2027-01-02\n$/);
  assert.equal(n.parseTasks(done).length, 2);
  const back = n.setChecked(done, n.parseTasks(done).at(-1).raw, false, '2027-01-03');
  assert.match(back, /custom thing\n- \[ \] Alpha \| due: 2027-01-05 \| area: AB \| for: Sam\n/);
});

test('works on empty and heading-less files', () => {
  assert.match(n.addTask('', { text: 'A' }), /## Open\n\n- \[ \] A\n/);
  assert.match(n.addTask('# T\n\n## Open\n\n## Done\n', { text: 'A' }), /## Open\n\n- \[ \] A\n\n## Done/);
});

test('refuses to change a task that is gone', () => {
  assert.throws(() => n.updateTask(FILE, '- [ ] Gone', { text: 'x' }), /changed somewhere else/);
  assert.throws(() => n.removeTask(FILE, '- [ ] Gone'), /changed somewhere else/);
});

test('plans the day, each open task once', () => {
  const t = (text, due = '', who = '') => ({ text, due, for: who, checked: false });
  const p = n.planDay([t('late', '2026-12-31', 'x'), t('now', '2027-01-01'), t('soon', '2027-01-08'),
    t('far', '2027-01-09'), t('owed', '', 'x'), t('bad', 'soonish')], '2027-01-01');
  assert.deepEqual(Object.values(p).map((l) => l.map((x) => x.text)),
    [['late'], ['now'], ['soon'], ['owed'], ['far'], ['bad']]);
});

test('checks dates', () => {
  assert.equal(n.isDate('2027-02-30'), false);
  assert.equal(n.addDays('2026-12-31', 1), '2027-01-01');
});

test('reads responsibilities, wrapped lines included, and skips the template', () => {
  const r = n.parseResponsibilities(`## Active

### AB

A note
over two lines.

- **What good looks like:** filed on time, with
  little effort.
- **Review:**

## Template

### Name of responsibility

- **Review:** weekly
`);
  assert.equal(r.length, 1);
  assert.equal(r[0].note, 'A note over two lines.');
  assert.deepEqual(r[0].fields, [{ name: 'What good looks like', value: 'filed on time, with little effort.' }, { name: 'Review', value: '' }]);
});
