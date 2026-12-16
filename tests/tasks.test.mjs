import test from 'node:test'
import assert from 'node:assert/strict'
import {
  inScope,
  moveTask,
  newTask,
  personal,
  removeSamples,
  splitTasks,
  validBoard,
} from '../src/model.ts'
import { exampleBoard } from '../src/sample.ts'

test('each view selects the same record and includes work spanning projects and people', () => {
  const { tasks } = exampleBoard()
  const project = { type: 'project', id: tasks[0].project }
  const mine = tasks.filter((t) => inScope(t, personal))
  const ours = tasks.filter((t) => inScope(t, project))
  assert.equal(mine[0], ours[0])
  assert.ok(new Set(mine.map((t) => t.project)).size > 1)
  assert.ok(new Set(ours.map((t) => t.owner)).size > 1)
  const reassigned = { ...tasks[0], owner: ours.at(-1).owner }
  assert.ok(!inScope(reassigned, personal))
  assert.ok(inScope(reassigned, project))
  assert.ok(inScope(reassigned, { type: 'person', id: reassigned.owner }))
})

test('new tasks inherit context without requiring a project', () => {
  assert.equal(newTask(personal).project, '')
  assert.equal(newTask({ type: 'project', id: 'x' }).project, 'x')
  assert.equal(newTask({ type: 'person', id: 'p' }).owner, 'p')
})

test('filtered drops preserve hidden tasks and move a card just once', () => {
  const tasks = ['A', 'B', 'C', 'D', 'E'].map((id, i) => ({
    ...newTask(personal),
    id,
    status: i ? 'todo' : 'inbox',
    owner: i % 2 ? 'hidden' : 'self',
  }))
  const visible = tasks.filter((t) => inScope(t, personal))
  const next = moveTask(tasks, 'A', 'todo', visible, 1)
  assert.deepEqual(
    next.map((t) => t.id),
    ['B', 'C', 'D', 'A', 'E'],
  )
  assert.equal(next[3].status, 'todo')
  assert.equal(tasks[0].status, 'inbox')
  const sorted = moveTask(
    next,
    'C',
    'todo',
    next.filter((t) => inScope(t, personal)),
    2,
  )
  assert.deepEqual(
    sorted.map((t) => t.id),
    ['B', 'D', 'A', 'E', 'C'],
  )
})

test('list paste keeps dates and punctuation, skipping empty lines and stripping bullets', () => {
  assert.deepEqual(splitTasks(' - [ ] Call Sam\r\n\n• Plan\n1. Create board\n2026-06-05 follow-up'), [
    'Call Sam',
    'Plan',
    'Create board',
    '2026-06-05 follow-up',
  ])
})

test('sample removal keeps new tasks and the profiles and projects they reference', () => {
  const board = exampleBoard()
  const custom = {
    ...newTask(personal),
    title: 'My own task',
    project: board.projects[0].id,
    owner: board.people[1].id,
  }
  board.tasks.push(custom)
  const clean = removeSamples(board)
  assert.deepEqual(clean.tasks, [custom])
  assert.equal(clean.people.length, 2)
  assert.equal(clean.projects.length, 1)
  assert.ok(validBoard(clean))
})

test('backup validation rejects duplicate identifiers, missing owners and malformed task fields', () => {
  const board = exampleBoard()
  assert.ok(validBoard(JSON.parse(JSON.stringify(board))))
  assert.ok(!validBoard({ ...board, tasks: [...board.tasks, board.tasks[0]] }))
  for (const invalid of [
    { owner: 'missing' },
    { checklist: [null] },
    { status: 'other' },
    { project: 'missing' },
    { title: 42 },
  ]) {
    assert.ok(!validBoard({ ...board, tasks: [{ ...board.tasks[0], ...invalid }] }))
  }
})
