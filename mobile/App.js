import { ActivityIndicator, Text, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { NavigationContainer, DefaultTheme } from '@react-navigation/native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import { AuthProvider, useAuth } from './src/auth'
import { colors } from './src/theme'
import MarketplaceScreen from './src/screens/MarketplaceScreen'
import StoreScreen from './src/screens/StoreScreen'
import SellScreen from './src/screens/SellScreen'

const Stack = createNativeStackNavigator()
const Tab = createBottomTabNavigator()

const navTheme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: colors.bg, primary: colors.primary, card: colors.card, border: colors.border, text: colors.heading },
}

function MarketplaceStack() {
  return (
    <Stack.Navigator screenOptions={{ headerStyle: { backgroundColor: colors.bg }, headerShadowVisible: false, headerTintColor: colors.heading }}>
      <Stack.Screen name="Marketplace" component={MarketplaceScreen} options={{ headerShown: false }} />
      <Stack.Screen name="Store" component={StoreScreen} options={({ route }) => ({ title: route.params?.name || 'Shop' })} />
    </Stack.Navigator>
  )
}

function TabIcon({ label, focused }) {
  return <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.4 }}>{label}</Text>
}

function Tabs() {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
      }}
    >
      <Tab.Screen name="Shops" component={MarketplaceStack}
        options={{ tabBarIcon: ({ focused }) => <TabIcon label="🛒" focused={focused} /> }} />
      <Tab.Screen name="Sell" component={SellScreen}
        options={{ tabBarIcon: ({ focused }) => <TabIcon label="🏪" focused={focused} /> }} />
    </Tab.Navigator>
  )
}

function Root() {
  const { loading } = useAuth()
  if (loading) {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}><ActivityIndicator size="large" color={colors.primary} /></View>
  }
  return (
    <NavigationContainer theme={navTheme}>
      <Tabs />
    </NavigationContainer>
  )
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="dark" />
        <Root />
      </AuthProvider>
    </SafeAreaProvider>
  )
}
