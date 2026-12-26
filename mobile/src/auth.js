import { createContext, useContext, useEffect, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { api, setAuthToken } from './api'
import { signInWithGoogle } from './google'

const TOKEN_KEY = 'tenga_token'
const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [seller, setSeller] = useState(null)
  const [loading, setLoading] = useState(true)

  // Restore a saved session on launch.
  useEffect(() => {
    (async () => {
      try {
        const token = await AsyncStorage.getItem(TOKEN_KEY)
        if (token) {
          setAuthToken(token)
          const { seller } = await api('/me', { auth: true })
          setSeller(seller)
        }
      } catch (err) {
        // Only sign out when the server actually rejected the session. A
        // timeout on a weak campus signal must never throw away a seller's
        // login — they'd be stranded on the register screen.
        if (err?.status === 401 || err?.status === 403) {
          await AsyncStorage.removeItem(TOKEN_KEY)
          setAuthToken(null)
        }
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  async function persist(token, seller) {
    await AsyncStorage.setItem(TOKEN_KEY, token)
    setAuthToken(token)
    setSeller(seller)
  }

  async function login(email, password) {
    const { token, seller } = await api('/auth/login', { method: 'POST', body: { email, password } })
    await persist(token, seller)
  }

  // One account for buying and selling: sign up with your own name; a shop is
  // a separate step (createShop) on the "Start selling" page.
  async function register(name, email, password) {
    const { token, seller } = await api('/auth/register', { method: 'POST', body: { name, email, password } })
    await persist(token, seller)
  }

  // rules: the RULES_VERSION the seller agreed to by opening the shop.
  async function createShop(businessName, rules) {
    const { seller } = await api('/me/shop', { method: 'POST', auth: true, body: { businessName, rules } })
    setSeller(seller)
  }

  async function updateMe(fields) {
    const { seller } = await api('/me', { method: 'PUT', auth: true, body: fields })
    setSeller(seller)
  }

  async function logout() {
    await AsyncStorage.removeItem(TOKEN_KEY)
    setAuthToken(null)
    setSeller(null)
  }

  // "Continue with Google". Resolves to null if they backed out; otherwise to
  // { created, linked } so the screen can say what happened.
  async function googleLogin() {
    const r = await signInWithGoogle()
    if (!r) return null
    await persist(r.token, r.seller)
    return { created: Boolean(r.created), linked: Boolean(r.linked) }
  }

  // Request a reset code (no session needed).
  async function forgotPassword(email) {
    return api('/auth/forgot-password', { method: 'POST', body: { email } })
  }

  // Submit code + new password; on success the server logs us straight in.
  async function resetPassword(email, code, newPassword) {
    const { token, seller } = await api('/auth/reset-password', { method: 'POST', body: { email, code, newPassword } })
    await persist(token, seller)
  }

  async function refresh() {
    try {
      const { seller } = await api('/me', { auth: true })
      setSeller(seller)
    } catch { /* ignore */ }
  }

  return (
    <AuthContext.Provider value={{ seller, loading, login, register, createShop, updateMe, logout, refresh, setSeller, forgotPassword, resetPassword, googleLogin }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
