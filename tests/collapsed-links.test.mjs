import assert from 'node:assert/strict'
import test from 'node:test'
import { newTask, personal } from '../src/model.ts'
import { day, outline, visibleRows, visibleDependencies } from '../src/schedule.ts'

const task = (id, phase, links = []) => ({
  ...newTask(personal),
  id,
  title: id,
  project: 'p',
  phase,
  due: '2027-05-04',
  links,
})
const tasks = [
  task('design', 'Build'),
  task('print', 'Build / Pilot', [{ id: 'design', type: 'SS' }]),
  task('fit', 'Test', [{ id: 'print', type: 'FS', push: true }]),
  task('review', 'Test', [
    { id: 'design', type: 'FS' },
    { id: 'print', type: 'FF' },
  ]),
  task('release', '', [{ id: 'review', type: 'SF' }]),
]
const full = outline(tasks, new Set(), [{ id: 'p', name: 'Project' }])
function view(names, filtered = tasks) {
  const hidden = new Set(full.filter((r) => names.includes(r.name)).map((r) => r.key))
  const rows = visibleRows(full, filtered, hidden, true)
  return visibleDependencies(rows).map(({ start, end, type, links }) => ({
    path: [rows[start].name, type, rows[end].name].join(' '),
    links,
  }))
}
const paths = (...names) =>
  view(names)
    .map((w) => w.path)
    .sort()

test('links follow the nearest collapsed phase on either end and return when expanded', () => {
  const original = structuredClone(tasks)
  const expanded = paths()
  assert.deepEqual(expanded, [
    'design FS review',
    'design SS print',
    'print FF review',
    'print FS fit',
    'review SF release',
  ])
  assert.ok(paths('Pilot').includes('design SS Pilot'))
  assert.ok(paths('Pilot').includes('Pilot FS fit'))
  assert.ok(paths('Build', 'Pilot').includes('Build FS fit'))
  assert.ok(paths('Test').includes('print FF Test'))
  assert.deepEqual(paths('Build', 'Test'), ['Build FF Test', 'Build FS Test', 'Test SF release'])
  assert.deepEqual(paths(), expanded)
  assert.deepEqual(tasks, original)
})

test('matching arrow endpoints share one path but preserve every real task and link for editing', () => {
  const { links } = view(['Build', 'Test']).find((w) => w.path === 'Build FS Test')
  assert.equal(links.length, 2)
  for (const pair of links) {
    assert.equal(
      pair.from,
      tasks.find((t) => t.id === pair.link.id),
    )
    assert.equal(
      pair.to,
      tasks.find((t) => t.id === pair.to.id),
    )
    assert.ok(pair.to.links.includes(pair.link))
  }
  assert.equal(links.filter((p) => p.link.push).length, 1)
})

test('filtering and undated tasks do not create phantom links on scheduled summaries', () => {
  const filtered = tasks.filter((t) => t.id !== 'print' && t.id !== 'review')
  assert.deepEqual(view(['Build', 'Test'], filtered), [])
  const undated = tasks.map((t) =>
    ['print', 'review'].includes(t.id) ? { ...t, due: '', start: '' } : t,
  )
  assert.deepEqual(visibleDependencies(outline(undated, new Set(['/Build', '/Test']))), [])
})

test('a collapsed project hides internal lines but keeps incoming cross-project links', () => {
  const other = { ...task('ship', 'Test', [{ id: 'release', type: 'FS' }]), project: 'q' }
  const projects = [
    { id: 'p', name: 'Prototype' },
    { id: 'q', name: 'Production' },
  ]
  const all = outline([...tasks, other], new Set(), projects)
  const rows = outline(
    [...tasks, other],
    new Set(all.filter((r) => r.projectHeader).map((r) => r.key)),
    projects,
  )
  assert.deepEqual(visibleDependencies(rows), [
    {
      start: 0,
      end: 1,
      fromDay: day('2027-05-05'),
      toDay: day('2027-05-04'),
      type: 'FS',
      links: [{ from: tasks[4], to: other, link: other.links[0] }],
    },
  ])
})

test('both anchors preserve the hidden task dates for all four dependency types', () => {
  const source = { ...task('source', 'Design / Parts'), start: '2027-05-08', due: '2027-05-11' }
  const target = { ...task('target', 'Verify'), start: '2027-05-15', due: '2027-05-18' }
  const items = [
    task('early', 'Design'),
    source,
    target,
    { ...task('late', 'Verify'), due: '2027-05-30' },
  ]
  for (const type of ['SS', 'SF', 'FS', 'FF']) {
    target.links = [{ id: 'source', type }]
    for (const hidden of [[], ['/Design/Parts'], ['/Design'], ['/Verify'], ['/Design', '/Verify']]) {
      const rows = outline(items, new Set(hidden))
      const [wire] = visibleDependencies(rows)
      assert.equal(wire.fromDay, day(type[0] === 'S' ? '2027-05-08' : '2027-05-12'))
      assert.equal(wire.toDay, day(type[1] === 'S' ? '2027-05-15' : '2027-05-19'))
    }
  }
})

test('different source or target days separate wires even between the same two collapsed phases', () => {
  const items = [
    task('a', 'Build'),
    { ...task('b', 'Build'), due: '2027-05-06' },
    task('c', 'Test', [
      { id: 'a', type: 'SS' },
      { id: 'b', type: 'SS' },
    ]),
    { ...task('d', 'Test', [{ id: 'a', type: 'SS' }]), due: '2027-05-09' },
    task('e', 'Test', [{ id: 'b', type: 'SS' }]),
  ]
  const wires = visibleDependencies(outline(items, new Set(['/Build', '/Test'])))
  assert.deepEqual(
    wires.map((w) => w.links.length),
    [1, 2, 1],
  )
})
