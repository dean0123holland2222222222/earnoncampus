// Shop categories used for the marketplace filter and seller settings.
export const CATEGORIES = [
  { key: 'Food', emoji: '🍲' },
  { key: 'Drinks', emoji: '🥤' },
  { key: 'Fashion', emoji: '👕' },
  { key: 'Thrift', emoji: '♻️' },
  { key: 'Beauty', emoji: '💅' },
  { key: 'Electronics', emoji: '📱' },
  { key: 'Repairs', emoji: '🛠️' },
  { key: 'Tutoring', emoji: '📚' },
  { key: 'Academic', emoji: '📝' },
  { key: 'Printing', emoji: '🖨️' },
  { key: 'Design', emoji: '🎨' },
  { key: 'Events', emoji: '🎉' },
  { key: 'Airtime', emoji: '📶' },
  { key: 'Services', emoji: '🧰' },
  { key: 'Other', emoji: '🛍️' },
]

export const CATEGORY_KEYS = CATEGORIES.map((c) => c.key)

// A soft colour per category, behind items that have no photo.
const TINTS = {
  Food: '#FFE7D1', Drinks: '#DBF0FB', Fashion: '#F1E1F7', Thrift: '#DFF2DF', Beauty: '#FCDFE8',
  Electronics: '#E1E7FB', Repairs: '#EDE6DA', Tutoring: '#FFEFC4', Academic: '#E3ECF8', Printing: '#E5EAEE',
  Design: '#FBE3D6', Events: '#FFE0EA', Airtime: '#DAF3EB', Services: '#F0E8DA', Other: '#F4EFEA',
}
export const tintOf = (...categories) => TINTS[categories.find((c) => TINTS[c])] || TINTS.Other
