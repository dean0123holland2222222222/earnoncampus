import { ActivityIndicator, Pressable, Text, TextInput, View, StyleSheet } from 'react-native'
import { colors, radius } from './theme'

export function Button({ title, onPress, loading, disabled, variant = 'primary', style }) {
  const bg = variant === 'primary' ? colors.primary
    : variant === 'dark' ? colors.heading
    : variant === 'green' ? colors.green
    : 'transparent'
  const isOutline = variant === 'outline'
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: isOutline ? 'transparent' : bg, borderWidth: isOutline ? 1 : 0, borderColor: colors.border, opacity: pressed || disabled ? 0.7 : 1 },
        style,
      ]}
    >
      {loading
        ? <ActivityIndicator color={isOutline ? colors.text : '#fff'} />
        : <Text style={[styles.btnText, { color: isOutline ? colors.text : '#fff' }]}>{title}</Text>}
    </Pressable>
  )
}

export function Field({ label, ...props }) {
  return (
    <View style={{ marginBottom: 12 }}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={colors.muted}
        style={styles.input}
        {...props}
      />
    </View>
  )
}

export function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>
}

export function Pill({ children }) {
  return (
    <View style={styles.pill}>
      <Text style={{ color: colors.primaryDark, fontSize: 12, fontWeight: '600' }}>{children}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  btn: { height: 50, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  btnText: { fontSize: 16, fontWeight: '600' },
  label: { color: colors.muted, fontSize: 13, marginBottom: 6 },
  input: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.text },
  card: { backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: 16 },
  pill: { backgroundColor: colors.accentSoft, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill },
})
