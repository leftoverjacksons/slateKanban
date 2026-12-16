import { useState, type PointerEvent } from 'react'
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
  startOf,
  weekHours,
} from './schedule'
import { Avatar } from './BoardView'
import './planning.css'

type Props = { board: Board; tasks: Task[]; edit: (task: Task) => void }
const rowHeight = 40
const formatHours = (hours: number) => Number(hours.toFixed(1)) + 'h'

export function Gantt({
  board,
  tasks,
  edit,
  reschedule,
  project,
}: { reschedule: (t: Task) => void; project: boolean } & Props) {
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
  const rows = outline(
    tasks.map((t) =>
      project
        ? t
        : {
            ...t,
            phase: [board.projects.find((p) => p.id === t.project)?.name || 'No project', t.phase]
              .filter(Boolean)
              .join(' / '),
          },
    ),
    hidden,
  )
  const entries = rows.map((row) => {
    const dated = row.tasks.filter((t) => startOf(t))
    const a = dated.length ? Math.min(...dated.map((t) => day(startOf(t)))) : null
    const b = dated.length ? Math.max(...dated.map((t) => day(finishOf(t)))) + 1 : null
    const task = row.task && board.tasks.find((t) => t.id === row.task!.id)
    return { ...row, task, a, b }
  })
  const conflictCount = tasks.filter((t) => conflicts(t, board.tasks).length).length
  function toggle(key: string) {
    const next = new Set(hidden)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    collapse(next)
  }
  function drag(e: PointerEvent<HTMLButtonElement>, t: Task) {
    if (e.button !== 0 || e.pointerType === 'touch') return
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
        reschedule(moveDates(t, delta))
      }
    }
  }
  return (
    <section className="planning">
      <div className="plan-head">
        <div>
          <strong>{planned.length} scheduled</strong> · {tasks.length - planned.length} undated{' '}
          {conflictCount > 0 && <span className="risk"> · {conflictCount} date conflicts</span>}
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
      <div className="chart">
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
            <svg
              width="100%"
              height="100%"
              viewBox={'0 0 1000 ' + Math.max(1, entries.length * rowHeight)}
              preserveAspectRatio="none"
            >
              <defs>
                <marker
                  id="tip"
                  markerWidth="6"
                  markerHeight="6"
                  refX="5"
                  refY="3"
                  orient="auto"
                  markerUnits="userSpaceOnUse"
                >
                  <path d="M0 0L6 3L0 6Z" fill="#858aa4" />
                </marker>
              </defs>
              {entries.map(
                ({ task, a }, i) =>
                  task &&
                  a != null &&
                  task.links?.map((link) => {
                    const j = entries.findIndex((r) => r.task?.id === link.id)
                    if (j < 0) return null
                    const origin = link.type === 'SS' ? entries[j].a : entries[j].b
                    if (origin == null) return null
                    const x = left(origin) * 10,
                      x2 = left(a) * 10,
                      y = (j + 0.5) * rowHeight,
                      y2 = (i + 0.5) * rowHeight,
                      mid = y + Math.sign(y2 - y) * 20
                    return (
                      <path
                        key={link.id}
                        d={
                          'M' +
                          x +
                          ' ' +
                          y +
                          ' h' +
                          (link.type === 'SS' ? -8 : 8) +
                          ' V' +
                          mid +
                          ' H' +
                          (x2 - 8) +
                          ' V' +
                          y2 +
                          ' H' +
                          x2
                        }
                        fill="none"
                        stroke="#9498ae"
                        strokeWidth="1.2"
                        vectorEffect="non-scaling-stroke"
                        markerEnd="url(#tip)"
                      />
                    )
                  }),
              )}
            </svg>
          </div>
          {entries.map(({ task: t, key, a, b, name, depth, tasks: group }) => {
            const action = () => (t ? edit(t) : toggle(key))
            const risk = t && conflicts(t, board.tasks).length > 0
            const wait = t && blockers(t, board.tasks).length > 0
            const description =
              name +
              ' · ' +
              (a === null || b === null ? 'Unscheduled' : label(a, true) + ' – ' + label(b - 1, true))
            const person = t ? board.people.find((p) => p.id === t.owner) : null
            return (
              <div
                key={key}
                className={'gantt-row ' + (t ? '' : 'summary')}
                style={{ height: rowHeight }}
              >
                <button
                  className="row-name"
                  onClick={action}
                  title={description}
                  style={{ paddingLeft: 12 + depth * 15 }}
                >
                  {!t ? (
                    hidden.has(key) ? (
                      <Closed size={15} />
                    ) : (
                      <ChevronDown size={15} />
                    )
                  ) : t.status === 'done' ? (
                    <CircleCheck size={14} color="#179979" />
                  ) : risk ? (
                    <TriangleAlert size={14} color="#c75023" />
                  ) : (
                    <i className={wait ? 'wait' : ''} />
                  )}
                  <span className="truncate">{name}</span>
                  {person ? (
                    <Avatar person={person} />
                  ) : !t ? (
                    <small>
                      {group.filter((k) => k.status === 'done').length}/{group.length}
                    </small>
                  ) : null}
                </button>
                <div className="track">
                  {a !== null && b !== null ? (
                    <button
                      className={
                        'bar ' +
                        (t
                          ? risk
                            ? 'conflicting'
                            : t.status === 'done'
                              ? 'finished'
                              : t.status === 'doing'
                                ? 'active-bar'
                                : wait
                                  ? 'waiting'
                                  : ''
                          : 'group-bar')
                      }
                      style={{ left: left(a) + '%', width: (100 * (b - a)) / span + '%' }}
                      onPointerDown={t ? (e) => drag(e, t) : undefined}
                      onClick={action}
                      aria-label={description}
                      title={description}
                    />
                  ) : (
                    <button className="link undated" onClick={action}>
                      <CalendarDays size={13} />
                      Set dates
                    </button>
                  )}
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
        <span>To do</span>
        <span>In progress</span>
        <span>Waiting</span>
        <span>Done</span>
        <span>Date conflict</span>
      </div>
      <p>
        Open a task to edit dates and dependencies. Drag a bar to shift its dates. Other tasks stay in
        place.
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
