import type { Task, Dependency, Project } from './model.ts'

export const day = (date: string) => Date.parse(date + 'T00:00:00Z') / 86400000
export const iso = (d: number) => new Date(d * 86400000).toISOString().slice(0, 10)
export const monday = (d: number) => d - ((d + 3) % 7)
export const label = (d: number, year = false) =>
  new Date(d * 86400000).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: year ? 'numeric' : undefined,
  })
export const startOf = (t: Task) => t.start || t.due
export const finishOf = (t: Task) => t.due || t.start || ''
export const phaseName = (t: Task) => [t.phase, t.title].filter(Boolean).join(' / ')

export function blockers(t: Task, tasks: Task[]) {
  if (t.status === 'done') return []
  return (t.links || []).flatMap((link) => {
    const pred = tasks.find((other) => other.id === link.id)
    return pred && pred.status !== 'done' && !(link.type[0] === 'S' && pred.status === 'doing')
      ? [pred]
      : []
  })
}
// Calendar days by which the receiving task would need to move, keeping its duration.
function delay(pred: Task, task: Task, link: Dependency) {
  if (!startOf(pred) || !startOf(task)) return 0
  const from = link.type[0] === 'S' ? startOf(pred) : finishOf(pred)
  const to = link.type[1] === 'S' ? startOf(task) : finishOf(task)
  return Math.max(0, day(from) - day(to) + (link.type === 'FS' ? 1 : 0))
}

export function conflicts(t: Task, tasks: Task[]) {
  return (t.links || []).flatMap((link) => {
    const pred = tasks.find((other) => other.id === link.id)
    return pred && delay(pred, t, link) ? [pred] : []
  })
}

// Run only for a user edit. Loads, imports and Undo restore the exact stored dates.
// Resolve parents first so even a diamond of links moves each task at most once.
export function planEdit(tasks: Task[], edit: Task) {
  const before = new Map(tasks.map((t) => [t.id, t]))
  const previous = before.get(edit.id)
  const all = previous ? tasks.map((t) => (t.id === edit.id ? edit : t)) : [edit, ...tasks]
  const lookup = new Map(all.map((t) => [t.id, t]))
  const changed = new Set<string>()
  const visited = new Set<string>()
  const shifted: Task[] = []
  const blocked: Task[] = []
  let error = ''
  function visit(task: Task) {
    if (visited.has(task.id)) return
    visited.add(task.id)
    const old = before.get(task.id)
    const links = task.links?.filter((l) => l.push) || []
    let affected =
      task === edit &&
      (old?.start !== task.start ||
        old?.due !== task.due ||
        (old?.datesLocked && !task.datesLocked) ||
        (old?.status === 'done' && task.status !== 'done') ||
        links.some((l) => !old?.links?.some((p) => p.id === l.id && p.type === l.type && p.push)))
    let days = 0
    for (const link of links) {
      const pred = lookup.get(link.id)
      if (!pred) continue
      visit(pred)
      if (changed.has(link.id)) affected = true
      days = Math.max(days, delay(lookup.get(link.id)!, task, link))
    }
    if (affected && days) {
      if (task.datesLocked || task.status === 'done') blocked.push(task)
      else if (day(finishOf(task)) + days > day('9999-12-31'))
        error = 'This change would move a task past year 9999.'
      else {
        task = moveDates(task, days)
        lookup.set(task.id, task)
        shifted.push(task)
      }
    }
    if (old?.start !== task.start || old?.due !== task.due) changed.add(task.id)
  }
  all.forEach(visit)
  return { tasks: all.map((t) => lookup.get(t.id)!), shifted, blocked, error }
}

export const dependencyNames = {
  FS: 'Finish → Start',
  SS: 'Start → Start',
  FF: 'Finish → Finish',
  SF: 'Start → Finish',
} satisfies Record<Dependency['type'], string>

export function setDependency(tasks: Task[], successor: Task, link: Dependency) {
  if (successor.id === link.id) return { error: 'Choose a different task' }
  const links = successor.links || []
  const previous = links.find((l) => l.id === link.id)
  if (previous?.type === link.type) return { error: 'These endpoints are already linked' }
  const task = {
    ...successor,
    links: previous ? links.map((l) => (l === previous ? { ...l, ...link } : l)) : [...links, link],
  }
  if (!validLinks(tasks.map((t) => (t.id === task.id ? task : t))))
    return { error: 'That link would create a dependency cycle' }
  return { task, message: previous ? 'Dependency updated' : 'Dependency added' }
}

export function validLinks(tasks: Task[]) {
  const lookup = new Map(tasks.map((t) => [t.id, t]))
  const nested = new Set<string>()
  const visiting = new Set<string>(),
    finished = new Set<string>()
  function visit(task: Task): boolean {
    if (finished.has(task.id)) return true
    if (visiting.has(task.id)) return false
    visiting.add(task.id)
    for (const link of task.links || []) {
      const pred = lookup.get(link?.id)
      if (link?.nesting !== undefined) {
        if ((link.nesting !== 'implied' && link.nesting !== 'existing') || nested.has(link.id))
          return false
        nested.add(link.id)
      }
      if (
        !pred ||
        (link.push !== undefined && typeof link.push !== 'boolean') ||
        typeof link.type !== 'string' ||
        !Object.hasOwn(dependencyNames, link.type) ||
        !visit(pred)
      )
        return false
    }
    visiting.delete(task.id)
    finished.add(task.id)
    return true
  }
  return tasks.every(visit)
}

export function moveDates(t: Task, delta: number): Task {
  if (!startOf(t)) return t
  return {
    ...t,
    start: t.start ? iso(day(t.start) + delta) : '',
    due: t.due ? iso(day(t.due) + delta) : '',
  }
}

// Effort is spread over weekdays. Entirely weekend jobs use the days scheduled.
function weekdays(a: number, b: number) {
  const count = Math.max(0, b - a + 1)
  let n = Math.floor(count / 7) * 5
  for (let i = 0; i < count % 7; i++) if ((a + i + 3) % 7 < 5) n++
  return n
}
export function weekHours(t: Task, week: number) {
  if (t.status === 'done' || !t.hours || !startOf(t)) return 0
  const a = day(startOf(t)),
    b = day(finishOf(t))
  const from = Math.max(week, a),
    to = Math.min(week + 6, b)
  if (to < from) return 0
  const days = weekdays(a, b)
  return t.hours * (days ? weekdays(from, to) / days : (to - from + 1) / (b - a + 1))
}

export type Row = {
  key: string
  parent: string
  name: string
  depth: number
  tasks: Task[]
  task?: Task
  projectHeader?: boolean
}

// Build the complete outline before applying visibility. A hidden first task
// still determines its phase's position and moves with the rest of the phase.
export function outline(tasks: Task[], collapsed: Set<string>, projects?: Project[]): Row[] {
  const children = new Map<string, Row[]>()
  const groups = new Map<string, Row>()
  function add(row: Row) {
    const siblings = children.get(row.parent) || []
    siblings.push(row)
    children.set(row.parent, siblings)
  }
  for (const task of [...tasks].sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity))) {
    let parent = ''
    let depth = 0
    function group(key: string, name: string, projectHeader = false) {
      let row = groups.get(key)
      if (!row) {
        row = { key, parent, name, depth, tasks: [], projectHeader }
        groups.set(key, row)
        add(row)
      }
      row.tasks.push(task)
      parent = key
      depth++
    }
    if (projects)
      group(
        'project:' + JSON.stringify(task.project),
        projects.find((p) => p.id === task.project)?.name || 'No project',
        true,
      )
    for (const part of (task.phase || '').split('/')) {
      const name = part.trim()
      if (name) group(parent + '/' + name, name)
    }
    add({ key: 'task:' + task.id, parent, name: task.title, depth, tasks: [task], task })
  }
  const rows: Row[] = []
  function visit(parent: string) {
    const siblings = children.get(parent) || []
    // Unranked phases precede unranked standalone tasks, as on older boards.
    if (projects && !parent) {
      const ids = projects.map((p) => p.id)
      ids.push('')
      siblings.sort((a, b) => ids.indexOf(a.tasks[0].project) - ids.indexOf(b.tasks[0].project))
    } else {
      siblings.sort(
        (a, b) =>
          (a.tasks[0].order ?? Infinity) - (b.tasks[0].order ?? Infinity) ||
          Number(!!a.task) - Number(!!b.task),
      )
    }
    for (const row of siblings) {
      rows.push(row)
      if (!row.task && !collapsed.has(row.key)) visit(row.key)
    }
  }
  visit('')
  return rows
}

export function visibleRows(full: Row[], visible: Task[], collapsed: Set<string>, project: boolean) {
  const ids = new Set(visible.map((t) => t.id))
  const result: Row[] = []
  let skipBelow = Infinity
  for (const row of full) {
    if (row.depth > skipBelow) continue
    skipBelow = Infinity
    if (project && row.projectHeader) continue
    const tasks = row.tasks.filter((t) => ids.has(t.id))
    if (!tasks.length) continue
    result.push({ ...row, tasks, depth: row.depth - (project ? 1 : 0) })
    if (collapsed.has(row.key)) skipBelow = row.depth
  }
  return result
}

export type TaskLink = { from: Task; to: Task; link: Dependency }
type VisibleDependency = {
  start: number
  end: number
  fromDay: number
  toDay: number
  type: Dependency['type']
  links: TaskLink[]
}

// A finish is the right edge of the task's inclusive last day.
const boundary = (task: Task, side: string) =>
  side === 'S' ? day(startOf(task)) : day(finishOf(task)) + 1

export function visibleDependencies(rows: Row[]) {
  // Rows are in outline order. Each child replaces its parent's entry, leaving
  // a collapsed summary as the nearest visible bar for its scheduled tasks.
  const bars = new Map<string, { task: Task; index: number }>()
  rows.forEach((row, index) => {
    for (const task of row.tasks) {
      if (startOf(task)) bars.set(task.id, { task, index })
    }
  })
  const wires = new Map<string, VisibleDependency>()
  for (const { task: to, index: end } of bars.values()) {
    for (const link of to.links || []) {
      const from = bars.get(link.id)
      if (!from || from.index === end) continue
      // Collapsing moves the endpoints vertically. Only bundle coincident dates.
      const fromDay = boundary(from.task, link.type[0])
      const toDay = boundary(to, link.type[1])
      const key = `${from.index}-${end}-${link.type}-${fromDay}-${toDay}`
      const pair = { from: from.task, to, link }
      const wire = wires.get(key)
      if (wire) wire.links.push(pair)
      else wires.set(key, { start: from.index, end, fromDay, toDay, type: link.type, links: [pair] })
    }
  }
  return [...wires.values()]
}

export type RowDrop = { source: string; target: string; after: boolean }

// Reorder only the project's Gantt ranks. Preserve the physical array order
// used by Kanban, along with all dates, phase paths and dependency IDs.
export function reorderRows(tasks: Task[], full: Row[], drop: RowDrop) {
  const source = full.find((r) => r.key === drop.source)
  const target = full.find((r) => r.key === drop.target)
  if (!source || !target || source === target || source.projectHeader || source.parent !== target.parent)
    return tasks
  const project = source.tasks[0].project
  const ordered = full.flatMap((r) => (r.task && r.task.project === project ? [r.task] : []))
  const moving = new Set(source.tasks)
  const anchor = new Set(target.tasks)
  const rest = ordered.filter((t) => !moving.has(t))
  const index = rest.findIndex((t) => anchor.has(t))
  if (index < 0) return tasks
  rest.splice(index + (drop.after ? anchor.size : 0), 0, ...ordered.filter((t) => moving.has(t)))
  if (rest.every((t, i) => t === ordered[i])) return tasks
  const ranks = new Map(rest.map((t, i) => [t.id, i + 1]))
  return tasks.map((t) => {
    const order = ranks.get(t.id)
    return order === undefined || order === t.order ? t : { ...t, order }
  })
}
