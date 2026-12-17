import { Fragment, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { Endpoint, Task } from './model'
import { DependencyMenu, type Wire } from './DependencyMenu'
import {
  dependencyNames,
  label as dateLabel,
  setDependency,
  visibleDependencies,
  type Row,
} from './schedule'

type Anchor = { id: string; side: Endpoint }
type Point = { x: number; y: number }
type Drag = { source: Anchor; cursor?: Point; target?: Anchor; row?: string }
type Entry = Row & { a: number | null; b: number | null }
export const rowHeight = 40
const sides = ['S', 'F'] as const
const direction = (side: Endpoint) => (side === 'S' ? -1 : 1)
const sideName = (side: Endpoint) => (side === 'S' ? 'start' : 'finish')

// Snap to either the visible dot or the corresponding edge of the actual bar.
function hit(chart: HTMLElement, cursor: Point) {
  const { x, y } = cursor
  const track = document.elementFromPoint(x, y)?.closest<HTMLElement>('.track')
  const id = track?.dataset.task
  const bar = track?.querySelector('.bar')?.getBoundingClientRect()
  if (!track || !id || !bar || !chart.contains(track)) return { cursor }
  const start = Math.abs(x - bar.left),
    finish = Math.abs(x - bar.right)
  const target: Anchor | undefined =
    Math.min(start, finish) <= 19 ? { id, side: start < finish ? 'S' : 'F' } : undefined
  return { cursor, row: id, target }
}

export function useDependencies(
  tasks: Task[],
  save: (task: Task, message: string) => void,
  report: (message: string) => void,
) {
  const chart = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag>()
  const [pointer, setPointer] = useState<number>()
  const source = drag?.source
  const stop = () => {
    setPointer(undefined)
    setDrag(undefined)
  }
  function connect(from: Anchor, to: Anchor) {
    stop()
    const successor = tasks.find((t) => t.id === to.id)
    if (!successor) return
    const result = setDependency(tasks, successor, { id: from.id, type: `${from.side}${to.side}` })
    if (result.task) save(result.task, result.message)
    else report(result.error)
  }
  useEffect(() => {
    if (!source) return
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') stop()
    }
    function outside(e: globalThis.PointerEvent) {
      if (!(e.target as Element).closest('.link-dot')) stop()
    }
    window.addEventListener('keydown', escape)
    window.addEventListener('blur', stop)
    window.addEventListener('pointerdown', outside)
    return () => {
      window.removeEventListener('keydown', escape)
      window.removeEventListener('blur', stop)
      window.removeEventListener('pointerdown', outside)
    }
  }, [source])
  // Pan when dragging near an edge, keeping the snap target under the stationary pointer.
  const cursor = drag?.cursor
  const edgeZone = drag?.target ? 10 : 24
  useEffect(() => {
    const pane = chart.current
    if (!pane || pointer === undefined || !cursor || !source) return
    const box = pane.getBoundingClientRect()
    const names = pane.querySelector('.time-head strong')!.getBoundingClientRect()
    const speed = (n: number, min: number, max: number) =>
      n < min + edgeZone ? -8 : n > max - edgeZone ? 8 : 0
    const dx = speed(cursor.x, names.right, box.right)
    const dy = speed(cursor.y, names.bottom, box.bottom)
    if (!dx && !dy) return
    const timer = setInterval(() => {
      const x = pane.scrollLeft,
        y = pane.scrollTop
      pane.scrollBy(dx, dy)
      if (x !== pane.scrollLeft || y !== pane.scrollTop) setDrag({ source, ...hit(pane, cursor) })
    }, 16)
    return () => clearInterval(timer)
  }, [cursor, pointer, source, edgeZone])

  function dots(task: Task, start: number, finish: number) {
    return sides.map((side) => {
      const anchor = { id: task.id, side }
      const selected = source?.id === task.id && source.side === side
      const hovered = drag?.target?.id === task.id && drag.target.side === side && source?.id !== task.id
      const edge = side === 'S' ? start + '%' : `max(${finish}%, calc(${start}% + 5px))`
      const name = sideName(side) + ' of ' + task.title
      return (
        <button
          type="button"
          key={side}
          className={
            'link-dot' + (selected || hovered ? ' snapped' : drag?.row === task.id ? ' aiming' : '')
          }
          style={{ left: `calc(${edge} + ${direction(side) * 8}px)` }}
          aria-label={'Link ' + name}
          title={'Drag from ' + name + ' to another task'}
          onPointerDown={(e: PointerEvent<HTMLButtonElement>) => {
            if (e.button !== 0 || !e.isPrimary) return
            e.preventDefault()
            if (source && pointer === undefined) return connect(source, anchor)
            e.currentTarget.setPointerCapture(e.pointerId)
            setPointer(e.pointerId)
            setDrag({ source: anchor })
          }}
          onPointerMove={(e) => {
            if (!source || pointer !== e.pointerId) return
            const cursor = { x: e.clientX, y: e.clientY }
            setDrag({ source, ...hit(chart.current!, cursor) })
          }}
          onPointerUp={(e) => {
            if (!source || pointer !== e.pointerId) return
            const { target } = hit(chart.current!, { x: e.clientX, y: e.clientY })
            if (target) connect(source, target)
            else stop()
          }}
          onLostPointerCapture={(e) => {
            if (pointer === e.pointerId) stop()
          }}
          onPointerCancel={stop}
          onClick={(e) => {
            if (e.detail !== 0) return
            if (source) connect(source, anchor)
            else setDrag({ source: anchor })
          }}
        />
      )
    })
  }
  return { chart, drag, dots }
}

type Port = Point & { side: Endpoint; summary?: boolean }
export const summaryHeight = 10

// Spread summary wires across the gap below the upper row. A short bend
// closer to the top leaves room for a longer parallel path underneath.
function summaryOffsets(entries: Entry[], wires: ReturnType<typeof visibleDependencies>) {
  const gaps = new Map<number, { index: number; delta: number }[]>()
  wires.forEach(({ start, end, fromDay, toDay }, index) => {
    if (entries[start].task && entries[end].task) return
    const upper = Math.min(start, end)
    const paths = gaps.get(upper) ?? []
    paths.push({ index, delta: start === upper ? toDay - fromDay : fromDay - toDay })
    gaps.set(upper, paths)
  })
  const offsets = new Map<number, number>()
  for (const paths of gaps.values()) {
    if (paths.length < 2) continue
    paths.sort((a, b) => a.delta - b.delta)
    paths.forEach(({ index }, i) => offsets.set(index, (10 * i) / (paths.length - 1) - 5))
  }
  return offsets
}

function route(a: Port, b: Port, offset = 0) {
  const out = direction(a.side),
    into = direction(b.side)
  const start = `M${a.x} ${a.y}`
  // A summary connects vertically at the hidden task's date. A visible task
  // still connects horizontally at its start or finish.
  if (a.summary || b.summary) {
    const lane = (Math.floor(Math.min(a.y, b.y) / rowHeight) + 1) * rowHeight + offset
    const x1 = a.summary ? a.x : a.x + out * 16
    const x2 = b.summary ? b.x : b.x + into * 16
    const depart = a.summary ? start : `${start} H${x1}`
    const arrive = b.summary ? `V${b.y}` : `V${b.y} H${b.x}`
    return { d: `${depart} V${lane} H${x2} ${arrive}`, badge: { x: (x1 + x2) / 2, y: lane } }
  }
  if (out === into || (b.x - a.x) * out >= 28) {
    const bend =
      out !== into ? (a.x + b.x) / 2 : out < 0 ? Math.min(a.x, b.x) - 16 : Math.max(a.x, b.x) + 16
    return { d: `${start} H${bend} V${b.y} H${b.x}` }
  }
  const lane = a.y + (Math.sign(b.y - a.y) * rowHeight) / 2
  const bend = b.x + into * 16
  return { d: `${start} h${out * 16} V${lane} H${bend} V${b.y} H${b.x}` }
}

export function DependencyArrows({
  tasks,
  save,
  entries,
  left,
  drag,
}: {
  tasks: Task[]
  save: (task: Task, message: string) => void
  entries: Entry[]
  left: (date: number) => number
  drag?: Drag
}) {
  const [wire, open] = useState<Wire>()
  const svg = useRef<SVGSVGElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const measure = () => setWidth(svg.current!.getBoundingClientRect().width)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(svg.current!)
    return () => observer.disconnect()
  }, [])
  const wires = visibleDependencies(entries)
  const offsets = summaryOffsets(entries, wires)
  const xAt = (date: number) => (left(date) * width) / 100
  function port(i: number, side: Endpoint, date?: number, other?: number): Port | undefined {
    const { a, b, task } = entries[i] || {}
    if (a == null || b == null) return
    const y = (i + 0.5) * rowHeight
    if (!task && date !== undefined && other !== undefined) {
      return { x: xAt(date), y: y + (Math.sign(other - i) * summaryHeight) / 2, side, summary: true }
    }
    return { x: side === 'S' ? xAt(a) : Math.max(xAt(a) + 5, xAt(b)), y, side }
  }
  const taskPort = ({ id, side }: Anchor) =>
    port(
      entries.findIndex((row) => row.task?.id === id),
      side,
    )
  const source = drag && taskPort(drag.source)
  const target = drag?.target && drag.target.id !== drag.source.id && taskPort(drag.target)
  let preview
  if (source && drag?.cursor && svg.current) {
    const rect = svg.current.getBoundingClientRect()
    const x = drag.cursor.x - rect.x,
      y = drag.cursor.y - rect.y
    preview = target
      ? route(source, target).d
      : `M${source.x} ${source.y} C${source.x + direction(source.side) * 45} ${source.y} ${x} ${y} ${x} ${y}`
  }
  return (
    <>
      <svg ref={svg} width="100%" height="100%" fill="none" strokeLinejoin="round">
        <defs>
          {['tip', 'preview-tip'].map((id) => (
            <marker
              key={id}
              id={id}
              markerWidth="7"
              markerHeight="8"
              refX="7"
              refY="4"
              orient="auto"
              markerUnits="userSpaceOnUse"
            >
              <path d="M0 0L7 4L0 8Z" fill={id === 'tip' ? '#80849e' : '#6651dc'} />
            </marker>
          ))}
        </defs>
        {wires.map(({ start, end, fromDay, toDay, type, links }, index) => {
          const from = port(start, type[0] as Endpoint, fromDay, end)
          const to = port(end, type[1] as Endpoint, toDay, start)
          if (!from || !to) return null
          const { d, badge } = route(from, to, offsets.get(index))
          const show = (x: number, y: number) => open({ x, y, links })
          const active = wire?.links[0].link === links[0].link
          const push = links.some(({ link }) => link.push)
          const label =
            links.length === 1
              ? 'Edit dependency from ' + links[0].from.title + ' to ' + links[0].to.title
              : `Edit ${links.length} dependencies from ${entries[start].name} to ${entries[end].name}`
          return (
            <Fragment key={`${start}-${end}-${type}-${fromDay}-${toDay}`}>
              <g>
                <path
                  className="wire-hit"
                  d={d}
                  stroke="transparent"
                  strokeWidth={offsets.has(index) ? 9 : 14}
                  role="button"
                  tabIndex={0}
                  aria-label={label}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    show(e.clientX, e.clientY)
                  }}
                  onClick={(e) => show(e.clientX, e.clientY)}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter' ||
                      e.key === ' ' ||
                      e.key === 'ContextMenu' ||
                      (e.shiftKey && e.key === 'F10')
                    ) {
                      e.preventDefault()
                      const b = e.currentTarget.getBoundingClientRect()
                      show(b.left + b.width / 2, b.top + b.height / 2)
                    }
                  }}
                >
                  <title>
                    {links.map(({ from, to }) => from.title + ' → ' + to.title).join('\n') +
                      '\n' +
                      dependencyNames[type] +
                      ' · ' +
                      dateLabel(fromDay - Number(type[0] === 'F'), true) +
                      ' → ' +
                      dateLabel(toDay - Number(type[1] === 'F'), true)}
                  </title>
                </path>
              </g>
              <path
                className={'wire' + (active ? ' selected' : '')}
                data-type={type}
                d={d}
                stroke={push ? '#8574cc' : '#9396b0'}
                strokeWidth={push ? 1.8 : 1.4}
                markerEnd={push ? 'url(#preview-tip)' : 'url(#tip)'}
              />
              {from.summary && (
                <circle
                  cx={from.x}
                  cy={from.y}
                  r="3.5"
                  fill={push ? '#6651dc' : '#80849e'}
                  stroke="white"
                  strokeWidth="1"
                />
              )}
              {badge && links.length > 1 && (
                <g transform={`translate(${badge.x} ${badge.y})`}>
                  <circle r="8" fill={push ? '#6551b9' : '#686c88'} stroke="white" />
                  <text textAnchor="middle" y="3.5" fill="white" fontSize="10" fontWeight="600">
                    {links.length}
                  </text>
                </g>
              )}
            </Fragment>
          )
        })}
        {preview && (
          <path
            className="link-preview"
            d={preview}
            stroke="#6651dc"
            strokeWidth="2"
            strokeDasharray={target ? undefined : '5 3'}
            markerEnd="url(#preview-tip)"
          />
        )}
      </svg>
      {wire && <DependencyMenu wire={wire} tasks={tasks} save={save} close={() => open(undefined)} />}
    </>
  )
}

export function dragHint({ source, target }: Drag) {
  if (!target || source.id === target.id) return 'Drop on another task’s start or finish · Esc to cancel'
  return dependencyNames[`${source.side}${target.side}`] + ' · Release to link'
}
