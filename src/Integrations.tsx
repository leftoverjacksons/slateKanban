import { useEffect, useState } from 'react'
import { Clock3, Copy, Plug, RotateCcw } from 'lucide-react'
import {
  clients,
  isClient,
  endpoint,
  challengePattern,
  type ClientId,
} from '../supabase/functions/slate-mcp/clients'
import { integration, Login } from './cloud'
import { Dialog } from './forms'
import { type Board, type Task, validBoard, sameTask } from './model'
import './integrations.css'

type ScheduleAccess = 'off' | 'mine' | 'team'

function ScheduleControl({
  value,
  change,
  disabled,
}: {
  value: ScheduleAccess
  change: (access: ScheduleAccess) => void
  disabled?: boolean
}) {
  return (
    <label className="schedule-access">
      Allow Gantt date changes
      <select
        disabled={disabled}
        value={value}
        onChange={(e) => change(e.target.value as ScheduleAccess)}
      >
        <option value="off">Off</option>
        <option value="mine">Only tasks assigned to me</option>
        <option value="team">All team tasks, including unassigned</option>
      </select>
    </label>
  )
}

interface Grant {
  id: string
  client: ClientId
  write: boolean
  schedule: ScheduleAccess
  expires: string
}
interface Change {
  id: string
  title: string
  fields: string[] | null
  action: string
  before: Task | null
  after: Task | null
}
interface Event {
  revision: number
  actor: string
  origin: ClientId | 'slate'
  changed_at: string
  reason?: string
  changes: Change[]
}

function isGanttReorder(event: Event) {
  return (
    event.origin === 'slate' &&
    event.changes.length > 0 &&
    event.changes.every((c) => c.fields?.length === 1 && c.fields[0] === 'order')
  )
}

export function Consent({ name }: { name?: string }) {
  const request = new URLSearchParams(location.hash.slice('#connect?'.length))
  const id = request.get('client'),
    challenge = request.get('challenge') || ''
  const [schedule, setSchedule] = useState<ScheduleAccess>('off')
  const [writable, allowWrites] = useState(false)
  const [error, report] = useState('')
  const [busy, wait] = useState(false)
  if (!isClient(id) || !challengePattern.test(challenge) || window.self !== window.top)
    return (
      <div className="waiting-room">
        <h2>Invalid connection request</h2>
        <p>Start again from your assistant’s connector settings in a separate tab.</p>
      </div>
    )
  const client = clients[id]
  async function finish(allow: boolean) {
    if (busy) return
    wait(true)
    const url = new URL(client.callback)
    const state = request.get('state')
    if (state) url.searchParams.set('state', state)
    if (allow) {
      try {
        const { code } = await integration<{ code: string }>('authorize', {
          client: id,
          challenge,
          write: writable,
          schedule: writable ? schedule : 'off',
        })
        url.searchParams.set('code', code)
      } catch {
        report('Approval failed. Please try again.')
        wait(false)
        return
      }
    } else url.searchParams.set('error', 'access_denied')
    location.replace(url.href)
  }
  if (!name) return <Login assistant={client.name} cancel={() => finish(false)} />
  return (
    <div className="consent-page">
      <section className="consent">
        <img width="38" alt="Slate" src={import.meta.env.BASE_URL + 'slate.svg'} />
        <h2>Connect {client.name} to Slate?</h2>
        <p>
          Signed in as <strong>{name}</strong>. Only continue if you started this request in{' '}
          {client.name}.
        </p>
        <h3>Read the whole team workspace</h3>
        <p>
          {client.name} can read people, projects, tasks, notes, source links and schedules across all
          projects. Data returned to {client.name} is subject to its data policies.
        </p>
        {request.get('write') === '1' && (
          <label className="edit-scope">
            <input type="checkbox" checked={writable} onChange={(e) => allowWrites(e.target.checked)} />
            <span>
              Allow limited task edits
              <small>
                Create Inbox tasks for you, add notes and links to team tasks, edit your titles and
                priorities, and suggest status changes. Suggestions need human review.
              </small>
            </span>
          </label>
        )}
        {writable && <ScheduleControl value={schedule} change={setSchedule} disabled={busy} />}
        <p>
          No deletions, reassignments or dependency changes. Access expires after 30 days. You can revoke
          it anytime under Connections.
        </p>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button className="btn" disabled={busy} onClick={() => finish(false)}>
            Cancel
          </button>
          <button disabled={busy} className="btn primary" onClick={() => finish(true)}>
            {!writable
              ? 'Allow read only'
              : schedule === 'off'
                ? 'Allow limited edits'
                : 'Allow edits and scheduling'}
          </button>
        </footer>
      </section>
    </div>
  )
}

// A single assistant reschedule can move an entire chain. Restore it as one
// revision, and only when every affected task still matches the saved result.
function reverse(board: Board, changes: Change[]) {
  const originals = new Map<string, Task | null>()
  for (const change of changes) {
    const current = board.tasks.find((t) => t.id === change.id)
    if (!current || !change.after || !sameTask(current, change.after)) return
    originals.set(change.id, change.before)
  }
  const tasks = board.tasks.flatMap((t) => (originals.has(t.id) ? (originals.get(t.id) ?? []) : t))
  const result = { ...board, tasks }
  if (validBoard(result)) return result
}
export function TeamPanel({
  mode,
  close,
  board,
  edit,
  commit,
  locked,
}: {
  mode: 'activity' | 'list'
  close: () => void
  board: Board
  edit: (t: Task) => void
  commit: (next: Board, text: string) => void
  locked: boolean
}) {
  const [grants, setGrants] = useState<Grant[]>([])
  const [log, setLog] = useState<Event[]>([])
  const [pending, wait] = useState(true)
  const [counter, refresh] = useState(0)
  const [error, report] = useState('')
  const [copied, copy] = useState(false)
  const activity = mode === 'activity'
  useEffect(() => {
    let live = true
    wait(true)
    report('')
    integration<Grant[] | Event[]>(mode)
      .then((rows) => {
        if (live) {
          if (activity) setLog(rows as Event[])
          else setGrants(rows as Grant[])
        }
      })
      .catch(() => {
        if (live) report('Unable to load this view.')
      })
      .finally(() => {
        if (live) wait(false)
      })
    return () => {
      live = false
    }
  }, [activity, mode, counter, board, locked])
  const [changing, setChanging] = useState(false)
  async function changeSchedule(grant: Grant, schedule: ScheduleAccess) {
    setChanging(true)
    report('')
    try {
      await integration('set_schedule', { id: grant.id, schedule })
      refresh((n) => n + 1)
    } catch {
      report('Could not change scheduling access. Reload and try again.')
    } finally {
      setChanging(false)
    }
  }
  async function revoke(grant: Grant) {
    if (!confirm('Disconnect this ' + clients[grant.client].name + ' connection?')) return
    try {
      await integration('revoke', { id: grant.id })
      refresh(counter + 1)
    } catch {
      report('Could not disconnect. Try again.')
    }
  }
  return (
    <Dialog title={activity ? 'Team activity' : 'Connections'} wide close={close}>
      {activity ? (
        <p>
          Last 100 saved revisions. Agent edits can be undone while the task is unchanged and the result
          preserves all links.
        </p>
      ) : (
        <>
          <h3>Connect an AI assistant</h3>
          <p>
            Add this URL as a remote MCP connector in Claude or ChatGPT. Sign in to Slate and choose how
            much access to give.
          </p>
          <div className="endpoint">
            <input readOnly value={endpoint} aria-label="MCP URL" onFocus={(e) => e.target.select()} />
            <button
              className="btn"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(endpoint)
                  copy(true)
                } catch {
                  report('Select the URL and copy it manually.')
                }
              }}
            >
              <Copy />
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <hr />
          <h3>Your active connections</h3>
        </>
      )}
      {error && (
        <p role="alert">
          {error}{' '}
          <button className="link" onClick={() => refresh(counter + 1)}>
            Reload
          </button>
        </p>
      )}
      {pending ? (
        <p>Loading…</p>
      ) : activity ? (
        log.length ? (
          log.map((e) => (
            <div key={e.revision} className="event">
              <header>
                <Clock3 size={15} />
                <strong>
                  {e.actor}
                  {e.origin !== 'slate' ? ' via ' + clients[e.origin].name : ''}
                </strong>
                <time>{new Date(e.changed_at).toLocaleString()}</time>
              </header>
              {e.reason && <p>{e.reason}</p>}
              {!e.changes.length && <p>Updated the workspace or card order</p>}
              {isGanttReorder(e) ? (
                <p>Reordered Gantt rows</p>
              ) : (
                e.changes.map((c, i) => {
                  const task = board.tasks.find((t) => t.id === c.id)
                  const undo = i === 0 && c.after && !locked ? reverse(board, e.changes) : undefined
                  return (
                    <div key={c.id} className="event-row">
                      <button
                        disabled={!task}
                        onClick={() => {
                          if (task) edit(task)
                        }}
                      >
                        {c.action} · {c.title}
                        {c.fields && (
                          <small>
                            {c.fields
                              .map((k) => {
                                if ((k === 'start' || k === 'due') && c.before && c.after)
                                  return (
                                    k + ' ' + (c.before[k] || 'unset') + ' → ' + (c.after[k] || 'unset')
                                  )
                                return k === 'suggestedStatus' ? 'status suggestion' : k
                              })
                              .join(', ')}
                          </small>
                        )}
                      </button>
                      {undo && (
                        <button
                          className="link"
                          onClick={() => {
                            if (
                              confirm(
                                e.changes.length === 1
                                  ? 'Undo this agent change to “' + c.title + '”?'
                                  : 'Undo the schedule changes to all ' + e.changes.length + ' tasks?',
                              )
                            )
                              commit(undo, 'Agent edit undone')
                          }}
                        >
                          <RotateCcw size={13} />
                          {e.changes.length > 1 ? 'Undo all' : 'Undo'}
                        </button>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          ))
        ) : (
          !error && <p>No activity yet.</p>
        )
      ) : grants.length ? (
        grants.map((g) => (
          <div className="grant" key={g.id}>
            <Plug size={18} />
            <div>
              <strong>{clients[g.client].name}</strong>
              <small>
                {g.write ? 'Limited edits' : 'Read only'} · Expires{' '}
                {new Date(g.expires).toLocaleDateString()}
              </small>
            </div>
            <button disabled={changing} className="btn danger" onClick={() => revoke(g)}>
              Disconnect
            </button>
            {g.write && (
              <ScheduleControl
                value={g.schedule}
                disabled={changing}
                change={(v) => changeSchedule(g, v)}
              />
            )}
          </div>
        ))
      ) : (
        !error && <p>No assistants connected.</p>
      )}
    </Dialog>
  )
}
