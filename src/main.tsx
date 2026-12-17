import { Consent, TeamPanel } from './Integrations'
import { History, Plug } from 'lucide-react'
import { Gantt, Workload } from './Planning'
import { Login, useTeam, type CloudState } from './cloud'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUpDown,
  Check,
  CheckSquare,
  ClipboardList,
  Columns3,
  ChartGantt,
  ChartColumn,
  Cloud,
  LogOut,
  Ellipsis,
  FolderClosed,
  Layers,
  List,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings2,
  Settings as Gear,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import type { DropResult } from '@hello-pangea/dnd'
import {
  colors,
  inScope,
  localDate,
  me as localMe,
  newTask,
  priorities,
  removeSamples,
  validBoard,
  type Board,
  type Person,
  type Scope,
  type Task,
} from './model'
import { moveCard, setParent } from './nesting'
import { planEdit } from './schedule'
import { exampleBoard } from './sample'
import { EntityForm, Select, Settings, TaskForm } from './forms'
import { Avatar, BoardView } from './BoardView'
import '@fontsource-variable/inter'
import './style.css'

const storageKey = 'slate-v1'
type Modal =
  | { type: 'task'; task: Task; bulk: boolean }
  | { type: 'entity'; kind: 'person' | 'project'; entity: Person }
  | { type: 'settings' }
const defaults = { project: '*', person: '*', priority: '*', due: '*' }
function loadBoard() {
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return { board: exampleBoard(), error: false }
    const board = JSON.parse(raw)
    if (validBoard(board)) return { board, error: false }
  } catch {
    /* Preserve unavailable or unreadable data. */
  }
  return { board: exampleBoard(), error: true }
}

function Root() {
  const cloud = useTeam()
  if (cloud.loading)
    return (
      <div className="waiting-room">
        <h2>Slate</h2>
        <p role="status">{cloud.message || 'Connecting to the team workspace…'}</p>
        <button className="btn" onClick={cloud.reload}>
          Retry
        </button>
        <button className="link" onClick={cloud.signOut}>
          Sign out
        </button>
      </div>
    )
  if (location.hash.startsWith('#connect?')) {
    return <Consent name={cloud.team?.board.people.find((p) => p.id === cloud.team!.person)?.name} />
  }
  if (!cloud.team && new URLSearchParams(location.search).has('team')) return <Login />
  return <App key={cloud.team?.person ? 'cloud' : 'local'} cloud={cloud} />
}
function App({ cloud }: { cloud: CloudState }) {
  const { team } = cloud
  const me = team?.person || localMe
  const personal: Scope = { type: 'person', id: me }
  const [panel, setPanel] = useState<'activity' | 'list'>()
  const [view, changeView] = useState<'board' | 'list' | 'gantt' | 'workload'>(team ? 'gantt' : 'board')
  const list = view === 'list'
  const workload = view === 'workload'
  const [initial] = useState(() => (team ? { board: team.board, error: false } : loadBoard()))
  const [board, update] = useState<Board>(initial.board)
  const [failed, setFailed] = useState(initial.error)
  const [scope, select] = useState<Scope>(
    team && board.projects.length ? { type: 'project', id: board.projects[0].id } : personal,
  )

  const [query, search] = useState('')
  const [filters, filter] = useState(defaults)
  const [sort, order] = useState('Manual')
  const [collapsed, collapse] = useState(false)
  const [mobile, drawer] = useState(false)
  const [modal, open] = useState<Modal>()
  const [menu, show] = useState('')
  const [notice, notify] = useState<{ text: string; undo?: Board }>()
  const searchRef = useRef<HTMLInputElement>(null)
  const self = board.people.find((p) => p.id === me)!
  const mine = scope.type === 'person' && scope.id === me
  const current =
    scope.type === 'project'
      ? board.projects.find((p) => p.id === scope.id)
      : board.people.find((p) => p.id === scope.id)
  const title = workload ? 'Workload' : mine ? 'My tasks' : current?.name || 'All tasks'
  const fields = Object.values(filters).filter((f) => f !== '*').length

  useEffect(() => {
    if (team || initial.error) return
    try {
      localStorage.setItem(storageKey, JSON.stringify(board))
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [board, initial])
  useEffect(() => {
    document.title = title + ' · Slate'
    const key = (e: KeyboardEvent) => {
      if (modal) return
      if (e.key === 'Escape') {
        show('')
        drawer(false)
        searchRef.current?.blur()
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    function outside(e: MouseEvent) {
      if (!(e.target as Element).closest('.popover')) show('')
    }
    document.addEventListener('keydown', key)
    document.addEventListener('click', outside)
    return () => {
      document.removeEventListener('keydown', key)
      document.removeEventListener('click', outside)
    }
  }, [modal, title])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => notify(undefined), 6500)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (team) {
      if (team.board !== board) {
        update(team.board)
        open((current) => (current?.type === 'task' ? current : undefined))
        notify({ text: 'Board updated by the team' })
        if (
          scope.type !== 'all' &&
          !(scope.type === 'person' ? team.board.people : team.board.projects).some(
            (p) => p.id === scope.id,
          )
        )
          go(personal)
      }
      return
    }
    const receive = (e: StorageEvent) => {
      if (e.key !== storageKey || !e.newValue) return
      const next = loadBoard()
      if (!next.error) {
        update(next.board)
        notify({ text: 'Board updated in another tab' })
        open(undefined)
        select(personal)
      }
    }
    window.addEventListener('storage', receive)
    return () => window.removeEventListener('storage', receive)
  }, [team])

  function reset() {
    search('')
    filter(defaults)
  }
  function go(next: Scope) {
    if (workload) changeView('board')
    select(next)
    reset()
    drawer(false)
    show('')
  }
  function close() {
    open(undefined)
  }
  function commit(next: Board, text?: string) {
    update(next)
    if (team) cloud.save(next)
    close()
    notify(text ? { text, undo: board } : undefined)
  }
  function saveTask(task: Task, message: string) {
    const plan = planEdit(board.tasks, task)
    if (plan.error) return notify({ text: plan.error })
    if (plan.shifted.length) message += ' · ' + plan.shifted.length + ' pushed later'
    if (plan.blocked.length) message += ' · ' + plan.blocked.length + ' fixed date conflicts'
    commit({ ...board, tasks: plan.tasks }, message)
  }
  function matches(t: Task) {
    const q = query.trim().toLowerCase()
    return (
      inScope(t, scope) &&
      (filters.person === '*' || filters.person === t.owner) &&
      (filters.project === '*' || filters.project === t.project) &&
      (filters.priority === '*' || filters.priority === t.priority) &&
      (filters.due === '*' ||
        (filters.due === 'none'
          ? !t.due
          : filters.due === 'today'
            ? t.due === localDate()
            : t.due && t.due < localDate() && t.status !== 'done')) &&
      [t.title, t.notes, ...t.checklist.map((c) => c.text)].some((v) => v.toLowerCase().includes(q))
    )
  }
  const visible = board.tasks.filter(matches)
  if (sort === 'Due date') visible.sort((a, b) => (a.due || 'z').localeCompare(b.due || 'z'))
  if (sort === 'Priority') {
    const rank = { High: 0, Medium: 1, Low: 2, '': 3 }
    visible.sort((a, b) => rank[a.priority] - rank[b.priority])
  }
  if (sort === 'Title') visible.sort((a, b) => a.title.localeCompare(b.title))

  function editEntity(kind: 'person' | 'project', entity?: Person) {
    drawer(false)
    open({
      type: 'entity',
      kind,
      entity: entity ?? {
        id: crypto.randomUUID(),
        name: '',
        color: (kind === 'project' ? board.projects : board.people).length % colors.length,
      },
    })
  }
  function add(status = 'inbox', bulk = false) {
    const task = newTask(scope, status)
    if (scope.type !== 'person') task.owner = me
    if (filters.project !== '*') task.project = filters.project
    if (filters.person !== '*') task.owner = filters.person
    if (filters.priority !== '*') task.priority = filters.priority as Task['priority']
    if (filters.due === 'today') task.due = localDate()
    drawer(false)
    open({ type: 'task', task, bulk })
  }
  function nest(id: string, parent?: string) {
    const result = setParent(board.tasks, id, parent)
    if (result.tasks) commit({ ...board, tasks: result.tasks }, result.message)
    else notify({ text: result.error })
  }
  function drop({ source, destination, draggableId, combine, reason }: DropResult) {
    if (reason === 'CANCEL') return
    if (combine) return nest(draggableId, combine.draggableId)
    if (
      !destination ||
      (source.droppableId === destination.droppableId && source.index === destination.index)
    )
      return
    if (sort !== 'Manual' && source.droppableId === destination.droppableId) {
      notify({ text: 'Choose Manual sort to reorder cards' })
      return
    }
    const tasks = moveCard(board.tasks, visible, draggableId, destination.droppableId, destination.index)
    if (tasks === board.tasks) return notify({ text: 'Use the outdent button to unnest a subtask' })
    commit({ ...board, tasks })
  }
  function entityRows(kind: 'person' | 'project', rows: Person[]) {
    return (
      <div className="nav-group">
        <div className="nav-heading">
          {kind === 'person' ? 'People' : 'Projects'}
          <button
            className="icon"
            aria-label={kind === 'person' ? 'Add teammate' : 'Add project'}
            onClick={() => editEntity(kind)}
          >
            <Plus size={17} />
          </button>
        </div>
        {rows.map((p) => (
          <div
            className={'nav-row ' + (scope.type === kind && scope.id === p.id ? 'active' : '')}
            key={p.id}
          >
            <button onClick={() => go({ type: kind, id: p.id })}>
              {kind === 'person' ? (
                <Avatar person={p} />
              ) : (
                <FolderClosed className={colors[p.color]} size={18} />
              )}
              <span className="truncate">{p.name}</span>
            </button>
            <button
              className="icon more"
              aria-label={'Edit ' + p.name}
              onClick={() => editEntity(kind, p)}
            >
              <Ellipsis size={16} />
            </button>
          </div>
        ))}
      </div>
    )
  }
  const filterProps = (key: keyof typeof filters) => ({
    value: filters[key],
    change: (v: string) => filter({ ...filters, [key]: v }),
  })
  const samples = board.tasks.some((t) => t.id.startsWith('example-'))
  return (
    <div className={'app' + (collapsed ? ' collapsed' : '') + (mobile ? ' expanded' : '')}>
      {mobile && (
        <button aria-label="Close navigation" className="backdrop" onClick={() => drawer(false)} />
      )}
      <aside>
        <header className="brand">
          <img alt="" src={import.meta.env.BASE_URL + 'slate.svg'} />
          Slate
          <button
            aria-label="Collapse sidebar"
            className="icon"
            onClick={() => {
              if (mobile) drawer(false)
              else collapse(true)
            }}
          >
            <PanelLeftClose size={19} />
          </button>
        </header>
        <nav>
          <button className={mine ? 'active' : ''} onClick={() => go(personal)}>
            <CheckSquare />
            My tasks
            <span className="total">
              {board.tasks.filter((t) => t.owner === me && t.status !== 'done').length}
            </span>
          </button>
          <button
            className={!workload && scope.type === 'all' ? 'active' : ''}
            onClick={() => go({ type: 'all', id: '' })}
          >
            <Layers />
            All tasks
          </button>
          <button
            className={workload ? 'active' : ''}
            onClick={() => {
              go({ type: 'all', id: '' })
              changeView('workload')
            }}
          >
            <ChartColumn />
            Workload
          </button>
          <button onClick={() => add('inbox', true)}>
            <ClipboardList />
            Paste tasks
          </button>
          {entityRows('project', board.projects)}
          {entityRows(
            'person',
            board.people.filter((p) => p.id !== me),
          )}
        </nav>
        <div className="bottom">
          {team && (
            <>
              <button
                onClick={() => {
                  drawer(false)
                  setPanel('activity')
                }}
              >
                <History />
                Activity
              </button>
              <button
                onClick={() => {
                  drawer(false)
                  setPanel('list')
                }}
              >
                <Plug />
                Connections
              </button>
            </>
          )}
          {team ? (
            <button
              disabled={cloud.pending}
              onClick={() => {
                if (!cloud.message || confirm('Leave this workspace and discard any unsaved changes?'))
                  cloud.signOut()
              }}
            >
              <LogOut />
              Sign out
            </button>
          ) : (
            <button className="team-login" onClick={() => location.assign('?team')}>
              <Cloud />
              Team sign in
            </button>
          )}
          {samples && (
            <button className="samples" onClick={() => open({ type: 'settings' })}>
              <span />
              Manage sample data
            </button>
          )}
          <button onClick={() => open({ type: 'settings' })}>
            <Gear />
            Settings
          </button>
          <button className="profile" onClick={() => editEntity('person', self)}>
            <Avatar person={self} />
            <span className="truncate">{self.name}</span>
            <Settings2 size={16} />
          </button>
        </div>
      </aside>
      <main>
        <header className="top">
          <button
            className="icon open-sidebar"
            aria-label="Show sidebar"
            onClick={() => collapse(false)}
          >
            <PanelLeftOpen />
          </button>
          <button className="icon mobile" aria-label="Menu" onClick={() => drawer(true)}>
            <Menu />
          </button>
          <h1 className="truncate">{title}</h1>
          {current && !mine && (
            <button
              className="icon"
              aria-label="Edit current view"
              onClick={() => editEntity(scope.type === 'person' ? 'person' : 'project', current)}
            >
              <Ellipsis />
            </button>
          )}
          {!workload && (
            <div className="search">
              <Search size={17} />
              <input
                ref={searchRef}
                type="search"
                placeholder="Search tasks…"
                value={query}
                onChange={(e) => search(e.target.value)}
                aria-label="Search tasks"
              />
              {!query && <kbd>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl '}K</kbd>}
            </div>
          )}
          <button
            className="primary btn"
            style={workload ? { marginLeft: 'auto' } : {}}
            onClick={() => add()}
          >
            <Plus size={19} />
            Add task
          </button>
        </header>
        {team && (
          <div className="sync-line">
            <Cloud size={15} />
            {cloud.pending ? 'Saving…' : cloud.message || 'Team workspace'}
            {cloud.message && (
              <button
                className="link"
                onClick={() => {
                  if (confirm('Discard unsaved edits and load the latest team board?')) cloud.reload()
                }}
              >
                Reload
              </button>
            )}
          </div>
        )}
        {!workload && (
          <div className="toolbar">
            <button className={view === 'board' ? 'chosen' : ''} onClick={() => changeView('board')}>
              <Columns3 />
              Board
            </button>
            <button className={list ? 'chosen' : ''} onClick={() => changeView('list')}>
              <List />
              List
            </button>
            <button className={view === 'gantt' ? 'chosen' : ''} onClick={() => changeView('gantt')}>
              <ChartGantt />
              Gantt
            </button>
            <div className="spacer" />
            <div className="popover">
              <button
                className={fields ? 'selected' : ''}
                onClick={() => show(menu === 'filters' ? '' : 'filters')}
                aria-expanded={menu === 'filters'}
              >
                <SlidersHorizontal />
                Filter{fields ? ' (' + fields + ')' : ''}
              </button>
              {menu === 'filters' && (
                <div className="panel">
                  <header>
                    <h3>Filters</h3>
                    <button className="link" onClick={() => filter(defaults)}>
                      Reset
                    </button>
                  </header>
                  {scope.type !== 'person' && (
                    <Select label="Assignee" {...filterProps('person')}>
                      <option value="*">Everyone</option>
                      {board.people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                      <option value="">Unassigned</option>
                    </Select>
                  )}
                  {scope.type !== 'project' && (
                    <Select label="Project" {...filterProps('project')}>
                      <option value="*">All projects</option>
                      {board.projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                      <option value="">No project</option>
                    </Select>
                  )}
                  <Select label="Priority" {...filterProps('priority')}>
                    <option value="*">Any priority</option>
                    {priorities.map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                    <option value="">No priority</option>
                  </Select>
                  <Select label="Due date" {...filterProps('due')}>
                    <option value="*">Any date</option>
                    <option value="today">Today</option>
                    <option value="overdue">Overdue</option>
                    <option value="none">No due date</option>
                  </Select>
                  <button className="btn primary" onClick={() => show('')}>
                    Show {visible.length} {visible.length === 1 ? 'task' : 'tasks'}
                  </button>
                </div>
              )}
            </div>
            {view !== 'gantt' && (
              <div className="popover">
                <button
                  className={sort !== 'Manual' ? 'selected' : ''}
                  onClick={() => show(menu === 'sort' ? '' : 'sort')}
                  aria-expanded={menu === 'sort'}
                >
                  <ArrowUpDown />
                  {sort === 'Manual' ? 'Sort' : sort}
                </button>
                {menu === 'sort' && (
                  <div className="panel sort">
                    {['Manual', 'Due date', 'Priority', 'Title'].map((s) => (
                      <button
                        key={s}
                        onClick={() => {
                          order(s)
                          show('')
                        }}
                      >
                        {s}
                        {s === sort && <Check size={16} />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {failed && (
          <p role="alert">
            Changes cannot be saved in this browser. Download a backup in Settings before leaving.
          </p>
        )}
        {(fields > 0 || query) && (
          <div className="results">
            {visible.length} matching {visible.length === 1 ? 'task' : 'tasks'}
            <button className="link" onClick={reset}>
              Clear <X size={14} />
            </button>
          </div>
        )}
        {workload ? (
          <Workload
            board={board}
            tasks={board.tasks}
            edit={(task) => open({ type: 'task', task, bulk: false })}
          />
        ) : view === 'gantt' ? (
          <Gantt
            board={board}
            tasks={visible}
            project={scope.type === 'project'}
            edit={(task) => open({ type: 'task', task, bulk: false })}
            report={(text) => notify({ text })}
            saveTask={saveTask}
            saveOrder={(tasks, message) => commit({ ...board, tasks }, message)}
          />
        ) : (
          <BoardView
            board={board}
            visible={visible}
            list={list}
            scope={scope}
            edit={(task) => open({ type: 'task', task, bulk: false })}
            add={add}
            drop={drop}
            unnest={(id) => nest(id)}
          />
        )}
      </main>
      {team && panel && (
        <TeamPanel
          mode={panel}
          board={board}
          locked={cloud.pending || !!cloud.message}
          close={() => setPanel(undefined)}
          edit={(task) => {
            setPanel(undefined)
            open({ type: 'task', task, bulk: false })
          }}
          commit={(next, text) => {
            setPanel(undefined)
            commit(next, text)
          }}
        />
      )}
      {modal?.type === 'task' && (
        <TaskForm
          viewer={me}
          initial={modal.task}
          bulk={modal.bulk}
          board={board}
          close={close}
          remove={() =>
            commit(
              {
                ...board,
                tasks: board.tasks
                  .filter((t) => t.id !== modal.task.id)
                  .map((t) => ({ ...t, links: t.links?.filter((l) => l.id !== modal.task.id) })),
              },
              'Task deleted',
            )
          }
          save={(tasks) => {
            const editing = board.tasks.some((t) => t.id === modal.task.id)
            const hidden = !inScope(tasks[0], scope)
            if (!hidden && !matches(tasks[0])) reset()
            const message = hidden
              ? 'Saved outside this view. Find it in All tasks'
              : editing
                ? 'Task updated'
                : tasks.length === 1
                  ? 'Task added'
                  : tasks.length + ' tasks added'
            if (tasks.length === 1) saveTask(tasks[0], message)
            else commit({ ...board, tasks: [...tasks, ...board.tasks] }, message)
          }}
        />
      )}
      {modal?.type === 'entity' &&
        (() => {
          const { kind, entity } = modal
          const key = kind === 'person' ? 'people' : 'projects'
          const exists = board[key].some((p) => p.id === entity.id)
          return (
            <EntityForm
              viewer={me}
              shared={!!team}
              initial={entity}
              kind={kind}
              exists={exists}
              close={close}
              save={(p) => {
                commit({
                  ...board,
                  [key]: exists ? board[key].map((a) => (a.id === p.id ? p : a)) : [...board[key], p],
                })
                if (!exists) go({ type: kind, id: p.id })
              }}
              remove={() => {
                const ref = kind === 'person' ? 'owner' : 'project'
                commit(
                  {
                    ...board,
                    [key]: board[key].filter((p) => p.id !== entity.id),
                    tasks: board.tasks.map((t) => (t[ref] === entity.id ? { ...t, [ref]: '' } : t)),
                  },
                  entity.name + ' removed',
                )
                go({ type: 'all', id: '' })
              }}
            />
          )
        })()}
      {modal?.type === 'settings' && (
        <Settings
          shared={!!team}
          board={board}
          close={close}
          restore={(b) => {
            commit(b, 'Backup restored')
            go(personal)
          }}
          clear={() => {
            commit(removeSamples(board), 'Sample data removed')
            go(personal)
          }}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          {notice.text}
          {notice.undo && (
            <button
              onClick={() => {
                commit(notice.undo!)
                if (
                  scope.type !== 'all' &&
                  !(scope.type === 'person' ? notice.undo!.people : notice.undo!.projects).some(
                    (p) => p.id === scope.id,
                  )
                )
                  go(personal)
                notify(undefined)
              }}
            >
              Undo
            </button>
          )}
          <button aria-label="Dismiss" onClick={() => notify(undefined)}>
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Root />)
