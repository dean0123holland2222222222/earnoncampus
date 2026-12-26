import { useEffect, useState } from 'react'
import { api } from './api'

// What a shop costs, from the server, so the price and the launch offer can
// change without a new app version. The fallback matches the server's plan.
let plan = { price: 5, days: 14, freeUntil: null }

export function usePlan() {
  const [p, setP] = useState(plan)
  useEffect(() => {
    let gone = false
    api('/info').then((i) => {
      plan = {
        price: Number(i.subscriptionPrice) || plan.price,
        days: Number(i.trialDays) || plan.days,
        // 'YYYY-MM-DD' while the launch offer runs: every new shop is free to that day.
        freeUntil: dayLabel(i.freeUntil) ? i.freeUntil : null,
      }
      if (!gone) setP(plan)
    }).catch(() => {})
    return () => { gone = true }
  }, [])
  return p
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
// '2027-03-15' → '15 March'. Built by hand: no Intl or time zones involved, so
// the day can't shift on a phone set to another zone.
export function dayLabel(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof iso === 'string' ? iso : '')
  return m && MONTHS[Number(m[2]) - 1] ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : null
}

const dollars = (n) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`)
export const planLine = (p) => p.freeUntil
  ? `Free until ${dayLabel(p.freeUntil)}, then ${dollars(p.price)} a month.`
  : `Free for ${p.days} days, then ${dollars(p.price)} a month.`
