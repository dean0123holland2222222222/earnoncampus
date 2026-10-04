import { useState } from 'react'
import { ActivityIndicator, Pressable, Text as RNText, TextInput, View, StyleSheet } from 'react-native'
import { colors, type, space, radius, hairline } from './theme'

// ── Text ─────────────────────────────────────────────────────────────────────
// Typographic component. `variant` selects a token from the type scale.
export function Text({ variant = 'body', color, center, style, children, ...props }) {
  const base = type[variant] || type.body
  return (
    <RNText style={[base, color && { color }, center && { textAlign: 'center' }, style]} {...props}>
      {children}
    </RNText>
  )
}

// ── Button ───────────────────────────────────────────────────────────────────
const VARIANTS = {
  primary: { bg: colors.ink, fg: colors.onInk, border: 'transparent' },
  accent:  { bg: colors.accent, fg: colors.onInk, border: 'transparent' },
  success: { bg: colors.success, fg: colors.onInk, border: 'transparent' },
  quiet:   { bg: 'transparent', fg: colors.ink, border: colors.ink },   // hairline outline
  danger:  { bg: colors.danger, fg: colors.onInk, border: 'transparent' },
  ghost:   { bg: 'transparent', fg: colors.accent, border: 'transparent' }, // text-only
}

export function Button({ title, onPress, loading, disabled, variant = 'primary', style, textStyle }) {
  const v = VARIANTS[variant] || VARIANTS.primary
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: v.bg, borderColor: v.border, borderWidth: v.border === 'transparent' ? 0 : 1 },
        (pressed || disabled) && { opacity: 0.55 },
        style,
      ]}
    >
      {loading
        ? <ActivityIndicator color={v.fg} />
        : <Text variant="button" style={[{ color: v.fg }, textStyle]}>{title}</Text>}
    </Pressable>
  )
}

// ── Field (hairline underline input) ───────────────────────────────────────────
export function Field({ label, style, onFocus, onBlur, ...props }) {
  const [focused, setFocused] = useState(false)
  return (
    <View style={{ marginBottom: space.lg }}>
      {label ? <Text variant="label" style={{ marginBottom: space.sm }}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={colors.muted}
        selectionColor={colors.accent}
        onFocus={(e) => { setFocused(true); onFocus?.(e) }}
        onBlur={(e) => { setFocused(false); onBlur?.(e) }}
        style={[styles.input, { borderBottomColor: focused ? colors.ink : colors.hairline }, style]}
        {...props}
      />
    </View>
  )
}

// ── Layout helpers ──────────────────────────────────────────────────────────
export function Section({ title, children, style }) {
  return (
    <View style={[{ marginBottom: space.xl }, style]}>
      {title ? <Text variant="label" style={{ marginBottom: space.md }}>{title}</Text> : null}
      {children}
    </View>
  )
}

export function Divider({ style }) {
  return <View style={[styles.divider, style]} />
}

// ── Card ─── a light surface used sparingly (Dashboard lists, plan panel) ──────
export function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>
}

const styles = StyleSheet.create({
  btn: { height: 52, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg, flexDirection: 'row' },
  input: {
    fontFamily: 'Inter_400Regular',
    fontSize: 16,
    color: colors.ink,
    paddingVertical: space.sm,
    paddingHorizontal: 0,
    borderBottomWidth: 1,
  },
  divider: { height: hairline.width, backgroundColor: colors.hairline },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: hairline.width, borderColor: colors.hairline, padding: space.lg },
})
