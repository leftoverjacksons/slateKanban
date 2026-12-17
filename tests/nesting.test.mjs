import assert from 'node:assert/strict'
import test from 'node:test'
import { newTask, personal } from '../src/model.ts'
import {
  blockers,
  conflicts,
  outline,
  planEdit,
  validLinks,
  visibleDependencies,
} from '../src/schedule.ts'
import { cardRows, moveCard, parentIndex, setParent } from '../src/nesting.ts'

const task = (id, props = {}) => ({ ...newTask(personal, 'todo'), id, title: id, ...props })
const items = [task('child'), task('other'), task('parent'), task('leaf')]
const rows = (tasks) => cardRows(tasks, parentIndex(tasks))
const byId = (tasks, id) => tasks.find((t) => t.id === id)

test('undated child blocks the parent until done and a Gantt arrow appears when dates are added', () => {
  const original = structuredClone(items)
  const { tasks } = setParent(items, 'child', 'parent')
  const parent = byId(tasks, 'parent')
  assert.deepEqual(parent.links, [{ id: 'child', type: 'FF', nesting: 'implied' }])
  assert.deepEqual(blockers(parent, tasks), [items[0]])
  assert.deepEqual(visibleDependencies(outline(tasks, new Set())), [])
  const dated = planEdit(tasks, { ...parent, due: '2027-08-10' }).tasks
  const plan = planEdit(dated, { ...items[0], due: '2027-08-12' })
  assert.equal(visibleDependencies(outline(plan.tasks, new Set()))[0].type, 'FF')
  assert.equal(conflicts(byId(plan.tasks, 'parent'), plan.tasks).length, 1)
  assert.equal(plan.shifted.length, 0)
  const done = moveCard(tasks, tasks, 'child', 'done', 0)
  assert.equal(blockers(parent, done).length, 0)
  assert.equal(parentIndex(done).get('child'), parent)
  assert.deepEqual(items, original)
})

test('one parent per child, including nested groups, with cycle protection and atomic reparenting', () => {
  const first = setParent(items, 'child', 'parent').tasks
  const second = setParent(first, 'leaf', 'child').tasks
  assert.deepEqual(
    rows(second).map((r) => [r.task.id, r.depth]),
    [
      ['other', 0],
      ['parent', 0],
      ['child', 1],
      ['leaf', 2],
    ],
  )
  assert.match(setParent(second, 'parent', 'leaf').error, /cycle/)
  assert.match(setParent(second, 'other', 'other').error, /cycle/)
  assert.ok(setParent(second, 'leaf', 'missing').error)
  const moved = setParent(second, 'child', 'other').tasks
  assert.equal(byId(moved, 'parent').links.length, 0)
  assert.equal(parentIndex(moved).get('leaf').id, 'child')
  assert.equal(parentIndex(moved).get('child').id, 'other')
  const free = setParent(moved, 'child').tasks
  assert.equal(parentIndex(free).has('child'), false)
  assert.equal(byId(free, 'other').links.length, 0)
  assert.equal(
    validLinks([...second, task('bad', { links: [{ id: 'child', type: 'FF', nesting: 'implied' }] })]),
    false,
  )
  assert.equal(
    validLinks([...items, task('bad', { links: [{ id: 'child', type: 'FF', nesting: true }] })]),
    false,
  )
})

test('reuse an existing dependency and preserve it when unnested, including push and lock settings', () => {
  const link = { id: 'child', type: 'SS', push: true }
  const before = items.map((t) => (t.id === 'parent' ? { ...t, links: [link], datesLocked: true } : t))
  const { tasks } = setParent(before, 'child', 'parent')
  assert.deepEqual(byId(tasks, 'parent').links, [{ ...link, nesting: 'existing' }])
  assert.deepEqual(setParent(tasks, 'child').tasks, before)
  const reversed = items.map((t) =>
    t.id === 'child' ? { ...t, links: [{ id: 'parent', type: 'FS' }] } : t,
  )
  assert.match(setParent(reversed, 'child', 'parent').error, /cycle/)
})

test('a filtered or cross-column card stays visible and sibling order respects the displayed rows', () => {
  const first = setParent(items, 'child', 'parent').tasks
  const tasks = setParent(first, 'leaf', 'parent').tasks
  const child = byId(tasks, 'child')
  const filtered = cardRows([child], parentIndex(tasks))
  assert.equal(filtered[0].depth, 0)
  assert.equal(filtered[0].parent.id, 'parent')
  const sorted = moveCard(tasks, tasks, 'leaf', 'todo', 2)
  assert.deepEqual(
    rows(sorted).map((r) => r.task.id),
    ['other', 'parent', 'leaf', 'child'],
  )
  const moved = moveCard(sorted, sorted, 'leaf', 'doing', 0)
  assert.equal(rows(moved).find((r) => r.task.id === 'leaf').depth, 0)
  assert.equal(rows(moved).find((r) => r.task.id === 'parent').children.length, 2)
  assert.equal(rows(moved).length, 4)
})
