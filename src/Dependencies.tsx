import { Fragment, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import type { Endpoint, Task } from './model'
import { DependencyMenu, type Wire } from './DependencyMenu'
import { dependencyNames, setDependency } from './schedule'

type Anchor = { id: string; side: Endpoint }
type Point = { x: number; y: number }
type Drag = { source: Anchor; cursor?: Point; target?: Anchor; row?: string }
type Row = { task?: Task; a: number | null; b: number | null }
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

type Port = Point & { side: Endpoint }

// Use the gap between rows when the bar ends face away from each other.
function route(a: Port, b: Port) {
  const out = direction(a.side),
    into = direction(b.side)
  const start = `M${a.x} ${a.y}`
  if (out === into || (b.x - a.x) * out >= 28) {
    const bend =
      out !== into ? (a.x + b.x) / 2 : out < 0 ? Math.min(a.x, b.x) - 16 : Math.max(a.x, b.x) + 16
    return `${start} H${bend} V${b.y} H${b.x}`
  }
  const lane = a.y + (Math.sign(b.y - a.y) * rowHeight) / 2
  return `${start} h${out * 16} V${lane} H${b.x + into * 16} V${b.y} H${b.x}`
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
  entries: Row[]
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
  const ports = new Map<string, Record<Endpoint, Port>>()
  entries.forEach(({ task, a, b }, i) => {
    if (!task || a === null || b === null) return
    const y = (i + 0.5) * rowHeight
    const x = (left(a) * width) / 100
    ports.set(task.id, {
      S: { x, y, side: 'S' },
      F: { x: Math.max(x + 5, (left(b) * width) / 100), y, side: 'F' },
    })
  })
  const source = drag && ports.get(drag.source.id)?.[drag.source.side]
  const target =
    drag?.target && drag.target.id !== drag.source.id && ports.get(drag.target.id)?.[drag.target.side]
  let preview
  if (source && drag?.cursor && svg.current) {
    const rect = svg.current.getBoundingClientRect()
    const x = drag.cursor.x - rect.x,
      y = drag.cursor.y - rect.y
    preview = target
      ? route(source, target)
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
        {entries.map(({ task }) =>
          task?.links?.map((link) => {
            const from = ports.get(link.id)?.[link.type[0] as Endpoint]
            const to = ports.get(task.id)?.[link.type[1] as Endpoint]
            if (!from || !to) return null
            const pred = tasks.find((t) => t.id === link.id)!
            const d = route(from, to)
            const show = (x: number, y: number) => open({ x, y, from: pred, to: task, link })
            const active = wire?.link === link
            return (
              <Fragment key={link.id}>
                <g>
                  <path
                    className="wire-hit"
                    d={d}
                    stroke="transparent"
                    strokeWidth="14"
                    role="button"
                    tabIndex={0}
                    aria-label={'Edit dependency from ' + pred.title + ' to ' + task.title}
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
                  />
                </g>
                <path
                  className={'wire' + (active ? ' selected' : '')}
                  data-type={link.type}
                  d={d}
                  stroke={link.push ? '#8574cc' : '#9396b0'}
                  strokeWidth={link.push ? 1.8 : 1.4}
                  markerEnd={link.push ? 'url(#preview-tip)' : 'url(#tip)'}
                />
              </Fragment>
            )
          }),
        )}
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
