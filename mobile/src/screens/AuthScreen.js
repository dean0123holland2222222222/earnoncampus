import { useEffect, useState } from 'react'
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Linking, Pressable, ScrollView, View, StyleSheet } from 'react-native'
import { useNavigation } from '@react-navigation/native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { api } from '../api'
import { useAuth } from '../auth'
import { RULES_URL } from '../config'
import { useGoogleSignIn } from '../google'
import { PressScale } from '../motion'
import { planLine, usePlan } from '../plan'
import { Button, Field, Text } from '../ui'
import { colors, radius, space } from '../theme'

// One account for buying and selling. The same screen signs people in from the
// "Start selling" page, checkout and the You tab; only the wording changes.
// Signing up from the You tab also asks whether you're buying or selling too:
// sellers go straight on to register their shop, buyers never see that side.
//   intent:   'sell' | 'checkout' | 'account' | 'messages'
//   embedded: drawn under another header (a modal or the You tab), so no
//             status-bar padding of its own
// modes: login | register | forgot | reset
const COPY = {
  sell: {
    register: ['First, your account.', 'Then you’ll name your shop. Students and non-students are welcome.'],
    login: ['Welcome back.', 'Log in, then open your shop or carry on with the one you have.'],
  },
  checkout: {
    register: ['Almost there.', 'Create a free account to place your order. Your orders are saved, so you can always find them again.'],
    login: ['Welcome back.', 'Log in to place your order.'],
  },
  account: {
    register: ['Your account.', 'Sign up to keep track of everything you order on campus.'],
    login: ['Welcome back.', 'Log in to see your orders.'],
  },
  messages: {
    register: ['Message sellers.', 'Create a free account to ask sellers about anything they sell, right here in the app. Your phone number stays private.'],
    login: ['Welcome back.', 'Log in to see your messages.'],
  },
}

export default function AuthScreen({ intent = 'sell', embedded = false }) {
  const insets = useSafeAreaInsets()
  const { login, register, forgotPassword, resetPassword, googleLogin } = useAuth()
  const googleOn = useGoogleSignIn()
  const navigation = useNavigation()
  const plan = usePlan()
  const [mode, setMode] = useState(intent === 'account' ? 'login' : 'register')
  const [selling, setSelling] = useState(false) // only asked when intent is 'account'
  const [form, setForm] = useState({ name: '', email: '', password: '', code: '', newPassword: '' })
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState(null)
  const [loading, setLoading] = useState(false)
  const [googleBusy, setGoogleBusy] = useState(false)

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
    const msg = `Hi, I can't get the password reset email for my EarnOnCampus account.${form.email.trim() ? `\nMy account email: ${form.email.trim()}` : ''}`
    Linking.openURL(`https://wa.me/${operatorWhatsapp}?text=${encodeURIComponent(msg)}`)
      .catch(() => Alert.alert('WhatsApp not available', `Message +${operatorWhatsapp} on WhatsApp for a reset code.`))
  }

  const submit = async () => {
    setError(null); setNotice(null); setLoading(true)
    try {
      if (mode === 'register') {
        await register(form.name.trim(), form.email.trim(), form.password)
        if (intent === 'account' && selling) navigation.navigate('StartSelling')
      }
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

  // One tap for anyone with a Google account (most students have Gmail): no
  // password to make up, and no email code that might not arrive.
  const continueWithGoogle = async () => {
    setError(null); setNotice(null); setGoogleBusy(true)
    try {
      const r = await googleLogin()
      if (!r) return // closed the tab or cancelled: stay on this screen
      if (r.linked) {
        Alert.alert('You now sign in with Google', 'Your account is linked to Google, so your old password no longer works. To set a new one, tap “Forgot password?” on the log-in screen.')
      }
      if (intent === 'account' && mode === 'register' && selling) navigation.navigate('StartSelling')
    } catch (e) {
      setError(e.message)
    } finally {
      setGoogleBusy(false)
    }
  }
  const showGoogle = googleOn && (mode === 'login' || mode === 'register')

  const copy = COPY[intent] || COPY.sell
  const [title, subtitle] = {
    register: copy.register,
    login: copy.login,
    forgot: ['Reset your password.', 'Enter your email and we’ll send you a 6-digit reset code.'],
    reset: ['Enter your code.', 'Check your email for the code, then choose a new password.'],
  }[mode]
  const cta = { register: 'Create account', login: 'Log in', forgot: 'Send code', reset: 'Reset password' }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={[styles.wrap, { paddingTop: embedded ? space.xl : insets.top + space.xxl }]} keyboardShouldPersistTaps="handled">
        {embedded ? null : <Text variant="label" style={{ color: colors.muted }}>EarnOnCampus</Text>}
        <Text variant="title" style={{ marginTop: embedded ? 0 : space.sm }}>{title}</Text>
        <Text variant="body" style={{ marginTop: space.sm }}>{subtitle}</Text>

        {mode === 'register' && intent === 'account' ? (
          <View style={styles.roles} accessibilityRole="radiogroup">
            <Role on={!selling} onPress={() => setSelling(false)} title="Just buying" note="Order and message sellers" />
            <Role on={selling} onPress={() => setSelling(true)} title="Buying and selling" note="Open a shop too" />
          </View>
        ) : <View style={{ height: space.xxl }} />}

        {showGoogle ? (
          <>
            <PressScale
              onPress={continueWithGoogle}
              disabled={googleBusy || loading}
              style={styles.google}
              accessibilityRole="button"
              accessibilityLabel="Continue with Google"
            >
              {googleBusy
                ? <ActivityIndicator color={GOOGLE_INK} />
                : (
                  <>
                    <Image source={require('../../assets/google-g.png')} style={styles.gLogo} accessibilityIgnoresInvertColors />
                    <Text variant="button" style={{ color: GOOGLE_INK }}>Continue with Google</Text>
                  </>
                )}
            </PressScale>
            <Text variant="caption" center style={{ marginTop: space.sm }}>
              By continuing, you agree to the{' '}
              <Text variant="caption" color={colors.accent} accessibilityRole="link" onPress={() => Linking.openURL(RULES_URL).catch(() => Alert.alert('Could not open', RULES_URL))}>EarnOnCampus rules</Text>.
            </Text>
            <View style={styles.or}>
              <View style={styles.orRule} />
              <Text variant="caption" style={{ marginHorizontal: space.md }}>or use your email</Text>
              <View style={styles.orRule} />
            </View>
          </>
        ) : null}

        {mode === 'register' && (
          <Field label="Your name" value={form.name} onChangeText={set('name')} placeholder="e.g. Tariro Moyo" autoCapitalize="words" maxLength={80} />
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

        <Button title={cta[mode]} loading={loading} disabled={googleBusy} onPress={submit} style={{ marginTop: space.sm }} />
        {mode === 'register' ? (
          <Text variant="caption" center style={{ marginTop: space.md }}>
            By creating an account, you agree to the{' '}
            <Text variant="caption" color={colors.accent} accessibilityRole="link" onPress={() => Linking.openURL(RULES_URL).catch(() => Alert.alert('Could not open', RULES_URL))}>EarnOnCampus rules</Text>.
          </Text>
        ) : null}

        {mode === 'login' && <Link onPress={() => go('forgot')}>Forgot password?</Link>}
        {mode === 'forgot' && <Link onPress={() => go('reset')}>I already have a code</Link>}
        {mode === 'reset' && <Link onPress={() => go('forgot')}>Didn’t get a code? Send again</Link>}
        {needsHelp && operatorWhatsapp ? (
          <Link onPress={askForCode}>No email? Ask us on WhatsApp</Link>
        ) : null}
        {(mode === 'forgot' || mode === 'reset') && <Link onPress={() => go('login')}>← Back to log in</Link>}
        {(mode === 'register' || mode === 'login') && (
          <Link onPress={() => go(mode === 'register' ? 'login' : 'register')}>
            {mode === 'register' ? 'Already have an account? Log in' : 'New here? Create an account'}
          </Link>
        )}

        {mode === 'register' && (intent === 'sell' || (intent === 'account' && selling)) ? (
          <Text variant="caption" center style={{ marginTop: space.xl }}>A shop is {planLine(plan).replace(/^F/, 'f')} Buying is free.</Text>
        ) : mode === 'register' && intent === 'account' ? (
          <Text variant="caption" center style={{ marginTop: space.xl }}>Buying is free. You can start selling later from this tab.</Text>
        ) : null}
        {mode === 'login' && intent === 'account' ? (
          <Link onPress={() => navigation.navigate('StartSelling')}>Want to sell? Open a shop</Link>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

function Role({ on, onPress, title, note }) {
  return (
    <Pressable onPress={onPress} style={[styles.role, on && styles.roleOn]} accessibilityRole="radio" accessibilityState={{ selected: on }}>
      <Text variant="bodyStrong">{title}</Text>
      <Text variant="caption">{note}</Text>
    </Pressable>
  )
}

function Link({ onPress, children }) {
  return <Text variant="bodyStrong" onPress={onPress} color={colors.accent} center style={{ marginTop: space.lg }}>{children}</Text>
}

// Google's own button colours (white, grey outline, near-black text).
const GOOGLE_INK = '#1F1F1F'

const styles = StyleSheet.create({
  google: { height: 52, borderRadius: radius.sm, borderWidth: 1, borderColor: '#747775', backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md, paddingHorizontal: space.lg },
  gLogo: { width: 20, height: 20 },
  or: { flexDirection: 'row', alignItems: 'center', marginTop: space.xl, marginBottom: space.lg },
  orRule: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.rule },
  wrap: { paddingHorizontal: space.xl, paddingTop: space.huge, paddingBottom: space.xxl },
  roles: { flexDirection: 'row', gap: space.sm, marginVertical: space.xl },
  role: { flex: 1, borderWidth: 1, borderColor: colors.rule, borderRadius: radius.md, backgroundColor: colors.surface, padding: space.md },
  roleOn: { borderColor: colors.ink, backgroundColor: '#FFFCF5' },
})
