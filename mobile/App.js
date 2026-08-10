import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { NavigationContainer, DefaultTheme } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFonts } from 'expo-font'

import { AuthProvider, useAuth } from './src/auth'
import { colors, fontAssets } from './src/theme'
import MarketplaceScreen from './src/screens/MarketplaceScreen'
import StoreScreen from './src/screens/StoreScreen'
import SellScreen from './src/screens/SellScreen'

const Stack = createNativeStackNavigator()
const Tab = createMaterialTopTabNavigator()

const navTheme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: colors.bg, primary: colors.accent, card: colors.bg, border: colors.hairline, text: colors.ink },
}

function MarketplaceStack() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
        headerTintColor: colors.ink,
        headerTitleStyle: { fontFamily: 'Fraunces_600SemiBold', fontSize: 18, color: colors.ink },
        headerBackTitleVisible: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="Marketplace" component={MarketplaceScreen} options={{ headerShown: false }} />
      <Stack.Screen name="Store" component={StoreScreen} options={({ route }) => ({ title: route.params?.name || 'Shop' })} />
    </Stack.Navigator>
  )
}

// Minimal, typographic bottom tabs — no icons, tracked-out labels, hairline rule.
function Tabs() {
  const insets = useSafeAreaInsets()
  return (
    <Tab.Navigator
      tabBarPosition="bottom"
      screenOptions={{
        swipeEnabled: true,
        tabBarShowIcon: false,
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontFamily: 'Inter_600SemiBold', fontSize: 11, letterSpacing: 1.5, textTransform: 'uppercase' },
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

function Root() {
  const { loading } = useAuth()
  if (loading) return <Loading />
  return (
    <NavigationContainer theme={navTheme}>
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
        <StatusBar style="dark" />
        <Root />
      </AuthProvider>
    </SafeAreaProvider>
  )
}
