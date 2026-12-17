import test from 'node:test'
import assert from 'node:assert/strict'
import { newTask, personal, validBoard, removeSamples } from '../src/model.ts'
import {
  day,
  weekHours,
  outline,
  validLinks,
  setDependency,
  planEdit,
  conflicts,
  blockers,
  moveDates,
} from '../src/schedule.ts'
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

test('finish targets allow equality and compare against the correct predecessor endpoint', () => {
  for (const type of ['FF', 'SF']) {
    const due = type === 'FF' ? first.due : first.start
    const linked = { ...next, start: '2026-03-01', due, links: [{ id: first.id, type }] }
    assert.ok(validLinks([first, linked]))
    assert.deepEqual(conflicts(linked, [first]), [])
    assert.deepEqual(conflicts(linked, [moveDates(first, 1)]), [moveDates(first, 1)])
    assert.equal(blockers(linked, [{ ...first, status: 'doing' }]).length, type === 'FF' ? 1 : 0)
    assert.deepEqual(blockers(linked, [{ ...first, status: 'done' }]), [])
  }
})
test('dragging updates a single predecessor and rejects repeated, circular or broken links', () => {
  const tasks = [first, next]
  const result = setDependency(tasks, next, { id: first.id, type: 'FF' })
  assert.deepEqual(result.task, { ...next, links: [{ id: first.id, type: 'FF' }] })
  assert.equal(next.links[0].type, 'FS')
  assert.ok(setDependency(tasks, next, next.links[0]).error)
  assert.ok(setDependency(tasks, next, { id: next.id, type: 'SS' }).error)
  assert.ok(setDependency(tasks, first, { id: next.id, type: 'SF' }).error)
  assert.equal(validLinks([first, { ...next, links: [{ id: first.id, type: 'bad' }] }]), false)
  const additional = { ...first, id: 'other' }
  const added = setDependency([...tasks, additional], next, { id: 'other', type: 'SF' })
  assert.deepEqual(added.task.links, [...next.links, { id: 'other', type: 'SF' }])
  assert.ok(validBoard({ ...exampleBoard(), tasks: [first, additional, added.task] }))
})

const auto = (id, type = 'FS') => ({ id, type, push: true })
test('automatic links consume slack and move a chain once, regardless of task order', () => {
  const a = { ...first, id: 'a' }
  const b = { ...next, id: 'b', links: [auto('a')] }
  const c = {
    ...next,
    id: 'c',
    links: [auto('b'), auto('a', 'SS')],
    start: '2026-03-11',
    due: '2026-03-15',
    baseline: ['2026-03-11', '2026-03-15'],
  }
  const other = { ...next, id: 'other', links: [{ id: 'a', type: 'SS' }] }
  const tasks = [c, b, other, a]
  assert.equal(planEdit(tasks, moveDates(a, 2)).shifted.length, 0)
  const plan = planEdit(tasks, moveDates(a, 5))
  assert.deepEqual(
    plan.shifted.map((t) => t.id),
    ['b', 'c'],
  )
  assert.deepEqual(
    plan.tasks.map((t) => t.start),
    ['2026-03-14', '2026-03-12', other.start, '2026-03-07'],
  )
  assert.equal(plan.tasks[0].due, '2026-03-18')
  assert.deepEqual(plan.tasks[0].baseline, c.baseline)
  assert.equal(planEdit(plan.tasks, a).shifted.length, 0)
  assert.equal(planEdit(plan.tasks, { ...plan.tasks[1], links: [] }).shifted.length, 0)
  assert.equal(b.start, next.start)
})
test('date locks, completed tasks and undated tasks stop automatic movement', () => {
  const b = { ...next, datesLocked: true, links: [auto(first.id)] }
  const c = { ...next, id: 'c', links: [auto(b.id)], start: '2026-03-11', due: '2026-03-11' }
  const moved = moveDates(first, 6)
  const plan = planEdit([first, b, c], moved)
  assert.deepEqual(plan.blocked, [b])
  assert.equal(plan.shifted.length, 0)
  const unlocked = planEdit(plan.tasks, { ...b, datesLocked: false })
  assert.equal(unlocked.shifted.length, 2)
  assert.equal(planEdit([first, { ...b, status: 'done', datesLocked: false }], moved).shifted.length, 0)
  assert.equal(
    planEdit([first, { ...b, start: '', due: '', datesLocked: false }], moved).shifted.length,
    0,
  )
})
test('enabling a push uses the correct endpoints, preserves link mode and does not touch unrelated dates', () => {
  for (const [type, start] of Object.entries({
    FS: '2026-03-07',
    SS: '2026-03-02',
    FF: '2026-03-05',
    SF: '2026-03-01',
  })) {
    const early = { ...next, start: '2026-02-21', due: '2026-02-22', links: [{ id: first.id, type }] }
    const updated = { ...early, links: [auto(first.id, type)] }
    const other = { ...updated, id: 'unrelated' }
    const plan = planEdit([first, early, other], updated)
    assert.equal(plan.tasks[1].start, start)
    assert.equal(plan.tasks[2], other)
    const relink = setDependency(plan.tasks, plan.tasks[1], {
      id: first.id,
      type: type === 'FS' ? 'SS' : 'FS',
    })
    assert.equal(relink.task.links[0].push, true)
  }
})
