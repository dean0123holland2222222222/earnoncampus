import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AccessibilityInfo, Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { colors, motion } from './theme'
import { photoUrl } from './config'

// ─────────────────────────────────────────────────────────────────────────────
//  Motion. A few small pieces, used the same way everywhere:
//    PressScale  a button or card that gives a little under your finger
//    Appear      fade and rise, once, when something first shows up
//    Bump        a quick pop when a number changes
//    Pulse       the "still loading" breathing of placeholder cards
//    FlyProvider the item flying into the cart when you add it
//  Only transform and opacity move, on the native driver, so cheap phones keep
//  up. Everything here goes still when the phone is set to reduce motion.
// ─────────────────────────────────────────────────────────────────────────────

export const easeOut = Easing.bezier(0.22, 1, 0.36, 1)
const native = { useNativeDriver: true }

// ── Reduced motion (Settings → Accessibility on the phone) ──────────────────
let reduced = false
const watchers = new Set()
const setReduced = (on) => { if (Boolean(on) !== reduced) { reduced = Boolean(on); watchers.forEach((w) => w()) } }
AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => {})
AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced)
const watch = (w) => { watchers.add(w); return () => watchers.delete(w) }
export const useReducedMotion = () => useSyncExternalStore(watch, () => reduced, () => false)

// ── PressScale ──────────────────────────────────────────────────────────────
const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

export function PressScale({ to = 0.96, dim = 0.88, style, disabled, onPressIn, onPressOut, children, ...props }) {
  const scale = useRef(new Animated.Value(1)).current
  const opacity = useRef(new Animated.Value(1)).current
  const press = (down) => {
    Animated.timing(opacity, { toValue: down ? dim : 1, duration: motion.fast, easing: easeOut, ...native }).start()
    if (reduced) return
    Animated.spring(scale, { toValue: down ? to : 1, speed: down ? 50 : 24, bounciness: down ? 0 : 8, ...native }).start()
  }
  return (
    <AnimatedPressable
      {...props}
      disabled={disabled}
      onPressIn={(e) => { press(true); onPressIn?.(e) }}
      onPressOut={(e) => { press(false); onPressOut?.(e) }}
      // A disabled button keeps whatever opacity its own style gives it.
      style={[style, { transform: [{ scale }] }, disabled ? null : { opacity }]}
    >
      {children}
    </AnimatedPressable>
  )
}

// ── Appear ──────────────────────────────────────────────────────────────────
// `play` is only read on the first render: cards that scroll into view later
// pass false and are simply there.
export function Appear({ play = true, delay = 0, from = 12, duration = motion.slow, style, children }) {
  const v = useRef(null)
  if (!v.current) v.current = new Animated.Value(play && !reduced ? 0 : 1)
  useEffect(() => {
    if (!play || reduced) return undefined
    const run = Animated.timing(v.current, { toValue: 1, duration, delay, easing: easeOut, ...native })
    run.start()
    return () => run.stop()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Animated.View style={[style, { opacity: v.current, transform: [{ translateY: v.current.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) }] }]}>
      {children}
    </Animated.View>
  )
}

// ── Bump ────────────────────────────────────────────────────────────────────
export function useBump(from = 1.3) {
  const scale = useRef(new Animated.Value(1)).current
  const bump = useCallback(() => {
    if (reduced) return
    scale.setValue(from)
    Animated.spring(scale, { toValue: 1, speed: 16, bounciness: 12, ...native }).start()
  }, [scale, from])
  return [scale, bump]
}

export function Bump({ value, from = 1.25, style, children }) {
  const [scale, bump] = useBump(from)
  const last = useRef(value)
  useEffect(() => {
    if (last.current === value) return
    last.current = value
    bump()
  }, [value, bump])
  return <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
}

// ── Pulse ───────────────────────────────────────────────────────────────────
export function Pulse({ style, children }) {
  const still = useReducedMotion()
  const v = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (still) { v.setValue(1); return undefined }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 0.5, duration: 800, easing: Easing.inOut(Easing.quad), ...native }),
      Animated.timing(v, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.quad), ...native }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [still, v])
  return <Animated.View style={[style, { opacity: v }]}>{children}</Animated.View>
}

// ── Fly to cart ─────────────────────────────────────────────────────────────
// Adding an item sends a small copy of it to the cart in the header, and the
// cart gives a bump when it lands: you see where the item went. The header of
// whichever screen is in front registers itself as the landing spot.
const FlyContext = createContext({ fly: () => false, setTarget: () => {} })
export const useFly = () => useContext(FlyContext)

const TILE = 76

export function FlyProvider({ children }) {
  const root = useRef(null)
  const target = useRef(null) // { ref, land }
  const [flights, setFlights] = useState([])
  const seq = useRef(0)

  const setTarget = useCallback((t) => { target.current = t }, [])

  // from: a ref to the photo or button it leaves from. Returns false when
  // nothing will fly, so the caller can say "Added" another way.
  const fly = useCallback((from, { image, emoji } = {}) => {
    const start = from?.current
    const end = target.current?.ref?.current
    if (reduced || !root.current || !start || !end) return false
    const land = target.current.land
    root.current.measureInWindow((rx, ry) => {
      start.measureInWindow((x, y, w, h) => {
        end.measureInWindow((tx, ty, tw, th) => {
          if (![rx, ry, x, y, w, h, tx, ty, tw, th].every(Number.isFinite) || !w || !tw) { land?.(); return }
          const flight = {
            id: ++seq.current, image, emoji, land,
            x0: x - rx + w / 2, y0: y - ry + h / 2,
            x1: tx - rx + tw / 2, y1: ty - ry + th / 2,
          }
          setFlights((list) => [...list.slice(-3), flight]) // quick tapping: a few at most
        })
      })
    })
    return true
  }, [])

  const done = useCallback((f) => {
    f.land?.()
    setFlights((list) => list.filter((x) => x.id !== f.id))
  }, [])

  const value = useMemo(() => ({ fly, setTarget }), [fly, setTarget])
  return (
    <FlyContext.Provider value={value}>
      <View ref={root} collapsable={false} style={{ flex: 1 }}>
        {children}
        {flights.length ? (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            {flights.map((f) => <Flight key={f.id} flight={f} onDone={done} />)}
          </View>
        ) : null}
      </View>
    </FlyContext.Provider>
  )
}

function Flight({ flight: f, onDone }) {
  const t = useRef(new Animated.Value(0)).current
  useEffect(() => {
    Animated.timing(t, { toValue: 1, duration: 520, easing: Easing.bezier(0.5, 0, 0.3, 1), ...native }).start(() => onDone(f))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Up first, then across: the two axes run at different rates, which bends
  // the path into an arc.
  const translateX = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [f.x0, f.x0 + (f.x1 - f.x0) * 0.35, f.x1] })
  const translateY = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [f.y0, f.y0 + (f.y1 - f.y0) * 0.68, f.y1] })
  const scale = t.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0.92, 1, 0.24] })
  const opacity = t.interpolate({ inputRange: [0, 0.1, 0.85, 1], outputRange: [0, 1, 1, 0.2] })
  return (
    <Animated.View style={[styles.tile, { opacity, transform: [{ translateX }, { translateY }, { scale }] }]}>
      {f.image ? <Image source={{ uri: photoUrl(f.image) }} style={StyleSheet.absoluteFill} resizeMode="cover" fadeDuration={0} /> : <Text style={{ fontSize: 38 }}>{f.emoji || '🛍️'}</Text>}
    </Animated.View>
  )
}

// The header's side of it: make `ref` the landing spot while this screen is in
// front, and call `land` when something arrives.
export function useFlyTarget(ref, land) {
  const { setTarget } = useFly()
  useFocusEffect(useCallback(() => { setTarget({ ref, land }) }, [setTarget, ref, land]))
}

const styles = StyleSheet.create({
  // Centred on its own top-left corner, so translate(x, y) puts its middle there.
  tile: {
    position: 'absolute', left: -TILE / 2, top: -TILE / 2, width: TILE, height: TILE, borderRadius: 16, overflow: 'hidden',
    backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.amber, alignItems: 'center', justifyContent: 'center',
  },
})
