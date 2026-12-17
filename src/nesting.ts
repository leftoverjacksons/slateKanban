import { moveTask, type Task, type Dependency } from './model.ts'
import { validLinks } from './schedule.ts'

// The parent owns the dependency. Removing it from Gantt or the editor also
// removes the nesting, so there is no second relationship to keep in sync.
export function parentIndex(tasks: Task[]) {
  const parents = new Map<string, Task>()
  for (const task of tasks) {
    for (const link of task.links || []) if (link.nesting) parents.set(link.id, task)
  }
  return parents
}

function detach(link: Dependency): Dependency[] {
  if (link.nesting === 'implied' && link.type === 'FF' && !link.push) return []
  const { nesting, ...dependency } = link
  return [dependency]
}

export function setParent(tasks: Task[], id: string, parentId?: string) {
  const previous = parentIndex(tasks).get(id)
  const parent = tasks.find((t) => t.id === parentId)
  if (!tasks.some((t) => t.id === id) || (parentId && !parent))
    return { error: 'Task no longer available' }
  if (previous === parent)
    return { error: parent ? 'Already nested under this task' : 'Already ungrouped' }
  const next = tasks.map((task) => {
    const links = task.links || []
    if (task === previous) {
      return { ...task, links: links.flatMap((l) => (l.id === id && l.nesting ? detach(l) : [l])) }
    }
    if (task !== parent) return task
    const existing = links.find((l) => l.id === id)
    const updated: Dependency[] = existing
      ? links.map((l) => (l === existing ? { ...l, nesting: 'existing' } : l))
      : [...links, { id, type: 'FF', nesting: 'implied' }]
    return { ...task, links: updated }
  })
  if (!validLinks(next)) return { error: 'Cannot nest here. This would create a dependency cycle.' }
  return { tasks: next, message: parent ? 'Nested under ' + parent.title : 'Subtask ungrouped' }
}

export type CardRow = { task: Task; depth: number; parent?: Task; children: Task[] }

// Render each card once, in its own status column. A filtered-out parent
// must never hide its children. Cross-column subtasks get a compact reference.
export function cardRows(visible: Task[], parents: Map<string, Task>) {
  const children = new Map<string, Task[]>()
  const shown = new Set(visible.map((t) => t.id))
  for (const task of visible) {
    const parent = parents.get(task.id)
    if (!parent) continue
    const group = children.get(parent.id) ?? []
    group.push(task)
    children.set(parent.id, group)
  }
  const rows: CardRow[] = []
  function visit(task: Task, depth: number) {
    const group = children.get(task.id) ?? []
    rows.push({ task, depth, parent: parents.get(task.id), children: group })
    for (const child of group) if (child.status === task.status) visit(child, depth + 1)
  }
  for (const task of visible) {
    const parent = parents.get(task.id)
    if (!parent || !shown.has(parent.id) || parent.status !== task.status) visit(task, 0)
  }
  return rows
}

// Translate the displayed drop slot into the order of siblings. Dragging
// across a column boundary changes status without breaking the relationship.
export function moveCard(tasks: Task[], visible: Task[], id: string, status: string, index: number) {
  const parents = parentIndex(tasks)
  const rows = cardRows(visible, parents).filter((row) => row.task.status === status)
  const lane = rows.filter((row) => row.task.id !== id)
  const parent = parents.get(id)
  const within = parent?.status === status && visible.includes(parent) ? parent : undefined
  const sibling = (row: CardRow) => (within ? row.parent === within : row.depth === 0)
  const siblings = lane.filter(sibling).map((row) => row.task)
  const slot = lane.slice(0, index).filter(sibling).length
  if (rows.filter(sibling).findIndex((row) => row.task.id === id) === slot) return tasks
  return moveTask(tasks, id, status, siblings, slot)
}
