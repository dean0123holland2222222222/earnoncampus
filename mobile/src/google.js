import { useEffect, useState } from 'react'
import * as Linking from 'expo-linking'
import * as WebBrowser from 'expo-web-browser'
import { api } from './api'

// Whether the server has Google sign-in set up (GOOGLE_CLIENT_ID and
// GOOGLE_CLIENT_SECRET on Render). Until it does, the button stays hidden.
// Remembered for the rest of the session once known.
let enabled = false
export function useGoogleSignIn() {
  const [on, setOn] = useState(enabled)
  useEffect(() => {
    if (enabled) return
    let gone = false
    api('/info').then((i) => {
      enabled = i.googleSignIn === true
      if (!gone) setOn(enabled)
    }).catch(() => {})
    return () => { gone = true }
  }, [])
  return on
}

// "Continue with Google" (server/google.js has the whole flow). The app opens
// Google's page in a secure browser tab; the server does the Google side and
// then sends the tab back here. The session token is then fetched with the
// one-time secret this phone kept, so it never passes through the browser.
//
// Returns { token, seller, created, linked }, or null when the person closed
// the tab or cancelled on Google's page (not an error: just stay put).
export async function signInWithGoogle() {
  // earnoncampus://google in the Play build, exp://<PC>:8081/--/google in Expo Go.
  const returnTo = Linking.createURL('google')
  const { url, attempt, secret } = await api('/auth/google/start', { method: 'POST', body: { returnTo } })

  try {
    await WebBrowser.openAuthSessionAsync(url, returnTo)
  } catch {
    throw new Error('Couldn’t open Google sign-in on this phone. Use your email instead.')
  }

  // Ask the server whatever the tab reported. If the jump back into the app
  // didn't happen and they closed the tab themselves, Google may still have
  // signed them in, and this picks that up.
  try {
    return await api('/auth/google/finish', { method: 'POST', body: { attempt, secret } })
  } catch (e) {
    if (e.status === 409 || e.data?.cancelled) return null
    throw e
  }
}
