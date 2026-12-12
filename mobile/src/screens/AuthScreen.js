import { useEffect, useState } from 'react'
import { Alert, KeyboardAvoidingView, Linking, Platform, ScrollView, View, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api } from '../api'
import { useAuth } from '../auth'
import { Button, Field, Text } from '../ui'
import { colors, space } from '../theme'

// modes: login | register | forgot | reset
export default function AuthScreen() {
  const insets = useSafeAreaInsets()
  const { login, register, forgotPassword, resetPassword } = useAuth()
  const [mode, setMode] = useState('register')
  const [form, setForm] = useState({ businessName: '', email: '', password: '', code: '', newPassword: '' })
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [loading, setLoading] = useState(false)

  const [operatorWhatsapp, setOperatorWhatsapp] = useState('')

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  const go = (m) => { setMode(m); setError(null); setNotice(null) }

  // Reset emails don't always arrive (spam folders, or a sender not yet set up),
  // so the reset screens also offer a human route: EarnOnCampus can send a code
  // on WhatsApp after checking it's really you.
  const needsHelp = mode === 'forgot' || mode === 'reset'
  useEffect(() => {
    if (!needsHelp || operatorWhatsapp) return
    api('/info').then((i) => setOperatorWhatsapp(i.operatorWhatsapp || '')).catch(() => {})
  }, [needsHelp, operatorWhatsapp])

  const askForCode = () => {
    const msg = `Hi, I can't get the password reset email for my EarnOnCampus shop.${form.email.trim() ? `\nMy account email: ${form.email.trim()}` : ''}`
    Linking.openURL(`https://wa.me/${operatorWhatsapp}?text=${encodeURIComponent(msg)}`)
      .catch(() => Alert.alert('WhatsApp not available', `Message +${operatorWhatsapp} on WhatsApp for a reset code.`))
  }

  const submit = async () => {
    setError(null); setNotice(null); setLoading(true)
    try {
      if (mode === 'register') await register(form.businessName.trim(), form.email.trim(), form.password)
      else if (mode === 'login') await login(form.email.trim(), form.password)
      else if (mode === 'forgot') {
        await forgotPassword(form.email.trim())
        setNotice('If that email has an account, a 6-digit reset code has been sent. Enter it below.')
        setMode('reset')
      }
      else if (mode === 'reset') await resetPassword(form.email.trim(), form.code.trim(), form.newPassword)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  const titles = {
    register: 'Start selling.',
    login: 'Welcome back.',
    forgot: 'Reset your password.',
    reset: 'Enter your code.',
  }
  const subtitles = {
    register: 'Create your shop in a minute. Customers order and pay you with EcoCash.',
    login: 'Log in to manage your shop.',
    forgot: 'Enter your email and we’ll send you a 6-digit reset code.',
    reset: 'Check your email for the code, then choose a new password.',
  }
  const cta = { register: 'Create my shop', login: 'Log in', forgot: 'Send code', reset: 'Reset password' }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={[styles.wrap, { paddingTop: insets.top + space.xxl }]} keyboardShouldPersistTaps="handled">
        <Text variant="label" style={{ color: colors.muted }}>EarnOnCampus</Text>
        <Text variant="title" style={{ marginTop: space.sm }}>{titles[mode]}</Text>
        <Text variant="body" style={{ marginTop: space.sm }}>{subtitles[mode]}</Text>

        <View style={{ height: space.xxl }} />

        {mode === 'register' && (
          <Field label="Business name" value={form.businessName} onChangeText={set('businessName')} placeholder="e.g. Tariro's Snacks" />
        )}
        {(mode === 'register' || mode === 'login' || mode === 'forgot') && (
          <Field label="Email" value={form.email} onChangeText={set('email')} placeholder="you@email.com" autoCapitalize="none" keyboardType="email-address" />
        )}
        {(mode === 'register' || mode === 'login') && (
          <Field label="Password" value={form.password} onChangeText={set('password')} placeholder="At least 6 characters" secureTextEntry />
        )}
        {mode === 'reset' && (
          <>
            <Field label="Email" value={form.email} onChangeText={set('email')} placeholder="you@email.com" autoCapitalize="none" keyboardType="email-address" />
            <Field label="6-digit code" value={form.code} onChangeText={set('code')} placeholder="123456" keyboardType="number-pad" maxLength={6} />
            <Field label="New password" value={form.newPassword} onChangeText={set('newPassword')} placeholder="At least 6 characters" secureTextEntry />
          </>
        )}

        {notice ? <Text variant="caption" color={colors.success} style={{ marginBottom: space.md, lineHeight: 19 }}>{notice}</Text> : null}
        {error ? <Text variant="caption" color={colors.danger} style={{ marginBottom: space.md }}>{error}</Text> : null}

        <Button title={cta[mode]} loading={loading} onPress={submit} style={{ marginTop: space.sm }} />

        {mode === 'login' && <Link onPress={() => go('forgot')}>Forgot password?</Link>}
        {mode === 'forgot' && <Link onPress={() => go('reset')}>I already have a code</Link>}
        {mode === 'reset' && <Link onPress={() => go('forgot')}>Didn’t get a code? Send again</Link>}
        {needsHelp && operatorWhatsapp ? (
          <Link onPress={askForCode}>No email? Ask us on WhatsApp</Link>
        ) : null}
        {(mode === 'forgot' || mode === 'reset') && <Link onPress={() => go('login')}>← Back to log in</Link>}
        {(mode === 'register' || mode === 'login') && (
          <Link onPress={() => go(mode === 'register' ? 'login' : 'register')}>
            {mode === 'register' ? 'Already have a shop? Log in' : 'New here? Create a shop'}
          </Link>
        )}

        {mode === 'register' && (
          <Text variant="caption" center style={{ marginTop: space.xl }}>Free for your first 14 days — no card needed.</Text>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

function Link({ onPress, children }) {
  return <Text variant="bodyStrong" onPress={onPress} color={colors.accent} center style={{ marginTop: space.lg }}>{children}</Text>
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: space.xl, paddingTop: space.huge, paddingBottom: space.xxl },
})
