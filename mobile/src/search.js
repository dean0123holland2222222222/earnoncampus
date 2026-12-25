// Product search for EarnOnCampus, shared by the app and the web shop: the
// server sends this same file to browsers at /web/search.js. That's why it is a
// plain script: CommonJS for the app and tests, a global (EOCSearch) in the
// browser.
//
// What it does with a query like "ndinoda sadza nenyama pasi pe $3":
//   - takes out a price limit: "under $3", "pasi pe $3", "ngaphansi kuka $3"
//   - drops filler words: "ndinoda" (I want), "ngifuna", "please", "the"…
//   - turns Shona and Ndebele words into English ones (nyama → meat, beef…),
//     so English listings are found, while the word itself still counts too
//   - matches every remaining word, in any order, in the item's name,
//     category, shop name or description, allowing small typos and plurals
//   - if no item has every word, returns the closest ones (partial: true)
//
// To add a word, add it to LOCAL below: the Shona/Ndebele words on the left,
// the English words they should find on the right. Multi-word English goes
// with an underscore (peanut_butter).
;(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make()
  else root.EOCSearch = make()
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict'

  // ── Shona and Ndebele → English ───────────────────────────────────────────
  // Shona first, then Ndebele, on each line. Words a Ndebele (or Shona) speaker
  // should double-check are marked "check".
  const LOCAL = [
    // Food
    ['zvekudya chikafu kudya ukudla kudla', 'food meal lunch'],
    ['sadza isitshwala', 'sadza pap'],
    ['nyama inyama', 'meat beef chicken pork goat mutton wors boerewors sausage'],
    ['mombe inkomo', 'beef'],
    ['huku inkukhu', 'chicken'],
    ['hove inhlanzi', 'fish'],
    ['mazai zai amaqanda iqanda', 'eggs egg'],
    ['chingwa isinkwa', 'bread loaf'],
    ['mupunga irayisi ilayisi', 'rice'],
    ['muriwo imibhida umbhida', 'vegetables veggies greens covo rape spinach'],
    ['kabichi', 'cabbage'],
    ['derere idelele', 'okra'],
    ['nyemba indumba', 'beans'], // indumba: check
    ['dovi', 'peanut_butter'],
    ['nzungu amazambane', 'peanuts groundnuts nuts'], // amazambane: check
    ['mbatatisi', 'potatoes potato chips fries'],
    ['mbambaira ubhatata', 'sweet_potatoes sweet_potato'],
    ['chibage chibahwe umbila', 'maize corn mealies'],
    ['maputi', 'popcorn maputi'],
    ['mafeti fetikeki', 'fat_cakes fatcakes vetkoek'],
    ['mabhanzi bhanzi', 'buns bun'],
    ['makeke keke ikhekhe', 'cake cakes cupcakes muffins'],
    ['zvihwitsi switi maswiti amaswidi', 'sweets candy lollipops'],
    ['michero muchero izithelo isithelo', 'fruit fruits'],
    ['mabhanana bhanana', 'bananas banana'],
    ['maranjisi ranjisi', 'oranges orange'],
    ['maapuro apuro', 'apples apple'],
    ['muto umhluzi', 'soup gravy stew relish'],
    ['shuga ushukela', 'sugar'],
    ['munyu itshwayi', 'salt'],
    ['mafuta amafutha', 'oil cooking_oil lotion vaseline petroleum_jelly'],
    // Drinks
    ['zvinwiwa zvekunwa', 'drinks drink juice soda'],
    ['mvura amanzi', 'water'],
    ['mukaka uchago', 'milk'], // uchago: check
    ['tii itiye', 'tea'],
    ['kofi ikhofi', 'coffee'],
    // Clothes
    ['mbatya zvipfeko', 'clothes clothing fashion thrift'],
    ['hembe ihembe', 'shirt tshirt top blouse'],
    ['bhurukwa ibhulukwe ibhulugwe', 'trousers pants jeans'],
    ['rokwe', 'dress'],
    ['siketi isiketi', 'skirt'],
    ['shangu bhutsu izicathulo isicathulo', 'shoes sneakers takkies tackies boots sandals heels'],
    ['masokisi sokisi amasokisi', 'socks'],
    ['ngowani isigqoko', 'hat cap beanie'],
    ['bhachi ibhatshi', 'jacket coat'],
    ['juzi ijezi', 'jersey sweater jumper hoodie'],
    ['bhegi isikhwama', 'bag backpack handbag purse'],
    ['wachi iwatshi', 'watch'],
    ['zvishongo', 'jewellery jewelry necklace earrings bracelet chain'],
    ['mhete indandatho', 'ring'],
    ['gumbeze ingubo', 'blanket'],
    ['jira', 'cloth fabric wrapper zambia'],
    // Beauty
    ['bvudzi inwele izinwele', 'hair wig weave braids extensions'],
    ['kuruka ukweluka', 'braids braiding plaits cornrows'], // ukweluka: check
    ['sipo insipho', 'soap'],
    ['kuzora ekuzora', 'lotion cream'],
    // Electronics
    ['foni runhare ifoni ucingo', 'phone cellphone smartphone'],
    ['chaja ishaja', 'charger cable'],
    ['bhatiri ibhetri', 'battery powerbank power_bank'],
    ['komputa kombiyuta ikhompyutha', 'computer laptop'],
    ['redhiyo', 'radio speaker'],
    ['tochi', 'torch flashlight'],
    ['dhata mabundles idatha', 'data bundles'],
    ['eyataimu maairtime', 'airtime'],
    // Study
    ['bhuku mabhuku ibhuku amabhuku incwadi ugwalo', 'book books textbook novel'],
    ['manotsi zvinyorwa amanothi', 'notes summaries'],
    ['peni ipeni', 'pen pens'],
    ['penzura ipensele', 'pencil pencils'],
    ['kudhinda kuprinta', 'printing print photocopy copies'],
    ['kutayipa', 'typing'],
    ['mudzidzisi kudzidza umfundisi ukufunda', 'tutor tutoring lessons'],
    // Services
    ['kugera ukugunda', 'haircut barber shave'], // ukugunda: check
    ['kusona ukuthunga', 'sewing tailoring tailor alterations'],
    ['kuwacha ukuwatsha', 'laundry washing'],
    ['kuchenesa ukuhlanza', 'cleaning'],
    ['kubika ukupheka', 'cooking catering'],
    ['kugadzira ukulungisa', 'repair repairs fix fixing'],
    ['mapikicha mifananidzo izithombe', 'photos pictures photography photoshoot'],
    ['kutakura', 'delivery transport'],
    // Home
    ['mubhedha umbheda', 'bed'],
    ['tafura itafula', 'table'],
    ['chigaro isihlalo', 'chair'],
    ['hari imbiza', 'pot pots'],
    ['ndiro isitsha', 'plate plates bowl dish'],
    ['kapu inkomitsho inkomishi', 'cup mug'],
    ['bhasikoro ibhayisikili', 'bicycle bike'],
    // Colours and sizes
    ['tsvuku dzvuku bomvu', 'red'],
    ['nhema tema mnyama', 'black'],
    ['chena jena mhlophe', 'white'],
    ['bhuruu', 'blue'],
    ['girini', 'green'],
    ['luhlaza', 'blue green'],
    ['yero phuzi', 'yellow'], // phuzi: check
    ['pinki', 'pink'],
    ['hombe guru khulu enkulu', 'big large'],
    ['diki duku ncane encane', 'small'],
    // Condition
    ['itsva zvitsva okutsha', 'new'],
    ['zvakashandiswa', 'used second_hand secondhand thrift preloved'],
  ]

  // ── English words that should find each other ──────────────────────────────
  const SAME = [
    'phone cellphone smartphone mobile', 'laptop computer', 'earphones earbuds headphones airpods headset',
    'charger charging', 'powerbank power_bank', 'trousers pants slacks', 'sneakers takkies tackies trainers',
    'hoodie hoody sweatshirt', 'jersey sweater jumper', 'tshirt tee', 'fries chips',
    'soda fizzy softdrink soft_drink cooldrink cool_drink', 'sweets candy', 'printing printouts photocopy photocopying copies',
    'notes summaries', 'tutor tutoring lessons', 'haircut barber', 'braids plaits cornrows', 'wig weave',
    'nails manicure pedicure', 'makeup make_up', 'laundry washing ironing', 'repair repairs fix fixing',
    'photos photography photoshoot', 'airtime recharge', 'data bundles', 'jewellery jewelry', 'fat_cakes fatcakes vetkoek',
    'maize corn mealies', 'sadza pap isitshwala', 'bike bicycle',
  ]
  // A wider word also finds the narrower ones (not the other way round).
  const WIDER = {
    clothes: 'fashion thrift shirt tshirt dress skirt trousers jeans hoodie jacket jersey',
    clothing: 'fashion thrift', shoes: 'sneakers takkies tackies boots sandals heels slippers crocs',
    drinks: 'juice soda water', drink: 'juice soda water', meat: 'beef chicken pork goat wors sausage',
    snacks: 'chips biscuits sweets maputi popcorn', snack: 'chips biscuits sweets maputi popcorn',
    lunch: 'food', dinner: 'food', breakfast: 'food', meal: 'food', meals: 'food', hair: 'wig weave braids',
    stationery: 'pen pens pencil books', gadgets: 'electronics', electronic: 'electronics',
  }

  // Words that carry no meaning in a search.
  const STOP = new Set((
    // English
    'a an the for of in at on with and or to i im want wanna need needs looking look find get buy buying some any ' +
    'me my is are am there near nearby around please pls plz something stuff thing things where can could you ' +
    'have has do does what which who sell sells selling that this it items item ' +
    // Shona
    'ndinoda ndoda ndirikuda kuda ndiri kutsvaga ndirikutsvaga ndinotsvaga tsvaga ndipe ndipei ndipeiwo ' +
    'ndiwanire ndiwanirei ndingawana ndingawanepi ndapota pane here ne na uye kana ku pa mu kwa zvino chii ' +
    'ipi ndeipi iri ari ane ine kutenga ndinotenga tenga kupi kwese kwose chero zvese zvinhu kuno ' +
    // Ndebele
    'ngifuna ngiyafuna ngidinga ngiyadinga funa dinga ngicela ngiyacela cela ngithenga thenga ukuthenga ' +
    'khona lapha le lo la lapho yini kuphi kanye futhi okuthile ngingathola ngitholaphi into izinto'
  ).split(' '))
  const CHEAP = new Set('cheap cheapest cheaper affordable budget inexpensive chipa yakachipa zvakachipa wakachipa shibhile okushibhile eshibhile'.split(' '))

  // Shona and Ndebele prefixes to try taking off a word that isn't in LOCAL:
  // plurals (mazai), "with/and" (nenyama, lenyama), "of" (yehuku), verbs (kusona).
  const PREFIXES = [
    'izin', 'izim', 'ama', 'aba', 'imi', 'izi', 'isi', 'ubu', 'uku', 'ulu', 'umu', 'eli', 'elu', 'ezi', 'oku', 'olu', 'omu',
    'zvi', 'dzi', 'chi', 'dze', 'che', 'cha', 'dza', 'rwe', 'kwe',
    'um', 'in', 'im', 'li', 'le', 'la', 'lo', 'ma', 'mi', 'ka', 'tu', 'ru', 'ye', 'we', 're', 'ze', 'ya', 'wa', 'za', 'ra', 'pe',
    'ne', 'na', 'ku', 'mu', 'pa', 'em', 'en', 'i', 'u', 'a', 'e', 'o',
  ]

  // ── Text helpers ──────────────────────────────────────────────────────────
  function fold(s) {
    s = String(s == null ? '' : s).toLowerCase()
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '') } catch (e) { /* engines without normalize */ }
    return s.replace(/[’'`]/g, '').replace(/&/g, ' and ')
  }
  // Words of a text: "T-shirt, size M" → t, shirt, tshirt, size, m
  function words(s) {
    const t = fold(s)
    const out = t.split(/[^a-z0-9]+/)
    for (const w of t.split(/[^a-z0-9-]+/)) if (w.includes('-')) out.push(w.replace(/-/g, ''))
    return out.filter(Boolean)
  }
  function stem(w) {
    if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y'
    if (w.length > 4 && /(sh|ch|x|z|ss)es$/.test(w)) return w.slice(0, -2)
    if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
    return w
  }
  // Edits between two words (with swapped letters as one edit), or max+1.
  function distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1
    let prev2 = null
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]
      let best = i
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1
        let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
        if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1)
        cur.push(v)
        if (v < best) best = v
      }
      if (best > max) return max + 1
      prev2 = prev
      prev = cur
    }
    return prev[b.length]
  }
  const typosAllowed = (w) => (w.length >= 8 ? 2 : w.length >= 4 ? 1 : 0)

  // ── Word lists, built once ─────────────────────────────────────────────────
  const local = new Map() // local word → [english words]
  const addLocal = (key, eng) => { const had = local.get(key) || []; local.set(key, had.concat(eng.filter((e) => !had.includes(e)))) }
  for (const [keys, eng] of LOCAL) {
    const english = eng.split(' ').map((e) => e.replace(/_/g, ' '))
    for (const k of keys.split(' ')) addLocal(k, english)
  }
  // Verbs also without "ku"/"uku", so "sona" finds what "kusona" does.
  for (const k of Array.from(local.keys())) {
    for (const p of ['uku', 'ku']) {
      if (k.startsWith(p) && k.length - p.length >= 4 && !local.has(k.slice(p.length))) local.set(k.slice(p.length), local.get(k))
    }
  }
  const same = new Map()
  for (const group of SAME) {
    const g = group.split(' ').map((e) => e.replace(/_/g, ' '))
    for (const w of g) same.set(w, (same.get(w) || []).concat(g.filter((x) => x !== w)))
  }

  function lookupLocal(w) {
    if (local.has(w)) return local.get(w)
    for (const p of PREFIXES) {
      if (w.length - p.length >= 3 && w.startsWith(p) && local.has(w.slice(p.length))) return local.get(w.slice(p.length))
    }
    if (w.length >= 5) {
      for (const [k, eng] of local) if (k[0] === w[0] && k.length >= 4 && distance(w, k, 1) <= 1) return eng
    }
    return null
  }

  // One query word → the words that count as a match for it, with weights.
  function expand(word) {
    const alts = new Map([[word, 1]])
    const add = (w, weight) => { if (!alts.has(w) || alts.get(w) < weight) alts.set(w, weight) }
    const eng = lookupLocal(word)
    if (eng) for (const e of eng) add(e, 0.9)
    for (const [w, weight] of Array.from(alts)) {
      for (const s of same.get(w) || []) add(s, weight * 0.9)
      for (const s of (WIDER[w] || '').split(' ').filter(Boolean)) add(s, weight * 0.8)
    }
    return { word, local: Boolean(eng), alts }
  }

  // ── Reading the query ──────────────────────────────────────────────────────
  const NUM = '(\\d+(?:\\.\\d{1,2})?)'
  const CUR = '(?:us\\$|\\$|usd)?\\s*'
  const UNIT = '(?:\\s*(?:usd|dollars?|bucks|madhora|dhora|amadola|idola)\\b)?'
  const MAX_WORDS = 'under|below|less than|cheaper than|lower than|maximum|max|up to|upto|at most|not more than|no more than|within|' +
    'pasi pe|pasi pa|pasi|isingapfuuri|asingapfuuri|zvisingapfuuri|ngaphansi kwe|ngaphansi kuka|ngaphansi kwa|ngaphansi'
  const MIN_WORDS = 'over|above|more than|at least|from|kupfuura|kudarika|ngaphezu kwe|ngaphezu kuka|ngaphezulu kwe|ngaphezulu|ngaphezu'
  const PRICE_RULES = [
    [new RegExp('\\b(?:between|pakati pe|phakathi kwe)\\s*' + CUR + NUM + UNIT + '\\s*(?:and|to|-|ne|na|le|kusvika)\\s*' + CUR + NUM + UNIT, 'g'), (m) => ({ min: m[1], max: m[2] })],
    [new RegExp('\\$\\s*' + NUM + '\\s*(?:-|to|kusvika)\\s*\\$?\\s*' + NUM + UNIT, 'g'), (m) => ({ min: m[1], max: m[2] })],
    [new RegExp('\\b(?:' + MAX_WORDS + ')\\s*(?:of\\s*)?' + CUR + NUM + UNIT, 'g'), (m) => ({ max: m[1] })],
    [new RegExp(CUR + NUM + UNIT + '\\s*(?:or less|or below|and below|and under|max|kana pasi)\\b', 'g'), (m) => ({ max: m[1] })],
    [new RegExp('\\b(?:' + MIN_WORDS + ')\\s*' + CUR + NUM + UNIT, 'g'), (m) => ({ min: m[1] })],
    [new RegExp('(?:us\\$|\\$)\\s*' + NUM + '|\\b' + NUM + '\\s*(?:usd|dollars?|bucks|madhora|amadola)\\b|\\b(?:madhora|amadola)\\s*' + NUM, 'g'), (m) => ({ max: m[1] || m[2] || m[3] })],
  ]

  function parseQuery(query) {
    let s = ' ' + fold(query).replace(/(\d),(\d)/g, '$1.$2') + ' '
    let min = null
    let max = null
    for (const [re, read] of PRICE_RULES) {
      s = s.replace(re, function () {
        const p = read(arguments)
        if (p.min != null) min = Number(p.min)
        if (p.max != null) max = Number(p.max)
        return ' '
      })
    }
    if (min != null && max != null && min > max) { const t = min; min = max; max = t }
    let cheap = false
    const seen = new Set()
    const terms = []
    for (const raw of s.split(/[^a-z0-9-]+/)) {
      const w = raw.replace(/-/g, '')
      if (!w || (w.length < 2 && !/\d/.test(w)) || STOP.has(w) || seen.has(w)) continue
      if (CHEAP.has(w)) { cheap = true; continue }
      seen.add(w)
      terms.push(expand(w))
    }
    return { terms, min, max, cheap }
  }

  // ── Matching ───────────────────────────────────────────────────────────────
  const FIELDS = [
    [(p) => p.name, 3],
    [(p) => p.category, 2],
    // The shop's category only stands in for an item without its own: notes
    // sold by a food shop aren't food.
    [(p) => (!p.category || p.category === 'Other') && p.shop ? p.shop.category : null, 1.2],
    [(p) => p.shop && p.shop.name, 1.5],
    [(p) => p.description, 1],
  ]
  // Each listing's words are worked out once and remembered, and so is the
  // whole index while the list stays the same, so typing only costs matching.
  const itemWords = typeof WeakMap === 'function' ? new WeakMap() : null
  const indexes = typeof WeakMap === 'function' ? new WeakMap() : null
  function fieldsOf(p) {
    let fields = itemWords && itemWords.get(p)
    if (!fields) {
      fields = []
      for (const [get, weight] of FIELDS) {
        const value = get(p)
        if (!value) continue
        const list = words(value)
        fields.push({ list, text: ' ' + list.join(' ') + ' ', weight })
      }
      if (itemWords) itemWords.set(p, fields)
    }
    return fields
  }
  function indexOf(items) {
    let index = indexes && indexes.get(items)
    if (index) return index
    const byWord = new Map()
    const texts = []
    items.forEach((p, i) => {
      const fields = fieldsOf(p)
      texts.push(fields)
      const best = new Map()
      for (const { list, weight } of fields) for (const w of list) if (!best.has(w) || best.get(w) < weight) best.set(w, weight)
      for (const [w, weight] of best) {
        let entry = byWord.get(w)
        if (!entry) { entry = { tok: w, stem: stem(w), posts: [] }; byWord.set(w, entry) }
        entry.posts.push(i, weight)
      }
    })
    index = { tokens: Array.from(byWord.values()), texts }
    if (indexes) indexes.set(items, index)
    return index
  }
  // How well a query word matches a listing's word, 0 to 1.
  function quality(alt, altStem, typos, t) {
    const tok = t.tok
    if (tok === alt) return 1
    if (t.stem === altStem) return 0.95
    if (alt.length >= 3 && tok.startsWith(alt)) return 0.75 // still typing, or "print" → "printing"
    if (tok.length >= 4 && alt.startsWith(tok) && alt.length - tok.length <= 3) return 0.7
    if (typos && Math.abs(tok.length - alt.length) <= typos && (alt[0] === tok[0] || alt.length >= 6) && distance(alt, tok, typos) <= typos) return 0.6
    return 0
  }
  function scoreTerm(term, index, n) {
    const scores = new Float64Array(n)
    for (const [alt, weight] of term.alts) {
      if (alt.includes(' ')) {
        const needle = ' ' + alt + ' '
        index.texts.forEach((fields, i) => {
          for (const { text, weight: w } of fields) if (text.includes(needle)) scores[i] = Math.max(scores[i], w * weight)
        })
        continue
      }
      const altStem = stem(alt)
      const typos = typosAllowed(alt)
      for (const t of index.tokens) {
        const q = quality(alt, altStem, typos, t)
        if (!q) continue
        const posts = t.posts
        for (let k = 0; k < posts.length; k += 2) scores[posts[k]] = Math.max(scores[posts[k]], q * posts[k + 1] * weight)
      }
    }
    return scores
  }

  // items: [{ name, description, category, price, shop: { name, category } }]
  // Returns { items, partial, query }: the matches, best first (or cheapest
  // first for "cheap"); partial when no item had every word.
  function searchItems(items, query) {
    const q = parseQuery(query)
    const all = items || []
    const inPrice = (p) => {
      const price = Number(p.price) || 0
      return (q.max == null || price <= q.max + 1e-9) && (q.min == null || price >= q.min - 1e-9)
    }
    let list
    let partial = false
    if (q.terms.length) {
      const index = indexOf(all)
      const per = q.terms.map((t) => scoreTerm(t, index, all.length))
      const rows = []
      all.forEach((p, i) => {
        if (!inPrice(p)) return
        let total = 0
        let hits = 0
        for (const s of per) if (s[i] > 0) { total += s[i]; hits++ }
        if (hits) rows.push({ p, i, total, hits })
      })
      let found = rows.filter((r) => r.hits === q.terms.length)
      if (!found.length && q.terms.length > 1) { found = rows; partial = rows.length > 0 }
      found.sort((a, b) => b.hits - a.hits || b.total - a.total || a.i - b.i)
      list = found.map((r) => r.p)
    } else {
      list = all.filter(inPrice)
    }
    if (q.cheap) list = list.map((p, i) => [p, i]).sort((a, b) => (Number(a[0].price) || 0) - (Number(b[0].price) || 0) || a[1] - b[1]).map((x) => x[0])
    return { items: list, partial, query: q }
  }

  return { searchItems, parseQuery, LOCAL }
})
