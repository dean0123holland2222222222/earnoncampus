import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { StatusBar, setStatusBarStyle } from 'expo-status-bar'
import { NavigationContainer, DefaultTheme } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFonts } from 'expo-font'

import { AuthProvider, useAuth } from './src/auth'
import { CartProvider, useCart } from './src/cart'
import { colors, fontAssets } from './src/theme'
import MarketplaceScreen from './src/screens/MarketplaceScreen'
import StoreScreen from './src/screens/StoreScreen'
import ProductScreen from './src/screens/ProductScreen'
import CartScreen from './src/screens/CartScreen'
import YouScreen from './src/screens/YouScreen'
import SellScreen from './src/screens/SellScreen'

const Stack = createNativeStackNavigator()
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

const LABEL = { fontFamily: 'Inter_600SemiBold', fontSize: 11, letterSpacing: 1.5, textTransform: 'uppercase' }

// Minimal, typographic bottom tabs — no icons, tracked-out labels, hairline rule.
function Tabs() {
  const insets = useSafeAreaInsets()
  const { count } = useCart()
  return (
    <Tab.Navigator
      tabBarPosition="bottom"
      screenOptions={{
        swipeEnabled: true,
        tabBarShowIcon: false,
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: LABEL,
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
      <Tab.Screen
        name="Cart"
        component={CartScreen}
        options={{
          tabBarLabel: ({ color }) => (
            <Text style={[LABEL, { color }]}>
              Cart{count ? <Text style={{ color: colors.accent }}>{`  ${count}`}</Text> : null}
            </Text>
          ),
        }}
      />
      <Tab.Screen name="You" component={YouScreen} options={{ tabBarLabel: 'You' }} />
      <Tab.Screen name="Sell" component={SellScreen} options={{ tabBarLabel: 'Sell' }} />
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

// The buyer tabs have a dark header, the seller tab a light page: keep the
// status-bar icons readable on each.
function syncStatusBar(state) {
  const tab = state?.routes?.[state.index ?? 0]?.name
  setStatusBarStyle(tab === 'Sell' ? 'dark' : 'light')
}

function Root() {
  const { loading } = useAuth()
  if (loading) return <Loading />
  return (
    <NavigationContainer theme={navTheme} onReady={() => setStatusBarStyle('light')} onStateChange={syncStatusBar}>
      <Tabs />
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
          <Root />
        </CartProvider>
      </AuthProvider>
    </SafeAreaProvider>
  )
}
