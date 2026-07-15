import { useState } from 'react'
import { KeyboardAvoidingView, Platform, ScrollView, Text, View, StyleSheet } from 'react-native'
import { useAuth } from '../auth'
import { Button, Field } from '../ui'
import { colors } from '../theme'

// modes: login | register | forgot | reset
export default function AuthScreen() {
  const { login, register, forgotPassword, resetPassword } = useAuth()
  const [mode, setMode] = useState('register')
  const [form, setForm] = useState({ businessName: '', email: '', password: '', code: '', newPassword: '' })
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [loading, setLoading] = useState(false)

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  const go = (m) => { setMode(m); setError(null); setNotice(null) }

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
    register: 'Start selling on EarnOnCampus',
    login: 'Welcome back',
    forgot: 'Reset your password',
    reset: 'Enter your code',
  }
  const subtitles = {
    register: 'Create your shop in a minute. Customers order and pay you with EcoCash.',
    login: 'Log in to manage your shop.',
    forgot: 'Enter your email and we’ll send you a 6-digit reset code.',
    reset: 'Check your email for the code, then choose a new password.',
  }
  const cta = {
    register: 'Create my shop', login: 'Log in', forgot: 'Send code', reset: 'Reset password',
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={styles.wrap}>
        <Text style={styles.h1}>{titles[mode]}</Text>
        <Text style={styles.sub}>{subtitles[mode]}</Text>

        <View style={{ height: 24 }} />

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
            <Field label="6-digit code" value={form.code} onChangeText={set('code')} placeholder="123456" keyboardType="number-pad" maxLength={6} />
            <Field label="New password" value={form.newPassword} onChangeText={set('newPassword')} placeholder="At least 6 characters" secureTextEntry />
          </>
        )}

        {notice ? <Text style={styles.notice}>{notice}</Text> : null}
        {error ? <Text style={styles.err}>{error}</Text> : null}

        <Button title={cta[mode]} loading={loading} onPress={submit} style={{ marginTop: 8 }} />

        {/* secondary links */}
        {mode === 'login' && (
          <Text style={styles.link} onPress={() => go('forgot')}>Forgot password?</Text>
        )}
        {mode === 'reset' && (
          <Text style={styles.link} onPress={() => go('forgot')}>Didn’t get a code? Send again</Text>
        )}
        {(mode === 'forgot' || mode === 'reset') && (
          <Text style={styles.link} onPress={() => go('login')}>← Back to log in</Text>
        )}
        {(mode === 'register' || mode === 'login') && (
          <Text style={styles.switch} onPress={() => go(mode === 'register' ? 'login' : 'register')}>
            {mode === 'register' ? 'Already have a shop? Log in' : 'New here? Create a shop'}
          </Text>
        )}

        {mode === 'register' && (
          <Text style={styles.trial}>✨ Free for your first 14 days — no card needed.</Text>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  wrap: { padding: 24, paddingTop: 48 },
  h1: { fontSize: 30, fontWeight: '800', color: colors.heading },
  sub: { color: colors.muted, marginTop: 8, fontSize: 15, lineHeight: 21 },
  err: { color: colors.danger, marginVertical: 10 },
  notice: { color: colors.green, marginVertical: 10, lineHeight: 20 },
  link: { color: colors.primary, textAlign: 'center', marginTop: 16, fontWeight: '600' },
  switch: { color: colors.primary, textAlign: 'center', marginTop: 20, fontWeight: '600' },
  trial: { color: colors.muted, textAlign: 'center', marginTop: 24, fontSize: 13 },
})
