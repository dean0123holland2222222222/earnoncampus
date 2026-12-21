import { useAuth } from '../auth'
import Dashboard from './Dashboard'

// The "Sell" tab. Only accounts with a shop have this tab at all (see App.js);
// everyone else registers from "Start selling" (StartSellingScreen).
export default function SellScreen() {
  const { seller } = useAuth()
  return seller?.hasShop ? <Dashboard /> : null
}
