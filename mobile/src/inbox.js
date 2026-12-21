import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { api } from './api'
import { useAuth } from './auth'

// The unread count on the Inbox tab. There are no push notifications yet, so
// the app asks the server every half minute while it's open, and straight away
// when it comes back to the foreground. Screens that already have the number
// (the inbox list) hand it over with setUnread instead of asking again.
const POLL_MS = 30000
const InboxContext = createContext({ unread: 0, refresh: () => {}, setUnread: () => {} })

export function InboxProvider({ children }) {
  const { seller } = useAuth()
  const accountId = seller?.id || null
  const [unread, setUnread] = useState(0)
  const busy = useRef(false)

  const refresh = useCallback(async () => {
    if (!accountId || busy.current) return
    busy.current = true
    try {
      const { unread } = await api('/me/conversations/unread', { auth: true })
      setUnread(unread)
    } catch { /* offline or asleep: try again next time */ } finally { busy.current = false }
  }, [accountId])

  useEffect(() => {
    setUnread(0)
    if (!accountId) return undefined
    refresh()
    let timer = setInterval(refresh, POLL_MS)
    const sub = AppState.addEventListener('change', (state) => {
      clearInterval(timer)
      if (state === 'active') { refresh(); timer = setInterval(refresh, POLL_MS) }
    })
    return () => { clearInterval(timer); sub.remove() }
  }, [accountId, refresh])

  return <InboxContext.Provider value={{ unread, refresh, setUnread }}>{children}</InboxContext.Provider>
}

export const useInbox = () => useContext(InboxContext)

// "14:05" today, "Yesterday", "Tue" this week, else "3 Dec".
export function shortWhen(t) {
  if (!t) return ''
  const d = new Date(t)
  const now = new Date()
  const days = Math.floor((new Date(now.toDateString()) - new Date(d.toDateString())) / 86400000)
  if (days <= 0) return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  if (days === 1) return 'Yesterday'
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: 'short' })
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}
