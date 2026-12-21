import { useEffect, useState } from 'react'
import { api } from './api'

// What a shop costs, from the server, so the price can change without a new
// app version. The fallback matches the server's current plan.
let plan = { price: 5, days: 14 }

export function usePlan() {
  const [p, setP] = useState(plan)
  useEffect(() => {
    let gone = false
    api('/info').then((i) => {
      plan = { price: Number(i.subscriptionPrice) || plan.price, days: Number(i.trialDays) || plan.days }
      if (!gone) setP(plan)
    }).catch(() => {})
    return () => { gone = true }
  }, [])
  return p
}

const dollars = (n) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`)
export const planLine = (p) => `Free for ${p.days} days, then ${dollars(p.price)} a month.`
