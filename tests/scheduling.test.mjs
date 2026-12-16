import test from 'node:test'
import assert from 'node:assert/strict'
import { newTask, personal, validBoard, removeSamples } from '../src/model.ts'
import { day, weekHours, outline, validLinks, conflicts, blockers, moveDates } from '../src/schedule.ts'
import { exampleBoard } from '../src/sample.ts'
const first = {
  ...newTask(personal),
  title: 'Prototype',
  start: '2026-03-02',
  due: '2026-03-06',
  hours: 6,
  phase: 'Design / Rev 1',
  baseline: ['2026-03-02', '2026-03-06'],
}
const next = {
  ...newTask(personal),
  title: 'Check',
  start: '2026-03-09',
  due: '2026-03-10',
  phase: 'Design',
  links: [{ id: first.id, type: 'FS' }],
}
test('finishing releases a dependency without changing the schedule', () => {
  assert.equal(blockers(next, [first]).length, 1)
  assert.equal(blockers(next, [{ ...first, status: 'done' }]).length, 0)
  assert.equal(conflicts(next, [first]).length, 0)
  const moved = moveDates(first, 3)
  assert.equal(conflicts(next, [moved]).length, 1)
  assert.deepEqual(moved.baseline, first.baseline)
  assert.equal(next.start, '2026-03-09')
})
test('start-to-start accepts simultaneous dates and releases at start', () => {
  const same = { ...next, start: first.start, links: [{ id: first.id, type: 'SS' }] }
  assert.equal(conflicts(same, [first]).length, 0)
  assert.equal(blockers(same, [{ ...first, status: 'doing' }]).length, 0)
})
test('cycles and dangling references cannot be restored', () => {
  assert.equal(validLinks([next]), false)
  assert.equal(validLinks([{ ...first, links: [{ id: next.id, type: 'FS' }] }, next]), false)
  const b = exampleBoard()
  b.tasks.push({ ...first, links: [{ id: b.tasks[0].id, type: 'FS' }] })
  assert.ok(validBoard(removeSamples(b)))
})
test('summaries roll up tasks just once and collapse cleanly', () => {
  assert.equal(outline([first, next], new Set()).length, 4)
  const rows = outline([first, next], new Set(['/Design']))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].tasks.length, 2)
})
test('hours exclude completed tasks, split across weeks, and distinguish wait time', () => {
  const monday = day(first.start)
  const split = { ...first, due: '2026-03-13' }
  assert.equal(weekHours(split, monday), 3)
  assert.equal(weekHours(split, monday + 7), 3)
  assert.equal(weekHours({ ...split, hours: 0 }, monday), 0)
  assert.equal(weekHours({ ...split, status: 'done' }, monday), 0)
  assert.equal(weekHours({ ...first, start: '2026-03-07', due: '2026-03-08' }, monday), 6)
})
