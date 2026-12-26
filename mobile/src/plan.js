import { useEffect, useState } from 'react'
import { api } from './api'

// How long a new shop is free, from the server, so the launch offer can change
// without a new app version.
//
// No price here, on purpose. Sellers pay EarnOnCampus outside the app, and
// Google Play doesn't let an app point people to a payment that bypasses its
// own billing. So nothing in the app may show the price, or say how or where
// to pay. Shops paid for that way still unlock, because the server says so.
let plan = { days: 14, freeUntil: null }

export function usePlan() {
  const [p, setP] = useState(plan)
  useEffect(() => {
    let gone = false
    api('/info').then((i) => {
      plan = {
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

export const planLine = (p) => p.freeUntil
  ? `Free until ${dayLabel(p.freeUntil)}.`
  : `Free for ${p.days} days.`
