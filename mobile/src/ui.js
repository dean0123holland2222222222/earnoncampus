import { useEffect, useState } from 'react'
import { ActivityIndicator, Keyboard, Pressable, Text as RNText, TextInput, View, StyleSheet } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { PressScale } from './motion'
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
  amber:   { bg: colors.amber, fg: colors.ink, border: 'transparent' },  // Add to cart
  buy:     { bg: colors.buy, fg: colors.ink, border: 'transparent' },    // Buy now / Place order
  plain:   { bg: '#FFFFFF', fg: colors.ink, border: colors.rule },
  accent:  { bg: colors.accent, fg: colors.onInk, border: 'transparent' },
  success: { bg: colors.success, fg: colors.onInk, border: 'transparent' },
  quiet:   { bg: 'transparent', fg: colors.ink, border: colors.ink },   // hairline outline
  danger:  { bg: colors.danger, fg: colors.onInk, border: 'transparent' },
  ghost:   { bg: 'transparent', fg: colors.accent, border: 'transparent' }, // text-only
}

export function Button({ title, onPress, loading, disabled, variant = 'primary', style, textStyle }) {
  const v = VARIANTS[variant] || VARIANTS.primary
  return (
    <PressScale
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      style={[
        styles.btn,
        { backgroundColor: v.bg, borderColor: v.border, borderWidth: v.border === 'transparent' ? 0 : 1 },
        disabled && { opacity: 0.55 },
        style,
      ]}
    >
      {loading
        ? <ActivityIndicator color={v.fg} />
        : <Text variant="button" style={[{ color: v.fg }, textStyle]}>{title}</Text>}
    </PressScale>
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

// ── Sheet header ── the dark band on top of a full-screen sheet ──────────────
export function SheetHeader({ title, subtitle, onClose }) {
  const insets = useSafeAreaInsets()
  return (
    <View style={[styles.sheetHead, { paddingTop: insets.top + space.md }]}>
      <View style={{ flex: 1, marginRight: space.md }}>
        <RNText style={styles.sheetTitle} numberOfLines={1}>{title}</RNText>
        {subtitle ? <RNText style={styles.sheetSub} numberOfLines={1}>{subtitle}</RNText> : null}
      </View>
      <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close"><RNText style={styles.sheetClose}>✕</RNText></Pressable>
    </View>
  )
}

// Is the keyboard up? Then the space kept for the phone's own bottom bar can go.
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setOpen(true))
    const hide = Keyboard.addListener('keyboardDidHide', () => setOpen(false))
    return () => { show.remove(); hide.remove() }
  }, [])
  return open
}

// ── Price ── store-style: small "$" and cents, big whole dollars ─────────────
export function Price({ value, from, size = 20, color = colors.ink }) {
  const [whole, cents] = Number(value || 0).toFixed(2).split('.')
  const small = Math.round(size * 0.52)
  const sup = { fontFamily: 'Inter_500Medium', fontSize: small, lineHeight: small + 2, color, includeFontPadding: false, marginTop: Math.round(size * 0.06) }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start' }} accessible accessibilityLabel={`${from ? 'from ' : ''}$${whole}.${cents}`}>
      {from ? <RNText style={[sup, { fontFamily: 'Inter_400Regular', color: colors.muted, marginTop: Math.round(size * 0.4), marginRight: 3 }]}>from</RNText> : null}
      <RNText style={sup}>$</RNText>
      <RNText style={{ fontFamily: 'Inter_600SemiBold', fontSize: size, lineHeight: Math.round(size * 1.15), color, includeFontPadding: false }}>{whole}</RNText>
      <RNText style={sup}>{cents}</RNText>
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
  sheetHead: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingBottom: space.md, backgroundColor: colors.head },
  sheetTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 18, lineHeight: 24, color: colors.onHead },
  sheetSub: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18, color: '#CFC7C0' },
  sheetClose: { fontSize: 18, color: colors.onHead },
  divider: { height: hairline.width, backgroundColor: colors.hairline },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: hairline.width, borderColor: colors.hairline, padding: space.lg },
})
