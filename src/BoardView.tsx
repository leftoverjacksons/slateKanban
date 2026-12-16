import { blockers, conflicts } from './schedule'
import {
  CalendarDays,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Inbox,
  Plus,
  AlignLeft,
  ListChecks,
  Minus,
  UserRound,
} from 'lucide-react'
import { Draggable, DragDropContext, Droppable, type DropResult } from '@hello-pangea/dnd'
import {
  colors,
  dateLabel,
  lanes,
  localDate,
  type Board,
  type Person,
  type Scope,
  type Task,
} from './model'

export function Avatar({ person }: { person?: Person }) {
  if (!person)
    return (
      <span className="avatar gray" title="Unassigned">
        <UserRound size={14} />
      </span>
    )
  return (
    <span className={'avatar ' + colors[person.color]} title={person.name}>
      {person.name
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0])
        .join('')
        .toUpperCase()}
    </span>
  )
}

function Priority({ value }: { value: Task['priority'] }) {
  if (!value)
    return (
      <span className="priority" title="No priority">
        <Minus size={14} />
      </span>
    )
  const n = value === 'High' ? 3 : value === 'Medium' ? 2 : 1
  return (
    <span className={'priority ' + value} aria-label={value + ' priority'} title={value + ' priority'}>
      {[1, 2, 3].map((i) => (
        <i className={i <= n ? 'on' : ''} key={i} />
      ))}
    </span>
  )
}

function Card({ board, task, list, scope }: { board: Board; task: Task; list: boolean; scope: Scope }) {
  const project = board.projects.find((p) => p.id === task.project)
  const person = board.people.find((p) => p.id === task.owner)
  const done = task.status === 'done'
  const { due, checklist } = task
  const count = checklist.filter((item) => item.done).length
  const waiting = blockers(task, board.tasks)
  const issues = conflicts(task, board.tasks)
  const urgent = due && !done && due <= localDate()
  return (
    <>
      {!list && task.cover && (
        <img
          className="cover"
          draggable={false}
          src={import.meta.env.BASE_URL + task.cover + '.svg'}
          alt=""
        />
      )}
      <div className="card-content">
        <div className="card-labels">
          {scope.type === 'project' ? (
            <span className="assignee">
              <Avatar person={person} />
              <span className="truncate">{person?.name || 'Unassigned'}</span>
            </span>
          ) : project ? (
            <span className={'tag ' + colors[project.color]}>{project.name}</span>
          ) : (
            <span className="no-project">No project</span>
          )}
          <Priority value={task.priority} />
        </div>
        <div className="task-title">
          {task.phase && <small className="phase">{task.phase}</small>}
          {task.title}
          {task.suggestedStatus && <small className="blocked">Status suggestion · Review</small>}
          {!!waiting.length && (
            <small className="blocked" title={waiting.map((t) => t.title).join(', ')}>
              Waiting on {waiting.length} {waiting.length === 1 ? 'task' : 'tasks'}
            </small>
          )}
          {!!issues.length && <small className="blocked risk">Date conflict</small>}
        </div>
        {checklist.length > 0 && !list && (
          <div className={'progress ' + (count === checklist.length ? 'complete' : '')}>
            <ListChecks size={16} />
            <span>
              {count}/{checklist.length}
            </span>
            <div>
              <div style={{ width: (100 * count) / checklist.length + '%' }} />
            </div>
          </div>
        )}
        <div className="meta">
          {due && (
            <span title={due} className={urgent ? 'urgent' : ''}>
              {done ? <CircleCheck size={15} /> : <CalendarDays size={14} />}
              {dateLabel(due)}
            </span>
          )}
          {task.notes && <AlignLeft aria-label="Has notes" size={16} />}
          {list && !!checklist.length && (
            <span>
              <ListChecks size={16} />
              {count}/{checklist.length}
            </span>
          )}
          {scope.type === 'all' && <Avatar person={person} />}
        </div>
      </div>
    </>
  )
}

const statusIcons = [Inbox, CircleDashed, CircleDot, CircleCheck]
export function BoardView({
  board,
  visible,
  list,
  scope,
  edit,
  add,
  drop,
}: {
  board: Board
  visible: Task[]
  list: boolean
  scope: Scope
  edit: (task: Task) => void
  add: (status: string) => void
  drop: (result: DropResult) => void
}) {
  return (
    <DragDropContext onDragEnd={drop}>
      <div className={'board' + (list ? ' list' : '')}>
        {lanes.map(({ id, title }, i) => {
          const cards = visible.filter((t) => t.status === id)
          const Icon = statusIcons[i]
          return (
            <section key={id} className={'lane ' + id} aria-label={title}>
              <header>
                <Icon className="status" size={18} strokeWidth={2.3} />
                <h3>{title}</h3>
                <span className="count">{cards.length}</span>
                <button className="icon" onClick={() => add(id)} aria-label={'Add task to ' + title}>
                  <Plus size={18} />
                </button>
              </header>
              <Droppable droppableId={id}>
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={'cards' + (snapshot.isDraggingOver ? ' receiving' : '')}
                  >
                    {cards.map((t, index) => (
                      <Draggable key={t.id} draggableId={t.id} index={index}>
                        {(props, state) => (
                          <article
                            ref={props.innerRef}
                            {...props.draggableProps}
                            {...props.dragHandleProps}
                            className={'card' + (state.isDragging ? ' dragging' : '')}
                            aria-label={t.title}
                            onClick={() => edit(t)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !state.isDragging) edit(t)
                            }}
                          >
                            <Card task={t} board={board} list={list} scope={scope} />
                          </article>
                        )}
                      </Draggable>
                    ))}
                    {provided.placeholder}
                    <button className="lane-add" onClick={() => add(id)}>
                      <Plus size={16} />
                      Add task
                    </button>
                  </div>
                )}
              </Droppable>
            </section>
          )
        })}
      </div>
    </DragDropContext>
  )
}
