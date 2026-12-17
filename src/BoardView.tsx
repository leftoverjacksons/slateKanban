import { useMemo, useRef, useState } from 'react'
import { cardRows, parentIndex, setParent, type CardRow } from './nesting'
import { blockers, conflicts } from './schedule'
import {
  CornerDownRight,
  ListTree,
  Outdent,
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

function Card({
  board,
  row,
  list,
  scope,
  edit,
  unnest,
}: {
  board: Board
  row: CardRow
  list: boolean
  scope: Scope
  edit: (task: Task) => void
  unnest: (id: string) => void
}) {
  const { task, parent, children } = row
  const otherLanes = children.filter((child) => child.status !== task.status)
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
      {parent && (
        <div className="card-parent">
          <CornerDownRight size={14} />
          <span className="truncate" title={'Subtask of ' + parent.title}>
            {parent.title}
          </span>
          <button
            type="button"
            className="icon"
            aria-label={'Unnest ' + task.title}
            title="Unnest this card"
            onClick={(e) => {
              e.stopPropagation()
              unnest(task.id)
            }}
          >
            <Outdent size={15} />
          </button>
        </div>
      )}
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
          {!!children.length && (
            <span className="subtask-count" title="Completed subtasks">
              <ListTree size={16} />
              {children.filter((c) => c.status === 'done').length}/{children.length}
            </span>
          )}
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
      {!!otherLanes.length && (
        <div className="card-references">
          {otherLanes.map((child) => (
            <button
              key={child.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                edit(child)
              }}
              title={child.title}
            >
              <CornerDownRight size={14} />
              <span className="truncate">{child.title}</span>
              <small className={child.status}>{lanes.find((l) => l.id === child.status)?.title}</small>
            </button>
          ))}
        </div>
      )}
    </>
  )
}

function NestHint({ tasks, child, parent }: { tasks: Task[]; child: string; parent: string }) {
  const error = useMemo(() => setParent(tasks, child, parent).error, [tasks, child, parent])
  return (
    <div role="status" className={'nest-hint' + (error ? ' invalid' : '')}>
      <CornerDownRight size={16} />
      <span className="truncate">
        {error || 'Nest under ' + tasks.find((t) => t.id === parent)?.title}
      </span>
    </div>
  )
}

type Lift = { id: string; marginTop: number; marginBottom: number }
const chipHeight = 28
const statusIcons = [Inbox, CircleDashed, CircleDot, CircleCheck]
export function BoardView({
  board,
  visible,
  list,
  scope,
  edit,
  add,
  drop,
  unnest,
}: {
  board: Board
  visible: Task[]
  list: boolean
  scope: Scope
  edit: (task: Task) => void
  add: (status: string) => void
  drop: (result: DropResult) => void
  unnest: (id: string) => void
}) {
  const rows = cardRows(visible, parentIndex(board.tasks))
  const pointer = useRef<Lift>(undefined)
  const [lift, setLift] = useState<Lift>()
  return (
    <DragDropContext
      dragHandleUsageInstructions="Press Space to lift a task. Use arrows to move. When Nest under appears, Space makes it a subtask. Move past the card to reorder. Escape cancels."
      onBeforeCapture={({ draggableId, mode }) => {
        if (mode === 'FLUID' && pointer.current?.id === draggableId) setLift(pointer.current)
      }}
      onDragEnd={(result) => {
        setLift(undefined)
        drop(result)
      }}
    >
      <div className={'board' + (list ? ' list' : '')}>
        {lanes.map(({ id, title }, i) => {
          const cards = rows.filter(({ task }) => task.status === id)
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
              <Droppable droppableId={id} isCombineEnabled>
                {(provided, snapshot) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={'cards' + (snapshot.isDraggingOver ? ' receiving' : '')}
                  >
                    {cards.map((row, index) => {
                      const t = row.task
                      const chip = lift?.id === t.id ? lift : undefined
                      return (
                        <Draggable key={t.id} draggableId={t.id} index={index}>
                          {(props, state) => (
                            <article
                              ref={props.innerRef}
                              {...props.draggableProps}
                              {...props.dragHandleProps}
                              className={
                                'card' +
                                (state.isDragging ? ' dragging' : '') +
                                (state.combineTargetFor ? ' nest-target' : '') +
                                (row.depth ? ' nested' : '') +
                                (chip ? ' drag-chip' : '')
                              }
                              style={{
                                marginLeft: Math.min(row.depth, 4) * 14,
                                ...(chip && {
                                  height: chipHeight,
                                  marginTop: chip.marginTop,
                                  marginBottom: chip.marginBottom,
                                }),
                                ...props.draggableProps.style,
                              }}
                              onPointerDown={(e) => {
                                // Combining uses the leading edge of the dragged box. Measure a small
                                // chip at the grab point and keep the old space with its margins.
                                const box = e.currentTarget.getBoundingClientRect()
                                const gap = parseFloat(getComputedStyle(e.currentTarget).marginBottom)
                                const marginTop = e.clientY - box.top - chipHeight / 2
                                pointer.current = {
                                  id: t.id,
                                  marginTop,
                                  marginBottom: box.height + gap - chipHeight - marginTop,
                                }
                              }}
                              aria-label={t.title}
                              aria-description={
                                row.parent ? 'Subtask of ' + row.parent.title : undefined
                              }
                              onClick={() => edit(t)}
                              onKeyDown={(e) => {
                                if (
                                  e.target === e.currentTarget &&
                                  e.key === 'Enter' &&
                                  !state.isDragging
                                )
                                  edit(t)
                              }}
                            >
                              {/* Keep the touch target mounted for the entire drag. */}
                              {chip && <span className="truncate">{t.title}</span>}
                              <Card
                                row={row}
                                board={board}
                                list={list}
                                scope={scope}
                                edit={edit}
                                unnest={unnest}
                              />
                              {state.combineWith && (
                                <NestHint tasks={board.tasks} child={t.id} parent={state.combineWith} />
                              )}
                            </article>
                          )}
                        </Draggable>
                      )
                    })}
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
