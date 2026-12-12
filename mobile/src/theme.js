import { StyleSheet } from 'react-native'
import { Fraunces_500Medium, Fraunces_600SemiBold } from '@expo-google-fonts/fraunces'
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter'

// ─────────────────────────────────────────────────────────────────────────────
//  EarnOnCampus — design tokens
//  Ink-on-paper minimalism: a warm serif for display, Inter for everything else,
//  a near-monochrome palette, hairline rules instead of cards, and one restrained
//  accent used sparingly. Every screen styles from these tokens — no magic numbers.
// ─────────────────────────────────────────────────────────────────────────────

// Font assets → passed to useFonts() in App.js. The map keys double as the
// fontFamily strings referenced in `type` below.
export const fontAssets = {
  Fraunces_500Medium,
  Fraunces_600SemiBold,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
}

const FONT = {
  serifMedium: 'Fraunces_500Medium',
  serif: 'Fraunces_600SemiBold',
  sans: 'Inter_400Regular',
  sansMedium: 'Inter_500Medium',
  sansSemibold: 'Inter_600SemiBold',
  sansBold: 'Inter_700Bold',
}

// Ink-on-paper. Warm near-black text on warm off-white; greys for hierarchy;
// a single burnt-orange accent used only for emphasis (active states, key CTAs).
export const colors = {
  bg: '#FAFAF9',       // paper
  surface: '#FFFFFF',  // used sparingly (modals, inputs on paper)
  ink: '#1A1613',      // near-black, warm — primary text & fills
  inkSoft: '#57534E',  // secondary text
  muted: '#6B6560',    // tertiary text / captions / placeholders (AA on bg; the
                       // old #A8A29E was ~2.2:1 and vanished in Zim daylight)
  hairline: '#E7E4E0', // thin rules & dividers
  accent: '#C2410C',   // burnt orange — used sparingly
  accentWash: '#F7EDE7',// faint accent tint for rare fills
  success: '#15803D',
  danger: '#B91C1C',
  onInk: '#FAFAF9',    // text/icon on an ink fill

  // Buyer-side store look (marketplace, product, shop, cart): a dark header
  // band with a big search bar, white product cards on a warm grey page, and
  // amber/orange buy buttons. The seller dashboard keeps the paper look above.
  page: '#EAE7E3',     // grey page behind white cards
  head: '#1A1613',     // header band
  head2: '#2D2622',    // category strip
  strip: '#3A322D',    // info strip under the categories
  onHead: '#FAFAF9',
  amber: '#F5BD3A',    // "Add to cart"
  buy: '#EE8A2B',      // "Buy now" / "Place order"
  link: '#8A3A0E',     // in-card links ("Sold by …")
  wash: '#F4EFEA',     // empty image tiles
  rule: '#DDD8D2',
}

// 4-based spacing scale. Reach for these, never raw numbers.
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48, huge: 64 }

export const radius = { xs: 6, sm: 10, md: 14, lg: 20, pill: 999 }

export const hairline = { width: StyleSheet.hairlineWidth, color: colors.hairline }

// Motion timings (ms) for transitions / LayoutAnimation / Animated.
export const motion = { fast: 130, base: 220, slow: 340 }

// Type scale. Each entry is a ready-to-spread text style.
// Display/headings = serif; body/labels = Inter. Tracked-out caps = editorial labels.
export const type = {
  display:  { fontFamily: FONT.serif,        fontSize: 40, lineHeight: 44, letterSpacing: -0.6, color: colors.ink },
  title:    { fontFamily: FONT.serif,        fontSize: 30, lineHeight: 36, letterSpacing: -0.4, color: colors.ink },
  heading:  { fontFamily: FONT.serif,        fontSize: 21, lineHeight: 27, letterSpacing: -0.2, color: colors.ink },
  serifSm:  { fontFamily: FONT.serifMedium,  fontSize: 17, lineHeight: 24, letterSpacing: -0.1, color: colors.ink },

  bodyLg:   { fontFamily: FONT.sans,         fontSize: 17, lineHeight: 26, color: colors.inkSoft },
  body:     { fontFamily: FONT.sans,         fontSize: 15, lineHeight: 23, color: colors.inkSoft },
  bodyStrong:{ fontFamily: FONT.sansMedium,  fontSize: 15, lineHeight: 22, color: colors.ink },
  caption:  { fontFamily: FONT.sans,         fontSize: 13, lineHeight: 19, color: colors.muted },

  // Tracked-out uppercase — eyebrows, section labels, category tags.
  label:    { fontFamily: FONT.sansSemibold, fontSize: 11, lineHeight: 14, letterSpacing: 1.2, textTransform: 'uppercase', color: colors.muted },
  button:   { fontFamily: FONT.sansSemibold, fontSize: 15, letterSpacing: 0.2 },
  price:    { fontFamily: FONT.serifMedium,  fontSize: 17, letterSpacing: -0.2, color: colors.ink },
}
