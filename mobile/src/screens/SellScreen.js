import { useAuth } from '../auth'
import AuthScreen from './AuthScreen'
import Dashboard from './Dashboard'

// The "Sell" tab: show login/register if logged out, the dashboard if logged in.
export default function SellScreen() {
  const { seller } = useAuth()
  return seller ? <Dashboard /> : <AuthScreen />
}
