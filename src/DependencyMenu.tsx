import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, Link2Off, LockKeyhole, X } from 'lucide-react'
import type { Dependency, Task } from './model'
import { dependencyNames, planEdit, startOf, finishOf, type TaskLink } from './schedule'

export type Wire = {
  links: TaskLink[]
  x: number
  y: number
}

export function DependencyMenu({
  wire,
  tasks,
  save,
  close,
}: {
  wire: Wire
  tasks: Task[]
  save: (task: Task, message: string) => void
  close: () => void
}) {
  const { links, x, y } = wire
  const [index, select] = useState(0)
  const { from, to, link } = links[index]
  const [draft, change] = useState(link)
  const [locked, lock] = useState(!!to.datesLocked)
  const ref = useRef<HTMLDialogElement>(null)
  const edited = { ...to, datesLocked: locked, links: to.links?.map((l) => (l === link ? draft : l)) }
  const plan = planEdit(tasks, edited)
  const shifted = plan.shifted.find((t) => t.id === to.id)
  const stale = tasks.find((t) => t.id === to.id) !== to || tasks.find((t) => t.id === from.id) !== from
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    const position = () => {
      const left = x + 12 + dialog.offsetWidth < innerWidth ? x + 6 : x - dialog.offsetWidth - 6
      dialog.style.left = Math.max(8, Math.min(left, innerWidth - dialog.offsetWidth - 8)) + 'px'
      dialog.style.top = Math.max(8, Math.min(y - 20, innerHeight - dialog.offsetHeight - 8)) + 'px'
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(dialog)
    window.addEventListener('resize', position)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', position)
      dialog.close()
    }
  }, [x, y])
  function commit(task: Task, message: string) {
    close()
    save(task, message)
  }
  return createPortal(
    <dialog
      className="wire-menu"
      ref={ref}
      aria-label="Edit dependency"
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <section>
        <header>
          <strong>Dependency</strong>
          <button className="icon" aria-label="Close" onClick={close}>
            <X size={16} />
          </button>
        </header>
        {links.length > 1 && (
          <label>
            Linked tasks ({links.length})
            <select
              value={index}
              onChange={(e) => {
                const next = Number(e.target.value)
                select(next)
                change(links[next].link)
                lock(!!links[next].to.datesLocked)
              }}
            >
              {links.map((pair, i) => (
                <option key={i} value={i}>
                  {pair.from.title} → {pair.to.title}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="wire-tasks">
          <span title={from.title}>{from.title}</span>
          <ArrowRight size={14} />
          <span title={to.title}>{to.title}</span>
        </div>
        {link.nesting && <small>Disconnecting also unnests this subtask.</small>}
        <label>
          Dependency type
          <select
            value={draft.type}
            onChange={(e) => change({ ...draft, type: e.target.value as Dependency['type'] })}
          >
            {Object.entries(dependencyNames).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className="schedule-check">
          <input
            type="checkbox"
            checked={!!draft.push}
            onChange={(e) => change({ ...draft, push: e.target.checked })}
          />
          Push the next task later
        </label>
        <small>Keep the same duration. Delays can pass through other links with this setting.</small>
        <label className="schedule-check">
          <input type="checkbox" checked={locked} onChange={(e) => lock(e.target.checked)} />
          <LockKeyhole size={14} /> Lock receiving task dates
        </label>
        <small aria-live="polite">
          {stale
            ? 'Tasks changed. Reopen this link to review it.'
            : plan.error ||
              (locked
                ? 'Dates stay fixed for all links until unlocked.'
                : to.status === 'done'
                  ? 'Completed tasks stay in place.'
                  : shifted
                    ? 'New dates · ' +
                      startOf(shifted) +
                      ' – ' +
                      finishOf(shifted) +
                      (plan.shifted.length > 1 ? ' · ' + (plan.shifted.length - 1) + ' more moved' : '')
                    : draft.push
                      ? 'No dates need to move right now.'
                      : 'Show date conflicts without moving tasks.')}
        </small>
        <footer>
          <button
            className="danger"
            disabled={stale}
            onClick={() =>
              commit({ ...to, links: to.links?.filter((l) => l !== link) }, 'Dependency disconnected')
            }
          >
            <Link2Off size={15} />
            Disconnect
          </button>
          <button
            className="btn primary"
            disabled={stale || !!plan.error}
            onClick={() => commit(edited, 'Dependency updated')}
          >
            Save
          </button>
        </footer>
      </section>
    </dialog>,
    document.body,
  )
}
