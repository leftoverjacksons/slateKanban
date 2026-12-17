import assert from 'node:assert/strict'
import test from 'node:test'
import { newTask, personal } from '../src/model.ts'
import { outline, visibleRows, reorderRows } from '../src/schedule.ts'

const projects = [
  { id: 'p', name: 'Prototype / Rev 1' },
  { id: 'q', name: 'Prototype / Rev 1' },
]
const task = (id, phase = '', project = 'p') => ({ ...newTask(personal), title: id, id, phase, project })
const tasks = [
  task('a', 'Build'),
  task('b', 'Build / Pilot'),
  task('c', 'Build / Pilot'),
  task('d', 'Testing'),
  task('e', 'Testing'),
  task('Approval'),
  task('Sign-off'),
  task('other', 'Build', 'q'),
]
const full = (items) => outline(items, new Set(), projects)
const view = (items, filtered = items, collapsed = new Set()) =>
  visibleRows(
    full(items),
    filtered.filter((t) => t.project === 'p'),
    collapsed,
    true,
  )
const names = (items) => view(items).map((r) => r.name)
function move(items, source, target, after = false) {
  const key = (name) => view(items).find((r) => r.name === name).key
  return reorderRows(items, full(items), { source: key(source), target: key(target), after })
}
test('mix standalone tasks with phases and persist the visual order independently of Kanban', () => {
  const original = tasks.map((t) => ({
    ...t,
    start: '2027-04-04',
    due: '2027-04-14',
    datesLocked: true,
    links: t.id === 'Approval' ? [{ id: 'a', type: 'SS', push: true }] : [],
  }))
  const promoted = move(original, 'Approval', 'Build')
  const between = move(promoted, 'Sign-off', 'Testing')
  assert.deepEqual(names(JSON.parse(JSON.stringify(between))), [
    'Approval',
    'Build',
    'Pilot',
    'b',
    'c',
    'a',
    'Sign-off',
    'Testing',
    'd',
    'e',
  ])
  assert.deepEqual(
    between.map(({ order, ...t }) => t),
    original,
  )
  assert.equal(between.at(-1), original.at(-1))
  assert.equal(names(original).at(-1), 'Sign-off')
})
test('a collapsed and filtered phase moves as a block, including nested and hidden children', () => {
  const key = view(tasks)[0].key
  const filtered = tasks.filter((t) => ['c', 'e', 'Sign-off'].includes(t.id))
  const rows = view(tasks, filtered, new Set([key]))
  assert.deepEqual(
    rows.map((r) => r.name),
    ['Build', 'Testing', 'e', 'Sign-off'],
  )
  const next = reorderRows(tasks, full(tasks), { source: key, target: rows[1].key, after: true })
  assert.deepEqual(names(next), [
    'Testing',
    'd',
    'e',
    'Build',
    'Pilot',
    'b',
    'c',
    'a',
    'Approval',
    'Sign-off',
  ])
  assert.deepEqual(
    view(next, filtered).map((r) => r.name),
    ['Testing', 'e', 'Build', 'Pilot', 'c', 'Sign-off'],
  )
})
test('reorder inside a phase and retain its position when moving the parent', () => {
  const sub = move(move(tasks, 'a', 'Pilot'), 'c', 'b')
  assert.deepEqual(names(move(sub, 'Build', 'Testing', true)).slice(0, 8), [
    'Testing',
    'd',
    'e',
    'Build',
    'a',
    'Pilot',
    'c',
    'b',
  ])
  assert.equal(move(tasks, 'a', 'Testing'), tasks)
  assert.equal(move(tasks, 'Testing', 'Build', true), tasks)
})
test('combined views distinguish projects by ID even for identical names with slashes', () => {
  const rows = full(tasks)
  const builds = rows.filter((r) => r.name === 'Build')
  assert.equal(builds.length, 2)
  assert.notEqual(builds[0].key, builds[1].key)
  assert.equal(
    reorderRows(tasks, rows, { source: builds[0].key, target: builds[1].key, after: true }),
    tasks,
  )
  const mine = visibleRows(
    rows,
    tasks.filter((t) => ['Approval', 'other'].includes(t.id)),
    new Set(),
    false,
  )
  assert.deepEqual(
    mine.map((r) => r.depth),
    [0, 1, 0, 1, 2],
  )
})
