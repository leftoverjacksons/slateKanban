import { useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { GripVertical } from 'lucide-react'
import { rowHeight } from './Dependencies'
import type { Board } from './model'
import type { Row, RowDrop } from './schedule'

type Position = { drop: RowDrop; line: number; label: string }
type Preview = { start: number; end: number; position?: Position }

function endOf(rows: Row[], i: number) {
  let end = i + 1
  while (end < rows.length && rows[end].depth > rows[i].depth) end++
  return end
}

// Rows inside a sibling phase are part of its drop area. Never split a phase or
// implicitly change a task's phase by dropping it between two of its children.
function position(rows: Row[], index: number, y: number): Position | undefined {
  const source = rows[index]
  const siblings = rows.flatMap((r, i) => (r.parent === source.parent ? [i] : []))
  const current = siblings.indexOf(index)
  let slot = 0
  while (slot < siblings.length) {
    const i = siblings[slot]
    if (y < i + 0.5 || (i < index && y === i + 0.5)) break
    slot++
  }
  if (slot === current || slot === current + 1) return
  const after = slot > current
  const targetIndex = siblings[after ? slot - 1 : slot]
  const target = rows[targetIndex]
  return {
    drop: { source: source.key, target: target.key, after },
    line: after ? endOf(rows, targetIndex) : targetIndex,
    label: source.name + (after ? ' after ' : ' before ') + target.name,
  }
}

export function useRowOrder(
  rows: Row[],
  chart: RefObject<HTMLDivElement | null>,
  board: Board,
  move: (drop: RowDrop) => void,
) {
  const [preview, show] = useState<Preview>()
  const cancel = useRef<() => void>(undefined)
  // A refresh, filter or collapse can change the meaning of a drop.
  const layout = JSON.stringify(rows.map((r) => r.key))
  useLayoutEffect(() => () => cancel.current?.(), [board, layout])
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.parent, (counts.get(row.parent) || 0) + 1)

  function start(e: PointerEvent<HTMLButtonElement>, index: number) {
    if (!chart.current || !e.isPrimary || e.button !== 0) return
    const pane = chart.current
    e.preventDefault()
    cancel.current?.()
    const grip = e.currentTarget
    const pointer = e.pointerId
    grip.setPointerCapture(pointer)
    const top = e.clientY
    let x = e.clientX,
      y = top,
      active = false,
      frame = 0
    const end = endOf(rows, index)
    function locate() {
      const box = pane.getBoundingClientRect()
      if (x < box.left || x > box.right || y < box.top - 24 || y > box.bottom + 24) return
      return position(
        rows,
        index,
        (y - box.top - pane.clientTop + pane.scrollTop - rowHeight) / rowHeight,
      )
    }
    function draw() {
      show({ start: index, end, position: locate() })
    }
    function pan() {
      frame = 0
      const box = pane.getBoundingClientRect()
      const dy = y < box.top + rowHeight + 25 ? -9 : y > box.bottom - 25 ? 9 : 0
      if (!dy || x < box.left || x > box.right) return
      const old = pane.scrollTop
      pane.scrollTop += dy
      if (old !== pane.scrollTop) {
        draw()
        frame = requestAnimationFrame(pan)
      }
    }
    function track(event: globalThis.PointerEvent) {
      if (event.pointerId !== pointer) return
      x = event.clientX
      y = event.clientY
      if (!active && Math.abs(y - top) < 4) return
      active = true
      draw()
      if (!frame) frame = requestAnimationFrame(pan)
    }
    function finish(event: globalThis.PointerEvent) {
      if (event.pointerId !== pointer) return
      x = event.clientX
      y = event.clientY
      const dest = active && locate()
      clear()
      if (dest) move(dest.drop)
    }
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') clear()
    }
    function clear() {
      cancelAnimationFrame(frame)
      grip.removeEventListener('pointermove', track)
      grip.removeEventListener('pointerup', finish)
      grip.removeEventListener('pointercancel', clear)
      grip.removeEventListener('lostpointercapture', clear)
      window.removeEventListener('blur', clear)
      window.removeEventListener('keydown', key)
      if (grip.hasPointerCapture(pointer)) grip.releasePointerCapture(pointer)
      cancel.current = undefined
      show(undefined)
    }
    cancel.current = clear
    grip.addEventListener('pointermove', track)
    grip.addEventListener('pointerup', finish)
    grip.addEventListener('pointercancel', clear)
    grip.addEventListener('lostpointercapture', clear)
    window.addEventListener('blur', clear)
    window.addEventListener('keydown', key)
  }

  function grip(index: number) {
    const row = rows[index]
    if (row.projectHeader || counts.get(row.parent) === 1) return <span className="grip-space" />
    return (
      <button
        type="button"
        className="row-grip"
        aria-label={'Reorder ' + row.name}
        title="Drag to reorder within this group. Use ↑, ↓, Home or End on the keyboard."
        onPointerDown={(e) => start(e, index)}
        onKeyDown={(e) => {
          if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
          e.preventDefault()
          const siblings = rows.filter((r) => r.parent === row.parent)
          const i = siblings.indexOf(row)
          const after = e.key === 'ArrowDown' || e.key === 'End'
          const target =
            e.key === 'Home'
              ? siblings[0]
              : e.key === 'End'
                ? siblings.at(-1)
                : siblings[i + (after ? 1 : -1)]
          if (!target || target === row) return
          const button = e.currentTarget
          move({ source: row.key, target: target.key, after })
          requestAnimationFrame(() => {
            const pane = chart.current
            if (!pane || !button.isConnected) return
            button.focus({ preventScroll: true })
            const box = pane.getBoundingClientRect(),
              handle = button.getBoundingClientRect()
            if (handle.top < box.top + rowHeight) pane.scrollTop += handle.top - box.top - rowHeight - 6
            if (handle.bottom > box.bottom) pane.scrollTop += handle.bottom - box.bottom + 6
          })
        }}
      >
        <GripVertical size={15} />
      </button>
    )
  }
  return { preview, grip }
}
