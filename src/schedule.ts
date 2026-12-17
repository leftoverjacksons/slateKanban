import type { Task, Dependency } from './model.ts'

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
  const visiting = new Set<string>(),
    finished = new Set<string>()
  function visit(task: Task): boolean {
    if (finished.has(task.id)) return true
    if (visiting.has(task.id)) return false
    visiting.add(task.id)
    for (const link of task.links || []) {
      const pred = lookup.get(link?.id)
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

export type Row = { key: string; name: string; depth: number; tasks: Task[]; task?: Task }
export function outline(tasks: Task[], collapsed: Set<string>): Row[] {
  const rows: Row[] = []
  const tree = new Map<string, Row>()
  for (const t of [...tasks].sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity))) {
    const parts = (t.phase || '')
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean)
    let key = ''
    parts.forEach((name, depth) => {
      key += '/' + name
      if (!tree.has(key)) tree.set(key, { key, name, depth, tasks: [] })
      tree.get(key)!.tasks.push(t)
    })
    const path = key
    if (!tree.has(path + '//'))
      tree.set(path + '//', { key: path + '//', name: '', depth: 0, tasks: [] })
    tree.get(path + '//')!.tasks.push(t)
  }
  function add(parent: string) {
    for (const row of tree.values()) {
      if (row.key.endsWith('//') || row.key.slice(0, row.key.lastIndexOf('/')) !== parent) continue
      rows.push(row)
      if (!collapsed.has(row.key)) add(row.key)
    }
    for (const task of tree.get(parent + '//')?.tasks || []) {
      rows.push({
        key: task.id,
        name: task.title,
        depth: parent.split('/').length - 1,
        tasks: [task],
        task,
      })
    }
  }
  add('')
  return rows
}
