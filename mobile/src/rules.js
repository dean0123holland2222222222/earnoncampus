// The EarnOnCampus rules: what can't be sold here. Shown on the Start selling
// page, where opening a shop means agreeing to them; the full rules, with how
// people treat each other in chats, are at RULES_URL (docs/rules.html). Keep
// the two lists the same. Google Play expects a marketplace to publish rules
// like these and to have users agree to them.
//
// Change RULES_VERSION whenever the rules change: the server stores the
// version each seller agreed to.
export const RULES_VERSION = '2026-12-26'

export const BANNED = [
  'Weapons, ammunition, explosives and fireworks',
  'Drugs, including mbanje (cannabis)',
  'Medicines and pills, including codeine cough syrup',
  'Alcohol, cigarettes, vapes and snuff',
  'Sexual content, escorts and sexual services',
  'Fake copies of branded goods, and stolen goods',
  'Leaked exam papers, and assignments done for someone to hand in as their own',
  'Loans, betting, forex or crypto schemes, and “double your money” offers',
  'Other people’s IDs, bank cards, registered SIM cards or online accounts',
]
