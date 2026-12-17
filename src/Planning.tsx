import { useMemo, useState, type PointerEvent } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronRight as Closed,
  CircleCheck,
  TriangleAlert,
  Minus,
  Plus,
  CalendarDays,
  LockKeyhole,
} from 'lucide-react'
import { colors, localDate, type Board, type Task } from './model'
import {
  blockers,
  conflicts,
  day,
  finishOf,
  iso,
  label,
  monday,
  moveDates,
  outline,
  visibleRows,
  reorderRows,
  startOf,
  weekHours,
} from './schedule'
import { Avatar } from './BoardView'
import { DependencyArrows, dragHint, rowHeight, summaryHeight, useDependencies } from './Dependencies'
import { useRowOrder } from './RowOrder'
import './planning.css'

type Props = { board: Board; tasks: Task[]; edit: (task: Task) => void }
const formatHours = (hours: number) => Number(hours.toFixed(1)) + 'h'

const barStates = [
  ['finished', 'Done'],
  ['active-bar', 'In progress'],
  ['waiting', 'Waiting'],
  ['conflicting', 'Date conflict'],
  ['pending', 'To do'],
] as const

// Use the same display precedence on task bars and their phase summaries.
function taskAppearance(task: Task, all: Task[]) {
  const waiting = blockers(task, all).length > 0
  const state = conflicts(task, all).length
    ? 'conflicting'
    : task.status === 'done'
      ? 'finished'
      : task.status === 'doing'
        ? 'active-bar'
        : waiting
          ? 'waiting'
          : 'pending'
  return { state, waiting }
}

export function Gantt({
  board,
  tasks,
  edit,
  saveTask,
  saveOrder,
  report,
  project,
}: {
  saveTask: (t: Task, message: string) => void
  saveOrder: (tasks: Task[], message: string) => void
  report: (message: string) => void
  project: boolean
} & Props) {
  const links = useDependencies(board.tasks, saveTask, report)
  const [hidden, collapse] = useState(new Set<string>())
  const [zoom, scale] = useState(0)
  const [baseline, compare] = useState(true)
  const today = day(localDate())
  const planned = tasks.filter((t) => startOf(t))
  const dates = planned
    .flatMap((t) => [startOf(t), finishOf(t), ...(baseline ? t.baseline || [] : [])])
    .map(day)
  const start = dates.length ? Math.min(...dates) : today
  const finish = dates.length ? Math.max(...dates) : today + 30
  const first = iso(start).slice(0, 7) + '-01'
  const begin = day(first)
  const months: { start: number; name: string }[] = []
  let end = begin
  while (end <= finish) {
    const d = new Date(end * 86400000)
    months.push({
      start: end,
      name: d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
    })
    d.setUTCMonth(d.getUTCMonth() + 1)
    end = d.valueOf() / 86400000
  }
  const span = end - begin
  const left = (date: number) => ((date - begin) / span) * 100
  const full = useMemo(() => outline(board.tasks, new Set(), board.projects), [board])
  const rows = useMemo(() => visibleRows(full, tasks, hidden, project), [full, tasks, hidden, project])
  const { grip, preview } = useRowOrder(rows, links.chart, board, (drop) => {
    const next = reorderRows(board.tasks, full, drop)
    if (next !== board.tasks)
      saveOrder(next, rows.find((r) => r.key === drop.source)?.task ? 'Task moved' : 'Phase moved')
  })
  const entries = rows.map((row) => {
    const dated = row.tasks.filter((t) => startOf(t))
    const a = dated.length ? Math.min(...dated.map((t) => day(startOf(t)))) : null
    const b = dated.length ? Math.max(...dated.map((t) => day(finishOf(t)))) + 1 : null
    return { ...row, a, b }
  })
  const appearance = useMemo(
    () => new Map(tasks.map((task) => [task.id, taskAppearance(task, board.tasks)])),
    [tasks, board.tasks],
  )
  const conflictCount = tasks.filter((t) => appearance.get(t.id)?.state === 'conflicting').length
  function toggle(key: string) {
    const next = new Set(hidden)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    collapse(next)
  }
  function drag(e: PointerEvent<HTMLButtonElement>, t: Task) {
    if (e.button !== 0 || e.pointerType === 'touch' || t.datesLocked) return
    const bar = e.currentTarget
    const x = e.clientX,
      width = bar.parentElement!.clientWidth
    bar.setPointerCapture(e.pointerId)
    let delta = 0
    bar.onpointermove = (event) => {
      const dx = event.clientX - x
      delta = Math.abs(dx) < 4 ? 0 : Math.round((dx / width) * span)
      bar.style.transform = 'translateX(' + (delta * width) / span + 'px)'
      if (delta)
        bar.title = label(day(startOf(t)) + delta, true) + ' – ' + label(day(finishOf(t)) + delta, true)
    }
    bar.onpointercancel = bar.onpointerup = (event) => {
      bar.onpointermove = bar.onpointerup = bar.onpointercancel = null
      bar.style.transform = ''
      if (delta && event.type === 'pointerup') {
        bar.addEventListener('click', (ev) => ev.stopPropagation(), { once: true })
        saveTask(moveDates(t, delta), 'Dates shifted')
      }
    }
  }
  return (
    <section className="planning">
      <div className="plan-head">
        <div>
          <strong>{planned.length} scheduled</strong> · {tasks.length - planned.length} undated{' '}
          {conflictCount > 0 && (
            <span className="risk">
              {' '}
              · {conflictCount} date conflict{conflictCount === 1 ? '' : 's'}
            </span>
          )}
        </div>
        <div className="row">
          {tasks.some((t) => t.baseline) && (
            <label>
              <input type="checkbox" checked={baseline} onChange={() => compare(!baseline)} />
              Original dates
            </label>
          )}
          <button
            className="icon"
            disabled={!zoom}
            aria-label="Zoom out"
            onClick={() => scale(zoom - 1)}
          >
            <Minus size={16} />
          </button>
          <button
            className="icon"
            disabled={zoom === 4}
            aria-label="Zoom in"
            onClick={() => scale(zoom + 1)}
          >
            <Plus size={16} />
          </button>
        </div>
      </div>
      <div
        className={'chart' + (links.drag ? ' linking' : preview ? ' reordering' : '')}
        ref={links.chart}
      >
        {preview && (
          <div className="drag-hint" role="status">
            <span className="truncate">
              {preview.position?.label || 'Move within this group · Esc to cancel'}
            </span>
          </div>
        )}
        {links.drag && (
          <div role="status" className="drag-hint">
            {dragHint(links.drag)}
          </div>
        )}
        <div
          className="timeline"
          style={{
            minWidth:
              'calc(var(--names) + ' + Math.max(480, months.length * 58) * Math.pow(1.65, zoom) + 'px)',
          }}
        >
          <div className="time-head">
            <strong>Phase / Task</strong>
            <div>
              {months.map((m) => (
                <span key={m.start} style={{ left: left(m.start) + '%' }}>
                  {m.name}
                </span>
              ))}
            </div>
          </div>
          <div className="lines">
            {months.map((m) => (
              <i key={m.start} style={{ left: left(m.start) + '%' }} />
            ))}
            {today >= begin && today < end && (
              <i className="today" style={{ left: left(today) + '%' }} />
            )}
            <DependencyArrows
              tasks={board.tasks}
              save={saveTask}
              entries={entries}
              left={left}
              drag={links.drag}
            />
          </div>
          {preview?.position && (
            <div className="drop-line" style={{ top: (preview.position.line + 1) * rowHeight }} />
          )}
          {entries.map(({ task: t, key, a, b, name, depth, tasks: group }, index) => {
            const action = () => (t ? edit(t) : toggle(key))
            const look = t && appearance.get(t.id)
            const segments = t
              ? []
              : barStates
                  .map(([state, title]) => ({
                    state,
                    title,
                    count: group.filter((task) => appearance.get(task.id)?.state === state).length,
                  }))
                  .filter((segment) => segment.count)
            const counts = segments
              .map(
                ({ title, count }) =>
                  count +
                  ' ' +
                  title.toLowerCase() +
                  (title === 'Date conflict' && count > 1 ? 's' : ''),
              )
              .join(' · ')
            const description =
              name +
              ' · ' +
              (a === null || b === null ? 'Unscheduled' : label(a, true) + ' – ' + label(b - 1, true)) +
              (counts ? ' · ' + counts : '')
            const person = t ? board.people.find((p) => p.id === t.owner) : null
            return (
              <div
                key={key}
                className={
                  'gantt-row ' +
                  (t ? '' : 'summary') +
                  (preview && index >= preview.start && index < preview.end ? ' moving' : '')
                }
                style={{ height: rowHeight }}
              >
                <div className="row-label">
                  {grip(index)}
                  <button
                    className="row-name"
                    onClick={action}
                    title={description}
                    style={{ paddingLeft: depth * 14 }}
                  >
                    {!t ? (
                      hidden.has(key) ? (
                        <Closed size={15} />
                      ) : (
                        <ChevronDown size={15} />
                      )
                    ) : t.status === 'done' ? (
                      <CircleCheck size={14} color="#179979" />
                    ) : look?.state === 'conflicting' ? (
                      <TriangleAlert size={14} color="#c75023" />
                    ) : (
                      <i className={look?.waiting ? 'wait' : ''} />
                    )}
                    <span className="truncate">{name}</span>
                    {t?.datesLocked && <LockKeyhole size={13} aria-label="Dates locked" />}
                    {person ? (
                      <Avatar person={person} />
                    ) : !t ? (
                      <small>
                        {group.filter((k) => k.status === 'done').length}/{group.length}
                      </small>
                    ) : null}
                  </button>
                </div>
                <div className="track" data-task={t?.id}>
                  {a !== null && b !== null ? (
                    <button
                      className={
                        'bar ' + (t?.datesLocked ? 'locked-bar ' : '') + (look?.state ?? 'group-bar')
                      }
                      style={{
                        left: left(a) + '%',
                        width: (100 * (b - a)) / span + '%',
                        height: t ? undefined : summaryHeight,
                      }}
                      onPointerDown={t ? (e) => drag(e, t) : undefined}
                      onClick={action}
                      aria-label={description}
                      title={t?.datesLocked ? description + ' · Dates locked' : description}
                    >
                      {segments.map(({ state, count }) => (
                        <span key={state} className={state} style={{ flex: count }} aria-hidden="true" />
                      ))}
                    </button>
                  ) : (
                    <button className="link undated" onClick={action}>
                      <CalendarDays size={13} />
                      Set dates
                    </button>
                  )}
                  {t && a !== null && b !== null && links.dots(t, left(a), left(b))}
                  {baseline && t?.baseline && (
                    <span
                      className="baseline"
                      title={t.baseline.join(' – ')}
                      style={{
                        left: left(day(t.baseline[0])) + '%',
                        width: ((day(t.baseline[1]) - day(t.baseline[0]) + 1) * 100) / span + '%',
                      }}
                    />
                  )}
                </div>
              </div>
            )
          })}
          {!entries.length && <p className="plan-empty">Add a task to start a schedule.</p>}
        </div>
      </div>
      <div className="legend">
        {barStates.map(([state, title]) => (
          <span key={state}>
            <i className={state} />
            {title}
          </span>
        ))}
      </div>
      <p>
        Drag a row handle to reorder tasks and phases. Drag a bar to shift dates or a dot to link tasks.
        Right-click or tap an arrow to edit it.
      </p>
    </section>
  )
}

export function Workload({ board, tasks, edit }: Props) {
  const [week, setWeek] = useState(monday(day(localDate())))
  const weeks = Array.from({ length: 6 }, (_, i) => week + 7 * i)
  const open = tasks.filter((t) => t.status !== 'done')
  const missing = open.filter((t) => !t.owner || !startOf(t) || t.hours == null)
  const [cell, pick] = useState<{ id: string; w: number }>()
  const selected = cell && weeks.includes(cell.w) ? cell : undefined
  const detail = selected
    ? open.filter((t) => t.owner === selected.id && weekHours(t, selected.w) > 0)
    : missing
  return (
    <section className="planning">
      <div className="plan-head">
        <div>
          <strong>
            {label(week, true)} – {label(week + 41, true)}
          </strong>
        </div>
        <div className="row">
          <button className="link" onClick={() => setWeek(monday(day(localDate())))}>
            Today
          </button>
          <button className="icon" aria-label="Previous six weeks" onClick={() => setWeek(week - 42)}>
            <ChevronLeft size={17} />
          </button>
          <button className="icon" aria-label="Next six weeks" onClick={() => setWeek(week + 42)}>
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <div className="load-wrap">
        <div className="load">
          <strong>Team capacity</strong>
          {weeks.map((w) => (
            <strong key={w}>{label(w)}</strong>
          ))}
          {board.people.map((p) => (
            <div key={p.id} className="load-row">
              <div>
                <Avatar person={p} />
                <span className="truncate">
                  {p.name}
                  <small>{p.capacity ?? 40}h / week</small>
                </span>
              </div>
              {weeks.map((w) => {
                const n = open
                  .filter((t) => t.owner === p.id)
                  .reduce((sum, t) => sum + weekHours(t, w), 0)
                const cap = p.capacity ?? 40
                return (
                  <button
                    key={w}
                    className={
                      (n > cap ? 'over' : n ? 'some' : '') +
                      (selected?.id === p.id && selected.w === w ? ' cell-selected' : '')
                    }
                    onClick={() => pick({ id: p.id, w })}
                  >
                    {formatHours(n)}
                    <span>
                      <i style={{ width: (n ? Math.min(100, (100 * n) / cap) : 0) + '%' }} />
                    </span>
                    {n > cap && <small>{formatHours(n - cap)} over</small>}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
      <p>
        Open tasks across all projects. Estimated hours spread evenly across scheduled weekdays. Set
        weekly capacity in each profile. Use zero hours for supplier waits.
      </p>
      <div className="plan-head">
        <h3>
          {selected
            ? board.people.find((p) => p.id === selected.id)?.name + ' · ' + label(selected.w)
            : 'Needs planning'}{' '}
          ({detail.length})
        </h3>
        {selected && (
          <button className="link" onClick={() => pick(undefined)}>
            Needs planning ({missing.length})
          </button>
        )}
      </div>
      {detail.map((t) => (
        <button className="load-task" key={t.id} onClick={() => edit(t)}>
          <span className={'tag ' + colors[board.projects.find((p) => p.id === t.project)?.color ?? 5]}>
            {board.projects.find((p) => p.id === t.project)?.name || 'No project'}
          </span>
          <span>{t.title}</span>
          <small>
            {selected
              ? formatHours(weekHours(t, selected.w))
              : [!t.owner && 'Unassigned', !startOf(t) && 'No dates', t.hours == null && 'No estimate']
                  .filter(Boolean)
                  .join(' · ')}
          </small>
        </button>
      ))}
      {!detail.length && (
        <p>{selected ? 'No hours scheduled.' : 'All open tasks have an owner, date and estimate.'}</p>
      )}
    </section>
  )
}
