import { useEffect, useRef, useState } from 'react'
import { createClient, type Session } from '@supabase/supabase-js'
import { validBoard, type Board } from './model'

const client = createClient(
  'https://irprpgjkgxmltyarwrjh.supabase.co',
  'sb_publishable_BDys8mLKgJ8QhXT57ndGpQ_Quus6ne6',
  {
    db: { timeout: 15000 },
    global: {
      fetch: (url, options) => {
        if (!String(url).includes('/auth/v1/')) return fetch(url, options)
        const timeout = AbortSignal.timeout(15000)
        const signal = options?.signal ? AbortSignal.any([options.signal, timeout]) : timeout
        return fetch(url, { ...options, signal })
      },
    },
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
    const timer = setTimeout(() => warn('Session check timed out. Retry to reconnect.'), 18000)
    const { data } = client.auth.onAuthStateChange((_event, s) => {
      clearTimeout(timer)
      auth(s)
    })
    return () => {
      clearTimeout(timer)
      data.subscription.unsubscribe()
    }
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
    let reading = false
    async function refresh() {
      if (ended || saving || failed || reading || (current && document.hidden)) return
      if (!navigator.onLine) {
        warn('Offline. Check your connection before editing.')
        return
      }
      reading = true
      const { data, error } = await client.rpc('slate_read')
      reading = false
      if (ended || saving || failed) return
      if (error) {
        warn(
          current
            ? 'Team refresh failed. Check your connection.'
            : 'Signed in, but the workspace did not load. Check your connection and retry.',
        )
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
    document.addEventListener('visibilitychange', refresh)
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
      document.removeEventListener('visibilitychange', refresh)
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
    reload: () => {
      if (session === undefined) location.reload()
      else retry((a) => a + 1)
    },
  }
}

export function Login({ assistant, cancel }: { assistant?: string; cancel?: () => void }) {
  const [first, setup] = useState(
    () => !assistant && new URLSearchParams(location.search).has('activate'),
  )
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, report] = useState('')
  const [busy, setBusy] = useState(false)
  function switchMode(activate: boolean) {
    setup(activate)
    setPassword('')
    report('')
    history.replaceState(null, '', activate ? '?team&activate' : '?team')
  }
  return (
    <div className="consent-page">
      <section className="consent team-access">
        <img width="38" alt="Slate" src={import.meta.env.BASE_URL + 'slate.svg'} />
        <h2>
          {first
            ? 'Activate team access'
            : assistant
              ? 'Sign in to connect ' + assistant
              : 'Team sign in'}
        </h2>
        <p>
          {first
            ? 'Create a unique Slate password for your approved work email.'
            : 'Use your work email and the password you created for Slate.'}
          {assistant && ' You’ll review permissions before sharing anything with ' + assistant + '.'}
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (busy) return
            setBusy(true)
            try {
              report('')
              const credentials = { email: email.trim(), password }
              const { error } = first
                ? await client.auth.signUp({
                    ...credentials,
                    options: { emailRedirectTo: location.origin + location.pathname + '?team' },
                  })
                : await client.auth.signInWithPassword(credentials)
              if (error) {
                report(
                  error.status === 0 || error.name === 'AuthRetryableFetchError'
                    ? 'Could not reach Slate. Check your connection and try again.'
                    : error.code === 'invalid_credentials'
                      ? 'Check your work email and Slate password, then try again.'
                      : error.message,
                )
                return
              }
              if (first) {
                switchMode(false)
                report(
                  'Open the verification link in your email. If it redirects to localhost, return here after confirming and sign in.',
                )
              }
            } catch {
              report('Sign-in was interrupted. Check your connection and try again.')
            } finally {
              setBusy(false)
            }
          }}
        >
          <label>
            Work email
            <input
              type="email"
              autoComplete="username"
              name="email"
              autoFocus
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Slate password
            <input
              type="password"
              name="password"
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
          {!assistant && (
            <button disabled={busy} className="link" type="button" onClick={() => switchMode(!first)}>
              {first ? 'Back to sign in' : 'First time? Activate access'}
            </button>
          )}
          <button
            className="link"
            type="button"
            onClick={cancel ?? (() => location.replace(location.pathname))}
          >
            {assistant ? 'Cancel connection' : 'Return to local board'}
          </button>
        </form>
      </section>
    </div>
  )
}

export async function integration<T>(
  op: 'list' | 'authorize' | 'activity' | 'revoke' | 'set_schedule',
  args: Record<string, unknown> = {},
): Promise<T> {
  const { data, error } = await client.rpc('slate_integrations', { op, args })
  if (error || data === null)
    throw new Error('Could not reach the workspace. Check your connection and try again.')
  return data as T
}
