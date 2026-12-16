import { useEffect, useRef, useState } from 'react'
import { createClient, type Session } from '@supabase/supabase-js'
import { Cloud } from 'lucide-react'
import { Dialog } from './forms'
import { validBoard, type Board } from './model'

const client = createClient(
  'https://irprpgjkgxmltyarwrjh.supabase.co',
  'sb_publishable_BDys8mLKgJ8QhXT57ndGpQ_Quus6ne6',
  {
    auth: {
      flowType: 'pkce',
      storageKey: 'slate-team-auth',
      storage: sessionStorage,
      detectSessionInUrl: false,
    },
  },
)
export type Team = { board: Board; person: string; revision: number }
export type CloudState = {
  team?: Team
  save: (b: Board) => void
  signOut: () => void
  loading: boolean
  message: string
  pending: boolean
  reload: () => void
}
export function useTeam(): CloudState {
  const [session, auth] = useState<Session | null>()
  const [team, update] = useState<Team>()
  const [message, warn] = useState('')
  const [pending, setPending] = useState(false)
  const [attempt, retry] = useState(0)
  const save = useRef<(board: Board) => void>(() => {})
  useEffect(() => {
    const { data } = client.auth.onAuthStateChange((_event, s) => auth(s))
    return () => data.subscription.unsubscribe()
  }, [])
  const user = session?.user.id
  useEffect(() => {
    let ended = false
    update(undefined)
    warn('')
    setPending(false)
    if (!user) return
    let current: Team | undefined,
      saving = false,
      failed = false,
      queued: Board | undefined
    async function refresh() {
      if (ended || saving || failed || document.hidden) return
      if (!navigator.onLine) {
        warn('Offline. Check your connection before editing.')
        return
      }
      const { data, error } = await client.rpc('slate_read')
      if (ended || saving || failed) return
      if (error) {
        warn('Team refresh failed. Check your connection.')
        return
      }
      if (!data) {
        current = undefined
        update(undefined)
        warn('This account does not have workspace access.')
        return
      }
      if (
        !validBoard(data.board) ||
        !data.board.people.some((p: { id: string }) => p.id === data.person)
      ) {
        warn('The team data needs review.')
        return
      }
      warn('')
      if (!current || data.revision > current.revision) {
        current = data as Team
        update(current)
      }
    }
    save.current = async (board) => {
      queued = board
      if (saving || failed || !current || ended) return
      saving = true
      setPending(true)
      while (queued && !ended) {
        const next = queued
        queued = undefined
        const rev: number = current.revision
        const { data, error } = await client.rpc('slate_save', { expected: rev, board: next })
        if (ended) return
        if (error) {
          failed = true
          warn(
            (error.code === '40001' ? 'Another edit arrived first.' : 'Save failed.') +
              ' Your changes are unsaved. Download a backup in Settings before reloading.',
          )
          break
        }
        current = { ...current, revision: data, board: next }
        warn('')
      }
      saving = false
      setPending(false)
      if (!failed) void refresh()
    }
    void refresh()
    const channel = client
      .channel('slate-changes')
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'slate_revision' },
        () => void refresh(),
      )
      .subscribe()
    const timer = setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    function protect(e: BeforeUnloadEvent) {
      if (saving || failed) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('beforeunload', protect)
    return () => {
      ended = true
      clearInterval(timer)
      void client.removeChannel(channel)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
      window.removeEventListener('beforeunload', protect)
    }
  }, [user, attempt])
  return {
    team,
    save: (b) => save.current(b),
    signOut: () => {
      void client.auth.signOut({ scope: 'local' })
    },
    loading: session === undefined || (!!user && !team),
    message,
    pending,
    reload: () => retry((a) => a + 1),
  }
}

export function Login({ close }: { close: () => void }) {
  const [first, setup] = useState(() => new URLSearchParams(location.search).has('activate'))
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, report] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Dialog title={first ? 'Activate team access' : 'Team sign in'} close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          report('')
          const credentials = { email: email.trim(), password }
          const { error } = first
            ? await client.auth.signUp({
                ...credentials,
                options: { emailRedirectTo: location.origin + location.pathname + '?team' },
              })
            : await client.auth.signInWithPassword(credentials)
          setBusy(false)
          if (error) {
            report(error.message)
            return
          }
          if (first) {
            report(
              'Open the verification link in your email. If it redirects to localhost, return here after confirming and sign in.',
            )
            setup(false)
          }
        }}
      >
        <div className="row">
          <Cloud size={17} />
          {first
            ? 'Create a Slate password for your approved email.'
            : 'Only approved work accounts can access the team.'}
        </div>
        <label>
          Work email
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Slate password
          <input
            type="password"
            autoComplete={first ? 'new-password' : 'current-password'}
            required
            minLength={first ? 12 : 1}
            placeholder={first ? 'At least 12 characters' : ''}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {message && <div role="status">{message}</div>}
        <button className="btn primary" disabled={busy}>
          {busy ? 'Connecting…' : first ? 'Send verification email' : 'Sign in'}
        </button>
        <button
          className="link"
          type="button"
          onClick={() => {
            setup(!first)
            report('')
          }}
        >
          {first ? 'Back to sign in' : 'First time? Activate access'}
        </button>
      </form>
    </Dialog>
  )
}

export async function integration<T>(
  op: 'list' | 'authorize' | 'activity' | 'revoke',
  args: Record<string, unknown> = {},
): Promise<T> {
  const { data, error } = await client.rpc('slate_integrations', { op, args })
  if (error || data === null)
    throw new Error('Could not reach the workspace. Check your connection and try again.')
  return data as T
}
