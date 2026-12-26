import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { StatusBar, setStatusBarStyle } from 'expo-status-bar'
import { NavigationContainer, DefaultTheme } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFonts } from 'expo-font'

import { AuthProvider, useAuth } from './src/auth'
import { CartProvider, useCart } from './src/cart'
import { InboxProvider, useInbox } from './src/inbox'
import { FlyProvider } from './src/motion'
import { colors, fontAssets } from './src/theme'
import MarketplaceScreen from './src/screens/MarketplaceScreen'
import StoreScreen from './src/screens/StoreScreen'
import ProductScreen from './src/screens/ProductScreen'
import CartScreen from './src/screens/CartScreen'
import YouScreen from './src/screens/YouScreen'
import SellScreen from './src/screens/SellScreen'
import StartSellingScreen from './src/screens/StartSellingScreen'
import InboxScreen from './src/screens/InboxScreen'
import ChatScreen from './src/screens/ChatScreen'

const Stack = createNativeStackNavigator()
const RootStack = createNativeStackNavigator()
const Tab = createMaterialTopTabNavigator()

const navTheme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: colors.page, primary: colors.accent, card: colors.bg, border: colors.hairline, text: colors.ink },
}

// Buyer screens draw their own dark header (search + cart), so the native
// header is off throughout.
function MarketplaceStack() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page } }}>
      <Stack.Screen name="Marketplace" component={MarketplaceScreen} />
      <Stack.Screen name="Store" component={StoreScreen} />
      <Stack.Screen name="Product" component={ProductScreen} />
    </Stack.Navigator>
  )
}

// Up to five tabs share the width, so the labels are tracked a little tighter.
const LABEL = { fontFamily: 'Inter_600SemiBold', fontSize: 11, letterSpacing: 1.1, textTransform: 'uppercase' }

// "Cart  3", "Inbox  2": a count in the accent colour after the label.
const countLabel = (label, n) => function TabLabel({ color }) {
  return (
    <Text style={[LABEL, { color }]} numberOfLines={1}>
      {label}{n ? <Text style={{ color: colors.accent }}>{` ${n > 99 ? '99+' : n}`}</Text> : null}
    </Text>
  )
}

// Minimal, typographic bottom tabs — no icons, tracked-out labels, hairline rule.
function Tabs() {
  const insets = useSafeAreaInsets()
  const { count } = useCart()
  const { unread } = useInbox()
  const { seller } = useAuth()
  return (
    <Tab.Navigator
      tabBarPosition="bottom"
      screenOptions={{
        // No swiping between bottom tabs: on Android the pager takes every
        // sideways swipe, so the category strip, the shops row and the
        // "more from this shop" row couldn't scroll. Tapping a tab still
        // slides to it. (The Sell tab's own Products/Orders/... pager still swipes.)
        swipeEnabled: false,
        tabBarShowIcon: false,
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: LABEL,
        tabBarItemStyle: { paddingHorizontal: 0 },
        tabBarStyle: {
          backgroundColor: colors.bg,
          paddingBottom: insets.bottom,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.hairline,
          elevation: 0,
          shadowOpacity: 0,
        },
        tabBarIndicatorStyle: { backgroundColor: colors.accent, height: 2, top: 0 },
        tabBarPressColor: 'transparent',
      }}
    >
      <Tab.Screen name="Shops" component={MarketplaceStack} options={{ tabBarLabel: 'Shop' }} />
      <Tab.Screen name="Cart" component={CartScreen} options={{ tabBarLabel: countLabel('Cart', count) }} />
      <Tab.Screen name="Inbox" component={InboxScreen} options={{ tabBarLabel: countLabel('Inbox', unread) }} />
      <Tab.Screen name="You" component={YouScreen} options={{ tabBarLabel: 'You' }} />
      {/* Buyers don't see the seller side until they register as a seller. */}
      {seller?.hasShop ? <Tab.Screen name="Sell" component={SellScreen} options={{ tabBarLabel: 'Sell' }} /> : null}
    </Tab.Navigator>
  )
}

function Loading() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
      <ActivityIndicator color={colors.ink} />
    </View>
  )
}

// The buyer tabs and chats have a dark header, the seller tab a light page:
// keep the status-bar icons readable on each.
function syncStatusBar(state) {
  const top = state?.routes?.[state.index ?? 0]
  const tabs = top?.name === 'Tabs' ? top.state : null
  const tab = tabs ? tabs.routes?.[tabs.index ?? 0]?.name : top?.name
  setStatusBarStyle(tab === 'Sell' ? 'dark' : 'light')
}

// The tabs, with a chat able to open on top of any of them (from an item, a
// shop, an order or the Inbox).
function Main() {
  return (
    <RootStack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.page } }}>
      <RootStack.Screen name="Tabs" component={Tabs} />
      <RootStack.Screen name="Chat" component={ChatScreen} options={{ animation: 'slide_from_right' }} />
      <RootStack.Screen name="StartSelling" component={StartSellingScreen} options={{ animation: 'slide_from_right' }} />
    </RootStack.Navigator>
  )
}

function Root() {
  const { loading } = useAuth()
  if (loading) return <Loading />
  return (
    <NavigationContainer theme={navTheme} onReady={() => setStatusBarStyle('light')} onStateChange={syncStatusBar}>
      <Main />
    </NavigationContainer>
  )
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts(fontAssets)

  // Gate render until the editorial typefaces are ready (avoids a font flash).
  if (!fontsLoaded && !fontError) {
    return (
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <Loading />
      </SafeAreaProvider>
    )
  }

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <CartProvider>
          <InboxProvider>
            <FlyProvider>
              <Root />
            </FlyProvider>
          </InboxProvider>
        </CartProvider>
      </AuthProvider>
    </SafeAreaProvider>
  )
}
