import { conflicts, phaseName, validLinks, dependencyNames, planEdit } from './schedule'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  ChevronDown,
  ClipboardList,
  Plus,
  Trash2,
  X,
  Download,
  Upload,
  ImageOff,
} from 'lucide-react'
import {
  colors,
  covers,
  lanes,
  priorities,
  splitTasks,
  safeSource,
  sameTask,
  validBoard,
  type Board,
  type Person,
  type Task,
} from './model'

export function Dialog({
  title,
  close,
  children,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLElement>('form input,form textarea')?.focus()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <section>
        <header>
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </section>
    </dialog>
  )
}

export function Select({
  value,
  change,
  children,
  label,
}: {
  value: string
  change: (v: string) => void
  children: ReactNode
  label: string
}) {
  return (
    <label>
      {label}
      <span className="select">
        <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
          {children}
        </select>
        <ChevronDown size={15} />
      </span>
    </label>
  )
}

export function TaskForm({
  viewer: me,
  initial,
  bulk,
  board,
  close,
  save,
  remove,
}: {
  viewer: string
  initial: Task
  bulk: boolean
  board: Board
  close: () => void
  save: (t: Task[]) => void
  remove: () => void
}) {
  const [task, set] = useState(initial)
  const [many, multiple] = useState(bulk)
  const [item, setItem] = useState('')
  const latest = board.tasks.find((t) => t.id === initial.id)
  const [isEdit] = useState(!!latest)
  const stale = isEdit && (!latest || !sameTask(latest, initial))
  const missing =
    (task.owner && !board.people.some((p) => p.id === task.owner)) ||
    (task.project && !board.projects.some((p) => p.id === task.project))
  const update = (patch: Partial<Task>) => set({ ...task, ...patch })
  const valid = validLinks([...board.tasks.filter((t) => t.id !== task.id), task])
  const plan = valid && !many ? planEdit(board.tasks, task) : undefined
  const clashes = conflicts(plan?.tasks.find((t) => t.id === task.id) || task, board.tasks)
  const titles = many ? splitTasks(task.title) : [task.title.trim()].filter(Boolean)
  const checklist = () =>
    item.trim() ? [...task.checklist, { text: item.trim(), done: false }] : task.checklist
  const addItem = () => {
    update({ checklist: checklist() })
    setItem('')
  }
  return (
    <Dialog title={isEdit ? 'Edit task' : many ? 'Paste tasks' : 'New task'} close={close} wide>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (stale || missing || !titles.length || !valid || plan?.error) return
          save(
            titles.map((title, i) => ({
              ...task,
              title,
              id: i ? crypto.randomUUID() : task.id,
              checklist: checklist(),
            })),
          )
        }}
      >
        {many ? (
          <label>
            Task titles · one per line
            <textarea
              autoFocus
              required
              rows={6}
              value={task.title}
              placeholder={'Follow up with the team\nBook meeting room\nSend agenda'}
              onChange={(e) => update({ title: e.target.value })}
            />
          </label>
        ) : (
          <input
            autoFocus
            required
            className="title-input"
            aria-label="Task title"
            value={task.title}
            placeholder="What needs doing?"
            onChange={(e) => update({ title: e.target.value })}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text')
              if (!isEdit && !task.title && splitTasks(text).length > 1) {
                e.preventDefault()
                multiple(true)
                update({ title: text })
              }
            }}
          />
        )}
        {!isEdit && (
          <button
            type="button"
            className="link"
            onClick={() => {
              multiple(!many)
              if (many) update({ title: titles.join(' ') })
            }}
          >
            <ClipboardList size={15} />
            {many ? 'Switch to a single task' : 'Paste a list of tasks'}
          </button>
        )}
        {task.suggestedStatus && (
          <div className="suggestion">
            <span>Suggested status · {lanes.find((l) => l.id === task.suggestedStatus)?.title}</span>
            <button
              type="button"
              onClick={() => update({ status: task.suggestedStatus!, suggestedStatus: undefined })}
            >
              Accept
            </button>
            <button type="button" onClick={() => update({ suggestedStatus: undefined })}>
              Dismiss
            </button>
          </div>
        )}
        <div className="grid">
          <Select label="Project" value={task.project} change={(project) => update({ project })}>
            <option value="">No project</option>
            {board.projects.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
          <Select label="Assignee" value={task.owner} change={(owner) => update({ owner })}>
            {board.people.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
                {p.id === me && p.name !== 'You' ? ' (you)' : ''}
              </option>
            ))}
            <option value="">Unassigned</option>
          </Select>
          <Select
            label="Status"
            value={task.status}
            change={(status) => update({ status, suggestedStatus: undefined })}
          >
            {lanes.map((s) => (
              <option value={s.id} key={s.id}>
                {s.title}
              </option>
            ))}
          </Select>
          <Select
            label="Priority"
            value={task.priority}
            change={(priority) => update({ priority: priority as Task['priority'] })}
          >
            <option value="">No priority</option>
            {priorities.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
          <label>
            Start date
            <input
              disabled={!!task.datesLocked}
              type="date"
              min="1000-01-01"
              max="9999-12-31"
              value={task.start || ''}
              onChange={(e) => update({ start: e.target.value })}
            />
          </label>
          <label>
            Due date
            <input
              disabled={!!task.datesLocked}
              type="date"
              max="9999-12-31"
              min={task.start || '1000-01-01'}
              value={task.due}
              onChange={(e) => update({ due: e.target.value })}
            />
          </label>
          <label>
            Hands-on hours
            <input
              type="number"
              min="0"
              step="any"
              placeholder="Unestimated"
              value={task.hours ?? ''}
              onChange={(e) =>
                update({ hours: e.target.value === '' ? undefined : Number(e.target.value) })
              }
            />
          </label>
          <label>
            Phase / Subphase
            <input
              list="phases"
              value={task.phase || ''}
              placeholder="Optional"
              onChange={(e) => update({ phase: e.target.value })}
            />
            <datalist id="phases">
              {Array.from(
                new Set(
                  board.tasks.filter((t) => t.project === task.project && t.phase).map((t) => t.phase),
                ),
              ).map((v) => (
                <option key={v} value={v} />
              ))}
            </datalist>
          </label>
        </div>
        <label className="schedule-check">
          <input
            type="checkbox"
            checked={!!task.datesLocked}
            onChange={(e) => update({ datesLocked: e.target.checked })}
          />
          Lock task dates
        </label>
        {task.baseline && <small>Original dates · {task.baseline.join(' – ')}</small>}
        {!many && (
          <div className="deps">
            <Select
              label="Dependencies"
              value=""
              change={(id) => {
                if (id) update({ links: [...(task.links || []), { id, type: 'FS' }] })
              }}
            >
              <option value="">Add a predecessor…</option>
              {board.tasks
                .filter((t) => t.id !== task.id && !task.links?.some((l) => l.id === t.id))
                .map((t) => (
                  <option value={t.id} key={t.id}>
                    {t.project !== task.project
                      ? (board.projects.find((p) => p.id === t.project)?.name || 'No project') + ' · '
                      : ''}
                    {phaseName(t)}
                  </option>
                ))}
            </Select>
            {task.links?.map((link) => (
              <div className="dependency-field" key={link.id}>
                {link.nesting && <small>Subtask · Removing the link also unnests the card</small>}
                <div className="row">
                  <button
                    type="button"
                    className="icon"
                    aria-label="Remove dependency"
                    onClick={() => update({ links: task.links?.filter((l) => l !== link) })}
                  >
                    <X size={14} />
                  </button>
                  <span>
                    {board.tasks.find((t) => t.id === link.id)
                      ? phaseName(board.tasks.find((t) => t.id === link.id)!)
                      : 'Removed task'}
                  </span>
                  <select
                    aria-label="Dependency type"
                    value={link.type}
                    onChange={(e) =>
                      update({
                        links: task.links?.map((l) =>
                          l === link ? { ...l, type: e.target.value as typeof link.type } : l,
                        ),
                      })
                    }
                  >
                    {Object.entries(dependencyNames).map(([key, name]) => (
                      <option value={key} key={key}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
                <label className="schedule-check">
                  <input
                    type="checkbox"
                    checked={!!link.push}
                    onChange={(e) =>
                      update({
                        links: task.links?.map((l) =>
                          l === link ? { ...l, push: e.target.checked } : l,
                        ),
                      })
                    }
                  />
                  Push this task later if needed
                </label>
              </div>
            ))}
            {!!plan?.shifted.length && (
              <small>
                Saving moves {plan.shifted.length} {plan.shifted.length === 1 ? 'task' : 'tasks'} later
                and keeps the duration of each.
              </small>
            )}
            {plan?.error && <p role="alert">{plan.error}</p>}
            {!valid && (
              <p role="alert">This would create a dependency cycle. Remove the circular link to save.</p>
            )}
            {!!clashes.length && (
              <p role="alert">
                Check the dates against {clashes.map((t) => t.title).join(', ')}. This dependency will
                still have a date conflict.
              </p>
            )}
          </div>
        )}
        <div className="grid">
          {!many && (
            <div className="cover-field">
              Cover
              <div className="swatches">
                {['', ...covers].map((c) => (
                  <button
                    key={c}
                    aria-label={c || 'No cover'}
                    aria-pressed={c === task.cover}
                    type="button"
                    onClick={() => update({ cover: c })}
                  >
                    {c ? (
                      <img alt="" src={import.meta.env.BASE_URL + c + '.svg'} />
                    ) : (
                      <ImageOff size={15} />
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        {!many && (
          <>
            {!!task.sources?.length && (
              <div className="source-links">
                <h3>Source links</h3>
                {task.sources.filter(safeSource).map((url) => (
                  <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                    {url}
                  </a>
                ))}
              </div>
            )}
            <label>
              Notes
              <textarea
                rows={2}
                value={task.notes}
                placeholder="Add details or links…"
                onChange={(e) => update({ notes: e.target.value })}
              />
            </label>
            <div className="checklist">
              Checklist
              {task.checklist.map((entry, i) => (
                <div key={i}>
                  <input
                    type="checkbox"
                    aria-label={'Complete ' + entry.text}
                    checked={entry.done}
                    onChange={() =>
                      update({
                        checklist: task.checklist.map((a, j) => (i === j ? { ...a, done: !a.done } : a)),
                      })
                    }
                  />
                  <input
                    aria-label="Checklist item"
                    value={entry.text}
                    onChange={(e) =>
                      update({
                        checklist: task.checklist.map((a, j) =>
                          i === j ? { ...a, text: e.target.value } : a,
                        ),
                      })
                    }
                  />
                  <button
                    className="icon"
                    type="button"
                    aria-label="Remove item"
                    onClick={() => update({ checklist: task.checklist.filter((_, j) => i !== j) })}
                  >
                    <X size={15} />
                  </button>
                </div>
              ))}
              <div>
                <input
                  placeholder="Add an item"
                  value={item}
                  onChange={(e) => setItem(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addItem()
                    }
                  }}
                />
                <button type="button" aria-label="Add checklist item" className="icon" onClick={addItem}>
                  <Plus size={18} />
                </button>
              </div>
            </div>
          </>
        )}
        <footer>
          {stale && (
            <small role="alert">
              This task changed elsewhere. Copy your draft, then reopen the latest version.
            </small>
          )}
          {missing && <small role="alert">Choose an available project and assignee.</small>}
          {isEdit && !stale && (
            <button
              className="icon danger"
              type="button"
              title="Delete task"
              aria-label="Delete task"
              onClick={remove}
            >
              <Trash2 size={18} />
            </button>
          )}
          <button type="button" className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" disabled={stale || !!missing || !titles.length || !valid}>
            {isEdit ? 'Save changes' : many ? 'Add ' + titles.length + ' tasks' : 'Add task'}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}

export function EntityForm({
  viewer: me,
  shared,
  initial,
  kind,
  exists,
  close,
  save,
  remove,
}: {
  viewer: string
  shared: boolean
  initial: Person
  kind: 'person' | 'project'
  exists: boolean
  close: () => void
  save: (p: Person) => void
  remove: () => void
}) {
  const [entity, set] = useState(initial)
  const [confirm, ask] = useState(false)
  const label = kind === 'person' ? 'teammate' : 'project'
  const profile = initial.id === me
  return (
    <Dialog title={profile ? 'My profile' : (exists ? 'Edit ' : 'Add ') + label} close={close}>
      {confirm ? (
        <>
          <p>
            Remove {initial.name}? Their tasks will stay in All tasks{' '}
            {kind === 'person' ? 'without an assignee' : 'without a project'}.
          </p>
          <footer>
            <button className="btn" onClick={() => ask(false)}>
              Cancel
            </button>
            <button className="btn delete" onClick={remove}>
              Remove
            </button>
          </footer>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (entity.name.trim()) save({ ...entity, name: entity.name.trim() })
          }}
        >
          <label>
            Name
            <input
              required
              autoFocus
              value={entity.name}
              onChange={(e) => set({ ...entity, name: e.target.value })}
            />
          </label>
          {kind === 'person' && (
            <label>
              Capacity per week (hours)
              <input
                type="number"
                min="0"
                max="168"
                step="any"
                placeholder="40"
                value={entity.capacity ?? ''}
                onChange={(e) =>
                  set({
                    ...entity,
                    capacity: e.target.value === '' ? undefined : Number(e.target.value),
                  })
                }
              />
            </label>
          )}
          <div className="swatches">
            {colors.map((c, i) => (
              <button
                type="button"
                key={c}
                aria-label={c}
                aria-pressed={entity.color === i}
                className={c}
                onClick={() => set({ ...entity, color: i })}
              >
                {entity.color === i && <Check size={18} />}
              </button>
            ))}
          </div>
          {kind === 'person' && !profile && (
            <p>
              {shared
                ? 'Adding an assignment profile does not grant sign-in access.'
                : 'Teammates are local profiles for assigning work. No invitation will be sent.'}
            </p>
          )}
          <footer>
            {exists && !profile && !(shared && kind === 'person') && (
              <button
                type="button"
                className="icon danger"
                aria-label={'Remove ' + label}
                onClick={() => ask(true)}
              >
                <Trash2 size={18} />
              </button>
            )}
            <button type="button" className="btn" onClick={close}>
              Cancel
            </button>
            <button className="btn primary" disabled={!entity.name.trim()}>
              {exists ? 'Save changes' : 'Add ' + label}
            </button>
          </footer>
        </form>
      )}
    </Dialog>
  )
}

export function Settings({
  shared,
  board,
  restore,
  clear,
  close,
}: {
  board: Board
  shared: boolean
  restore: (b: Board) => void
  clear: () => void
  close: () => void
}) {
  const file = useRef<HTMLInputElement>(null)
  const [backup, set] = useState<Board>()
  const [error, report] = useState(false)
  function download() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(board, null, 2)], { type: 'application/json' }),
    )
    link.download = 'slate-backup.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return (
    <Dialog title="Workspace settings" close={close}>
      {shared ? (
        <>
          <h3>Private team workspace</h3>
          <p>Changes sync to Supabase. Backups include your entire team board. Keep them private.</p>
        </>
      ) : (
        <>
          <h3>Local workspace</h3>
          <p>
            This browser saves your board locally. Each person who opens Slate has a separate board.
            Download a backup before clearing site data or switching devices or sites.
          </p>
        </>
      )}
      <div className="row">
        <button className="btn" onClick={download}>
          <Download />
          Download backup
        </button>
        {!shared && (
          <button className="btn" onClick={() => file.current?.click()}>
            <Upload />
            Restore
          </button>
        )}
      </div>
      <input
        hidden
        type="file"
        accept=".json"
        ref={file}
        onChange={async (e) => {
          const f = e.target.files?.[0]
          if (!f) return
          set(undefined)
          report(false)
          try {
            const data = JSON.parse(await f.text())
            if (validBoard(data)) set(data)
            else report(true)
          } catch {
            report(true)
          }
        }}
      />
      {error && <p role="alert">This file isn’t a valid Slate backup.</p>}
      {backup && (
        <>
          <p>Replace this board with the backup containing {backup.tasks.length} tasks?</p>
          <button className="btn delete" onClick={() => restore(backup)}>
            Replace workspace
          </button>
        </>
      )}
      {board.tasks.some((t) => t.id.startsWith('example-')) && (
        <>
          <hr />
          <h3>Sample data</h3>
          <p>
            Remove the example tasks, including any edits to them. Keep tasks you added and any people
            and projects they use.
          </p>
          <button className="btn danger" onClick={clear}>
            Remove sample data
          </button>
        </>
      )}
    </Dialog>
  )
}
