// Where an item can be found, and how the buyer gets it.
//
// Every listing names at least one campus. The list lives here only: the app
// and the web shop fetch it from GET /api/campuses, so adding a campus needs no
// app update. A seller can also type a campus that isn't listed; it's stored as
// typed. Keys are short, readable names, so a key is also a fine label wherever
// the full list hasn't loaded.
export const CAMPUSES = [
  // Public universities
  { key: 'CUT', name: 'Chinhoyi University of Technology', town: 'Chinhoyi' },
  { key: 'UZ', name: 'University of Zimbabwe', town: 'Harare' },
  { key: 'NUST', name: 'National University of Science and Technology', town: 'Bulawayo' },
  { key: 'MSU', name: 'Midlands State University', town: 'Gweru' },
  { key: 'HIT', name: 'Harare Institute of Technology', town: 'Harare' },
  { key: 'GZU', name: 'Great Zimbabwe University', town: 'Masvingo' },
  { key: 'BUSE', name: 'Bindura University of Science Education', town: 'Bindura' },
  { key: 'LSU', name: 'Lupane State University', town: 'Lupane' },
  { key: 'MSUAS', name: 'Manicaland State University of Applied Sciences', town: 'Mutare' },
  { key: 'MUAST', name: 'Marondera University of Agricultural Sciences and Technology', town: 'Marondera' },
  { key: 'GSU', name: 'Gwanda State University', town: 'Gwanda' },
  { key: 'ZOU', name: 'Zimbabwe Open University', town: 'Harare' },
  // Private universities
  { key: 'AU', name: 'Africa University', town: 'Mutare' },
  { key: 'WUA', name: 'Women’s University in Africa', town: 'Harare' },
  { key: 'CUZ', name: 'Catholic University of Zimbabwe', town: 'Harare' },
  { key: 'Solusi', name: 'Solusi University', town: 'Bulawayo' },
  { key: 'RCU', name: 'Reformed Church University', town: 'Masvingo' },
  { key: 'ZEGU', name: 'Zimbabwe Ezekiel Guti University', town: 'Bindura' },
  { key: 'Arrupe', name: 'Arrupe Jesuit University', town: 'Harare' },
  // Polytechnics
  { key: 'Harare Poly', name: 'Harare Polytechnic', town: 'Harare' },
  { key: 'Bulawayo Poly', name: 'Bulawayo Polytechnic', town: 'Bulawayo' },
  { key: 'Gweru Poly', name: 'Gweru Polytechnic', town: 'Gweru' },
  { key: 'Kwekwe Poly', name: 'Kwekwe Polytechnic', town: 'Kwekwe' },
  { key: 'Masvingo Poly', name: 'Masvingo Polytechnic', town: 'Masvingo' },
  { key: 'Mutare Poly', name: 'Mutare Polytechnic', town: 'Mutare' },
  { key: 'Kushinga Poly', name: 'Kushinga Phikelela Polytechnic', town: 'Marondera' },
  { key: 'JMN Poly', name: 'Joshua Mqabuko Nkomo Polytechnic', town: 'Gwanda' },
]

const MAX_CAMPUSES = 5
const byKey = new Map(CAMPUSES.map((c) => [c.key.toLowerCase(), c.key]))

// Known campuses are stored by key (any capitalisation is accepted); anything
// else is kept as typed, tidied and capped. Duplicates are dropped.
export function cleanCampuses(value) {
  const list = Array.isArray(value) ? value : value ? [value] : []
  const out = []
  const seen = new Set()
  for (const v of list) {
    const text = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
    if (!text) continue
    const key = byKey.get(text.toLowerCase()) || text
    if (seen.has(key.toLowerCase())) continue
    seen.add(key.toLowerCase())
    out.push(key)
    if (out.length >= MAX_CAMPUSES) break
  }
  return out
}

// How the buyer gets it. Products and services have their own options.
export const DELIVERY = {
  product: {
    pickup: 'Pick-up',
    campus: 'Delivery on campus',
    town: 'Delivery off campus',
    courier: 'Courier or bus parcel',
  },
  service: {
    meet: 'Meet on campus',
    visit: 'Comes to you',
    online: 'Online or by phone',
  },
}

// The shop's delivery fee is charged only for these; pick-up is free and a
// courier's cost is agreed with the seller.
export const FEE_METHODS = ['campus', 'town']
// These need to know where to deliver.
export const ADDRESS_METHODS = ['campus', 'town', 'courier']

export function cleanDelivery(value, type) {
  const allowed = DELIVERY[type === 'service' ? 'service' : 'product']
  const list = Array.isArray(value) ? value : value ? [value] : []
  return [...new Set(list.map(String))].filter((k) => Object.hasOwn(allowed, k))
}

export const deliveryLabel = (key) => DELIVERY.product[key] || DELIVERY.service[key] || ''
