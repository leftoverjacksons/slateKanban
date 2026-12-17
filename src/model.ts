import { validLinks } from './schedule.ts'
export type Person = { id: string; name: string; color: number; capacity?: number }
export type Project = { id: string; name: string; color: number }
export type ChecklistItem = { text: string; done: boolean }
export type Endpoint = 'S' | 'F'
export type Dependency = {
  id: string
  type: `${Endpoint}${Endpoint}`
  push?: boolean
  nesting?: 'implied' | 'existing'
}
export type Task = {
  id: string
  title: string
  notes: string
  project: string
  owner: string
  status: string
  priority: 'High' | 'Medium' | 'Low' | ''
  due: string
  start?: string
  hours?: number
  phase?: string
  order?: number
  datesLocked?: boolean
  links?: Dependency[]
  baseline?: [string, string]
  suggestedStatus?: string
  sources?: string[]
  checklist: ChecklistItem[]
  cover: string
}
export type Board = {
  people: Person[]
  projects: Project[]
  tasks: Task[]
}
export type Scope = { type: 'person' | 'project' | 'all'; id: string }

export function inScope(task: Task, scope: Scope) {
  if (scope.type === 'person') return task.owner === scope.id
  if (scope.type === 'project') return task.project === scope.id
  return true
}

export function localDate(offset = 0) {
  const day = new Date()
  day.setDate(day.getDate() + offset)
  return [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, '0'),
    String(day.getDate()).padStart(2, '0'),
  ].join('-')
}

export function dateLabel(due: string) {
  if (!due) return ''
  if (due === localDate()) return 'Today'
  if (due === localDate(1)) return 'Tomorrow'
  return new Date(due + 'T12:00:00').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: due.slice(0, 4) === localDate().slice(0, 4) ? undefined : 'numeric',
  })
}

// Anchor to visible neighbours so a drop in a filtered view preserves hidden cards.
export function moveTask(tasks: Task[], id: string, status: string, visible: Task[], index: number) {
  const task = tasks.find((t) => t.id === id)
  if (!task) return tasks
  const others = tasks.filter((t) => t.id !== id)
  const lane = visible.filter((t) => t.id !== id && t.status === status)
  const next = lane[index]
  const previous = lane[index - 1]
  const at = next ? others.indexOf(next) : previous ? others.indexOf(previous) + 1 : 0
  others.splice(at, 0, {
    ...task,
    status,
    suggestedStatus: task.status === status ? task.suggestedStatus : undefined,
  })
  return others
}

export const lanes = [
  { id: 'inbox', title: 'Inbox' },
  { id: 'todo', title: 'To do' },
  { id: 'doing', title: 'In progress' },
  { id: 'done', title: 'Done' },
]
export const me = 'self'
export const personal: Scope = { type: 'person', id: me }
export const colors = ['violet', 'blue', 'orange', 'teal', 'pink', 'gray']
export const covers = ['hills', 'shapes', 'waves']
export const priorities = ['High', 'Medium', 'Low'] as const

export function newTask(scope: Scope, status = 'inbox'): Task {
  return {
    id: crypto.randomUUID(),
    title: '',
    notes: '',
    owner: scope.type === 'person' ? scope.id : me,
    project: scope.type === 'project' ? scope.id : '',
    status,
    due: '',
    priority: '',
    checklist: [],
    cover: '',
  }
}

export function splitTasks(text: string) {
  return text
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^(?:[-*•]|\d+[.)])\s+/, '')
        .replace(/^\[ \]\s*/, '')
        .trim(),
    )
    .filter(Boolean)
}

export function removeSamples(board: Board) {
  const tasks = board.tasks
    .filter((t) => !t.id.startsWith('example-'))
    .map((t) => (t.links ? { ...t, links: t.links.filter((l) => !l.id.startsWith('example-')) } : t))
  return {
    tasks,
    projects: board.projects.filter(
      (p) => !p.id.startsWith('example-') || tasks.some((t) => t.project === p.id),
    ),
    people: board.people
      .filter((p) => !p.id.startsWith('example-') || tasks.some((t) => t.owner === p.id))
      .map((p) => (p.id === me && p.name === 'Alex Morgan' ? { ...p, name: 'You' } : p)),
  }
}

export function safeSource(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith('https://')) return false
  try {
    const url = new URL(value)
    return !url.username && !url.password && url.protocol === 'https:'
  } catch {
    return false
  }
}

export function validBoard(value: unknown): value is Board {
  if (!value || typeof value !== 'object') return false
  const { tasks, projects, people } = value as Board
  if (
    ![tasks, projects, people].every(
      (arr) =>
        Array.isArray(arr) &&
        arr.every((t) => t && typeof t.id === 'string' && t.id) &&
        new Set(arr.map((t) => t.id)).size === arr.length,
    )
  )
    return false
  if (
    !people.some((p) => p.id === me) ||
    ![...people, ...projects].every(
      (p) => typeof p.name === 'string' && Number.isInteger(p.color) && colors[p.color],
    )
  )
    return false
  const dateOK = (s: unknown) =>
    typeof s === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s
  return (
    people.every((p) => p.capacity === undefined || (Number.isFinite(p.capacity) && p.capacity >= 0)) &&
    tasks.every(
      (t) =>
        [t.title, t.notes, t.due, t.project, t.owner].every((v) => typeof v === 'string') &&
        (t.project === '' || projects.some((p) => p.id === t.project)) &&
        (t.owner === '' || people.some((p) => p.id === t.owner)) &&
        lanes.some((l) => l.id === t.status) &&
        (!t.due || dateOK(t.due)) &&
        (t.start === undefined || t.start === '' || (dateOK(t.start) && (!t.due || t.start <= t.due))) &&
        (t.phase === undefined || typeof t.phase === 'string') &&
        (t.order === undefined || Number.isFinite(t.order)) &&
        (t.hours === undefined || (Number.isFinite(t.hours) && t.hours >= 0)) &&
        (t.baseline === undefined ||
          (Array.isArray(t.baseline) && t.baseline.length === 2 && t.baseline.every(dateOK))) &&
        (t.sources === undefined || (Array.isArray(t.sources) && t.sources.every(safeSource))) &&
        (t.suggestedStatus === undefined || lanes.some((l) => l.id === t.suggestedStatus)) &&
        (t.datesLocked === undefined || typeof t.datesLocked === 'boolean') &&
        (t.links === undefined || Array.isArray(t.links)) &&
        (t.priority === '' || priorities.includes(t.priority)) &&
        (t.cover === '' || covers.includes(t.cover)) &&
        Array.isArray(t.checklist) &&
        t.checklist.every(
          (item) => item && typeof item.text === 'string' && typeof item.done === 'boolean',
        ),
    ) &&
    validLinks(tasks)
  )
}

export function sameTask(a: Task, b: Task) {
  const sorted = (t: Task) =>
    JSON.stringify(t, (_, v) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
        : v,
    )
  return sorted(a) === sorted(b)
}
