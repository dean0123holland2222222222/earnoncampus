// EarnOnCampus web storefront — a product-first store, in any phone browser.
//   /  or /shops   every item from every open shop (search + categories)
//   /s/<slug>      one shop
//   /p/<id>        one item: Add to cart / Buy now
//   /cart          cart, grouped by shop → checkout → pay by EcoCash → WhatsApp
//
// One cart can hold items from several shops, but each shop is paid on its own
// (the money goes straight to that seller's EcoCash), so checkout happens once
// per shop.
//
// Everything a seller wrote reaches the page through text nodes (see h()),
// never innerHTML, and the server's CSP blocks inline script — so a shop name
// or description can't run code in a buyer's browser.
'use strict'
;(() => {
  const root = document.getElementById('app')
  const appUrl = /^https:\/\//.test(document.body.dataset.appUrl || '') ? document.body.dataset.appUrl : ''
  const CATEGORIES = ['Food', 'Drinks', 'Fashion', 'Thrift', 'Beauty', 'Electronics', 'Repairs', 'Tutoring', 'Academic', 'Printing', 'Design', 'Events', 'Airtime', 'Services', 'Other']
  const money = (n) => '$' + Number(n || 0).toFixed(2)
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

  // ── Where it's found and how you get it ────────────────────────────────────
  // Every listing names its campus(es) and delivery options. Campus keys are
  // short names ("CUT"); the full names load from /api/campuses when needed.
  const DELIVERY = {
    pickup: 'Pick-up', campus: 'Delivery on campus', town: 'Delivery off campus', courier: 'Courier or bus parcel',
    meet: 'Meet on campus', visit: 'Comes to you', online: 'Online or by phone',
  }
  const PRODUCT_WAYS = ['pickup', 'campus', 'town', 'courier']
  const FEE_METHODS = ['campus', 'town'] // the shop's delivery fee applies only to these
  const ADDRESS_METHODS = ['campus', 'town', 'courier']
  const ADDRESS_HINT = { campus: 'Hostel and room, or a lecture room', town: 'Street address or a landmark', courier: 'Town, and which courier or bus to send it with' }
  function deliveryCost(key, fee) {
    if (key === 'courier') return 'cost agreed with the seller'
    if (FEE_METHODS.includes(key)) return fee > 0 ? '+' + money(fee) : 'free'
    return key === 'pickup' ? 'free' : ''
  }
  // The ways an order can reach the buyer: those every item offers, else any.
  function waysToGet(items) {
    const sets = items.map((i) => i.delivery || []).filter((d) => d.length)
    if (!sets.length) return []
    const common = sets.reduce((acc, d) => acc.filter((k) => d.includes(k)))
    const pool = common.length ? common : [...new Set(sets.flat())]
    return PRODUCT_WAYS.filter((k) => pool.includes(k))
  }
  let campusNames = null
  async function loadCampuses() {
    if (campusNames) return campusNames
    try { const { campuses } = await api('/campuses'); campusNames = Object.fromEntries(campuses.map((c) => [c.key, c.name])) }
    catch { campusNames = {} }
    return campusNames
  }
  const campusName = (key) => (campusNames && campusNames[key]) || key

  // ── DOM helpers ────────────────────────────────────────────────────────────
  function h(tag, props, ...kids) {
    const el = document.createElement(tag)
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue
      if (k === 'class') el.className = v
      else if (k === 'value') el.value = v
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v)
      else el.setAttribute(k, v === true ? '' : v)
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue
      el.append(kid instanceof Node ? kid : String(kid))
    }
    return el
  }
  function render(...nodes) {
    root.textContent = ''
    for (const n of nodes.flat(Infinity)) if (n) root.append(n)
  }
  const ICONS = {
    search: 'M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16zM21 21l-4.35-4.35',
    cart: 'M3 4h2.2l2.3 10.6a2 2 0 0 0 2 1.6h7.6a2 2 0 0 0 2-1.5L21 8H6.1M10 21.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4zM18 21.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z',
  }
  function icon(name, size = 22) {
    const ns = 'http://www.w3.org/2000/svg'
    const s = document.createElementNS(ns, 'svg')
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true' })) s.setAttribute(k, v)
    const p = document.createElementNS(ns, 'path')
    for (const [k, v] of Object.entries({ d: ICONS[name], fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) p.setAttribute(k, v)
    s.append(p)
    return s
  }

  // Price, store-style: small "$" and cents, big whole dollars. Screen readers get "$3.50".
  function price(n, { from = false, big = false } = {}) {
    const [d, c] = Number(n || 0).toFixed(2).split('.')
    return h('div', { class: 'price' + (big ? ' big' : '') },
      h('span', { class: 'sr' }, (from ? 'from ' : '') + money(n)),
      h('span', { 'aria-hidden': 'true' }, from ? h('span', { class: 'from' }, 'from ') : null, h('sup', null, '$'), d, h('sup', null, c)))
  }

  // localStorage can throw (private mode, full storage): never let that break ordering.
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* ignore */ } },
    del(k) { try { localStorage.removeItem(k) } catch { /* ignore */ } },
    keys() { try { return Object.keys(localStorage) } catch { return [] } },
  }

  async function api(path, { method = 'GET', body } = {}) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 70000)
    let res
    try {
      res = await fetch('/api' + path, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      })
    } catch {
      throw new Error('Can’t reach EarnOnCampus. Check your internet and try again.')
    } finally {
      clearTimeout(timer)
    }
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { status: res.status })
    return data
  }

  const waLink = (digits, text) => `https://wa.me/${String(digits || '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`
  const askText = (item, shopName) => `Hi! I'm interested in "${item.name}" from your ${shopName} shop on EarnOnCampus. Is it available?`

  // ── Cart (localStorage, grouped by shop) ───────────────────────────────────
  // { [slug]: { shop: { slug, name, deliveryFee }, items: { [id]: { id, name, price, image, emoji, qty } } } }
  const CART_KEY = 'eoc:cart'
  const cart = {
    all() { const c = store.get(CART_KEY); return c && typeof c === 'object' ? c : {} },
    save(c) { store.set(CART_KEY, c); refreshCartCount() },
    qty(slug, id) { return this.all()[slug]?.items?.[id]?.qty || 0 },
    count() { return Object.values(this.all()).reduce((n, g) => n + Object.values(g.items || {}).reduce((a, i) => a + (i.qty || 0), 0), 0) },
    shopCount(slug) { return Object.values(this.all()[slug]?.items || {}).reduce((a, i) => a + (i.qty || 0), 0) },
    set(shop, item, qty) {
      const c = this.all()
      const g = c[shop.slug] || { items: {} }
      g.shop = { slug: shop.slug, name: shop.name, deliveryFee: Number(shop.deliveryFee) || 0 }
      if (qty <= 0) delete g.items[item.id]
      else g.items[item.id] = { id: item.id, name: item.name, price: Number(item.price) || 0, image: item.image || null, emoji: item.emoji || '🛍️', delivery: item.delivery || [], qty: Math.min(50, qty) }
      if (Object.keys(g.items).length) c[shop.slug] = g
      else delete c[shop.slug]
      this.save(c)
    },
    clearShop(slug) { const c = this.all(); delete c[slug]; this.save(c) },
  }
  const countBadges = []
  function refreshCartCount() { const n = cart.count(); for (const b of countBadges) b.textContent = String(n) }

  // ── Page chrome ────────────────────────────────────────────────────────────
  function header({ q = '', onSearch } = {}) {
    const input = h('input', { type: 'search', placeholder: 'Search food, thrift, printing…', value: q, 'aria-label': 'Search EarnOnCampus', enterkeyhint: 'search', autocomplete: 'off' })
    const form = h('form', { class: 'searchbar', role: 'search' }, input,
      h('button', { type: 'submit', 'aria-label': 'Search' }, icon('search')))
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      if (onSearch) { input.blur(); return onSearch(input.value) }
      location.href = '/shops' + (input.value.trim() ? '?q=' + encodeURIComponent(input.value.trim()) : '')
    })
    if (onSearch) input.addEventListener('input', () => onSearch(input.value, true))
    const count = h('span', { class: 'count' }, String(cart.count()))
    countBadges.push(count)
    return h('header', { class: 'top' }, h('div', { class: 'wrap' },
      h('div', { class: 'topbar' },
        h('a', { class: 'logo', href: '/shops' }, 'EarnOn', h('b', null, 'Campus')),
        h('a', { class: 'cartlink', href: '/cart', 'aria-label': 'Cart' }, icon('cart', 30), count, h('span', null, 'Cart'))),
      form))
  }

  function categoryStrip(active, onPick) {
    const link = (label, value) => h('a', {
      href: value ? '/shops?c=' + encodeURIComponent(value) : '/shops',
      class: (active || null) === (value || null) ? 'on' : null,
      onclick: onPick ? (e) => { e.preventDefault(); onPick(value) } : null,
    }, label)
    return h('nav', { class: 'cats', 'aria-label': 'Categories' }, link('All', null), CATEGORIES.map((c) => link(c, c)))
  }

  const strip = () => h('div', { class: 'strip' }, h('div', { class: 'wrap' }, 'Students and local sellers · Pay the seller by EcoCash · Your order goes to them on WhatsApp'))

  function footer() {
    return h('footer', { class: 'foot' },
      h('div', null, appUrl ? h('a', { href: appUrl }, 'Sell on campus — get the EarnOnCampus app') : 'EarnOnCampus · buy and sell on campus'),
      h('div', { class: 'note' }, h('a', { href: '/legal/privacy.html' }, 'Privacy')))
  }

  function showLoading(chrome) {
    const p = h('p', { class: 'status' }, 'Loading…')
    render(chrome, p)
    const t = setTimeout(() => { p.textContent = 'Still loading — the first visit of the day can take up to a minute.' }, 5000)
    return () => clearTimeout(t)
  }
  const errorView = (message, retry) => h('div', { class: 'empty' },
    h('p', null, message), h('button', { class: 'btn plain', type: 'button', onclick: retry }, 'Try again'))

  let toastTimer
  function toast(text, linkText, href) {
    document.querySelector('.toast')?.remove()
    const t = h('div', { class: 'toast', role: 'status' }, h('span', null, text), linkText ? h('a', { href }, linkText) : null)
    document.body.append(t)
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => t.remove(), 3500)
  }

  // ── Product card ───────────────────────────────────────────────────────────
  // The add control turns into a − n + stepper once the item is in the cart.
  function cartControl(item, shop, { full = true, onChange } = {}) {
    const box = h('div', { class: 'act' })
    const draw = () => {
      box.textContent = ''
      const n = cart.qty(shop.slug, item.id)
      if (!n) {
        box.append(h('button', {
          class: 'btn' + (full ? ' full' : ''), type: 'button',
          onclick: () => { cart.set(shop, item, 1); draw(); onChange?.(); toast('Added to cart', 'View cart →', '/cart') },
        }, 'Add to cart'))
      } else {
        box.append(h('div', { class: 'qty' },
          h('button', { type: 'button', 'aria-label': 'Remove one', onclick: () => { cart.set(shop, item, n - 1); draw(); onChange?.() } }, n === 1 ? '🗑' : '−'),
          h('span', { 'aria-live': 'polite' }, String(n)),
          h('button', { type: 'button', 'aria-label': 'Add one', onclick: () => { cart.set(shop, item, n + 1); draw(); onChange?.() } }, '+')))
      }
    }
    draw()
    return box
  }

  function productCard(item, shop, opts = {}) {
    const link = '/p/' + encodeURIComponent(item.id)
    const isService = item.type === 'service'
    return h('article', { class: 'card' },
      h('a', { class: 'imgwrap', href: link, 'aria-label': item.name },
        item.image ? h('img', { src: item.image, alt: '', loading: opts.eager ? 'eager' : 'lazy' }) : h('span', { class: 'emoji' }, item.emoji || '🛍️')),
      h('div', { class: 'cardbody' },
        h('a', { class: 'title', href: link }, item.name),
        isService ? h('span', { class: 'svc' }, 'Service') : null,
        price(item.price, { from: isService }),
        item.ordered >= 2 ? h('div', { class: 'social' }, `${item.ordered} ordered`) : null,
        item.campuses && item.campuses.length ? h('div', { class: 'soldby' }, '📍 ' + item.campuses.join(', ')) : null,
        opts.hideShop ? null : h('div', { class: 'soldby' }, 'Sold by ', h('a', { href: '/s/' + encodeURIComponent(shop.slug) }, shop.name), shop.verified ? h('span', { class: 'tick', title: 'Verified seller' }, ' ✓') : null),
        // Services are priced "from $X": never checked out at that figure.
        // The buyer asks, and the two of them agree the price.
        isService
          ? (shop.whatsapp ? h('div', { class: 'act' }, h('a', { class: 'btn plain full', href: waLink(shop.whatsapp, askText(item, shop.name)), target: '_blank', rel: 'noopener' }, 'Ask on WhatsApp')) : null)
          : cartControl(item, shop, opts)))
  }

  // Buyers jump to WhatsApp and back; cheap phones often reload the tab when
  // they return. Keep the payment details for recent orders on screen.
  const LAST_PREFIX = 'eoc:last:'
  function recentOrderBanners(onlySlug) {
    const cutoff = Date.now() - 6 * 60 * 60 * 1000
    return store.keys().filter((k) => k.startsWith(LAST_PREFIX) && (!onlySlug || k === LAST_PREFIX + onlySlug)).map((k) => {
      const last = store.get(k)
      if (!last || (last.at || 0) < cutoff) return null
      const box = h('div', { class: 'banner' },
        h('div', null, h('strong', null, `Your order from ${last.shopName || 'this shop'}`), ` · ${money(last.total)} · ref ${last.reference}`),
        last.ecocashNumber ? h('div', null, `Pay by EcoCash to ${last.ecocashNumber}${last.ecocashName ? ' (' + last.ecocashName + ')' : ''}.`) : null,
        h('div', { class: 'acts' },
          last.whatsappUrl ? h('a', { class: 'btn go', href: last.whatsappUrl, target: '_blank', rel: 'noopener' }, 'Open WhatsApp again') : null,
          h('button', { class: 'btn plain', type: 'button', onclick: () => { store.del(k); box.remove() } }, 'Hide')))
      return box
    })
  }

  // ── Home: every item, search, categories ───────────────────────────────────
  async function homePage() {
    const params = new URLSearchParams(location.search)
    let q = params.get('q') || ''
    let cat = params.get('c') || null
    let campus = params.get('campus') || store.get('eoc:campus') || null

    const stop = showLoading(header({ q }))
    let products, sellers
    try {
      [{ products }, { sellers }] = await Promise.all([api('/products'), api('/sellers'), loadCampuses()])
    } catch (e) { stop(); return render(header({ q }), errorView(e.message, homePage)) }
    stop()

    // Campuses with something on sale (plus the one chosen), busiest first.
    const counts = {}
    for (const p of products) for (const k of p.campuses || []) counts[k] = (counts[k] || 0) + 1
    if (campus && !counts[campus]) counts[campus] = 0
    const campusSel = h('select', { class: 'campussel', 'aria-label': 'Campus' },
      h('option', { value: '' }, 'All campuses'),
      Object.keys(counts).sort((a, b) => counts[b] - counts[a] || a.localeCompare(b)).map((k) =>
        h('option', { value: k, selected: k === campus || null }, `${campusName(k)}${k !== campusName(k) ? ' (' + k + ')' : ''} · ${plural(counts[k], 'item')}`)))
    campusSel.addEventListener('change', () => {
      campus = campusSel.value || null
      if (campus) store.set('eoc:campus', campus); else store.del('eoc:campus')
      draw()
    })
    const campusBar = h('div', { class: 'campusbar' }, h('div', { class: 'wrap' }, h('span', null, '📍 Shop at'), campusSel))

    const grid = h('div', { class: 'grid' })
    const title = h('h2', { class: 'sec-title pad' })
    const empty = h('div', { class: 'empty', hidden: true })
    const shopsBand = sellers.length ? h('section', { class: 'band' },
      h('h2', { class: 'sec-title' }, 'Shops on campus'),
      h('div', { class: 'shops' }, sellers.map((s, i) => h('a', { class: 'shopcard', href: '/s/' + encodeURIComponent(s.slug), 'data-campuses': (s.campuses || []).join('|') },
        h('div', { class: 'cover' }, s.cover ? h('img', { src: s.cover, alt: '', loading: i < 4 ? 'eager' : 'lazy' }) : (s.businessName || '?').trim().charAt(0).toUpperCase()),
        h('div', { class: 'nm' }, s.businessName, s.verified ? h('span', { class: 'tick' }, ' ✓') : null),
        h('div', { class: 'sub' }, s.category || 'Shop'))))) : null
    let catNav = categoryStrip(cat, pick)

    function inView(p) {
      if (campus && !(p.campuses || []).includes(campus)) return false
      if (cat && p.category !== cat && p.shop.category !== cat) return false
      return true
    }
    // search.js (the app's own search, served at /web/search.js) understands
    // typos, any word order, Shona and Ndebele, and "under $3". If it didn't
    // load, plain text matching still works.
    let narrowedFor = null
    let narrowed = []
    function find() {
      const key = (campus || '') + '|' + (cat || '')
      if (key !== narrowedFor) { narrowed = products.filter(inView); narrowedFor = key }
      if (window.EOCSearch) return window.EOCSearch.searchItems(narrowed, q)
      const needle = q.trim().toLowerCase()
      return { items: narrowed.filter((p) => !needle || [p.name, p.description, p.category, p.shop.name].some((t) => String(t || '').toLowerCase().includes(needle))), partial: false }
    }
    function draw() {
      const { items: rows, partial } = find()
      grid.textContent = ''
      // The first rows are on screen at once: load those photos now, the rest as they scroll in.
      rows.forEach((p, i) => grid.append(productCard(p, p.shop, { eager: i < 6 })))
      const label = q.trim() ? `${partial ? 'Close matches for' : 'Results for'} “${q.trim()}”` : cat || (campus ? `Everything at ${campus}` : 'Everything on campus')
      title.textContent = ''
      title.append(label, h('small', null, plural(rows.length, 'item')))
      if (shopsBand) {
        shopsBand.hidden = Boolean(q.trim() || cat)
        // Only the shops with something at the chosen campus.
        for (const a of shopsBand.querySelectorAll('.shopcard')) a.hidden = Boolean(campus) && !(a.dataset.campuses || '').split('|').includes(campus)
      }
      empty.hidden = rows.length > 0
      empty.textContent = ''
      empty.append(
        h('h2', null, !products.length ? 'Nothing on sale yet' : campus && !q.trim() && !cat ? `Nothing at ${campus} yet` : 'No matching items'),
        h('p', null, products.length ? 'Try another word, or look at every campus.' : 'Shops are opening soon — check back later.'),
        products.length && (q || cat || campus) ? h('button', { class: 'btn plain', type: 'button', onclick: () => { q = ''; cat = null; campus = null; store.del('eoc:campus'); campusSel.value = ''; pick(null) } }, 'See everything') : null)
      const url = new URL(location.href)
      url.search = ''
      if (q.trim()) url.searchParams.set('q', q.trim())
      if (cat) url.searchParams.set('c', cat)
      if (campus) url.searchParams.set('campus', campus)
      history.replaceState(null, '', url)
    }
    function pick(value) {
      cat = value
      const next = categoryStrip(cat, pick)
      catNav.replaceWith(next); catNav = next
      draw()
    }
    const onSearch = (value) => { q = value; draw() }

    render(header({ q, onSearch }), campusBar, catNav, strip(), recentOrderBanners(), shopsBand, title, grid, empty, footer())
    draw()
  }

  // ── Shop page ──────────────────────────────────────────────────────────────
  async function shopPage(slug) {
    const stop = showLoading(header())
    let data
    try { data = await api('/store/' + encodeURIComponent(slug)) } catch (e) {
      stop()
      if (e.status === 404) {
        return render(header(), h('div', { class: 'empty' },
          h('h2', null, 'This shop isn’t open right now'),
          h('p', null, 'It may be closed or no longer selling.'),
          h('a', { class: 'btn', href: '/shops' }, 'See what else is on sale')), footer())
      }
      return render(header(), errorView(e.message, () => shopPage(slug)))
    }
    stop()
    const biz = data.business
    const shop = { slug, name: biz.name, deliveryFee: biz.deliveryFee, whatsapp: biz.whatsapp, verified: biz.verified }
    document.title = `${biz.name} — EarnOnCampus`

    const bar = h('div', { class: 'checkoutbar' })
    const drawBar = () => {
      const n = cart.shopCount(slug)
      bar.hidden = n === 0
      bar.classList.toggle('on', n > 0)
      bar.textContent = ''
      bar.append(h('span', null, h('strong', null, plural(n, 'item')), ` from ${biz.name}`),
        h('a', { class: 'btn', href: '/cart?checkout=' + encodeURIComponent(slug) }, 'Go to checkout'))
    }
    const meta = [biz.location, biz.hours, biz.deliveryFee ? `Delivery ${money(biz.deliveryFee)}` : null].filter(Boolean).join('  ·  ')
    render(
      header(),
      h('section', { class: 'shophead' }, h('div', { class: 'wrap' },
        h('a', { class: 'meta', href: '/shops' }, '‹ All shops'),
        h('h1', null, biz.name),
        biz.tagline ? h('p', null, biz.tagline) : null,
        meta ? h('p', { class: 'meta' }, meta) : null,
        biz.verified ? h('p', { class: 'verified' }, '✓ Verified seller — ID checked by EarnOnCampus') : null,
        !biz.acceptsPayment ? h('p', { class: 'warn' }, 'This shop hasn’t set up EcoCash yet — you’ll arrange payment on WhatsApp.') : null)),
      recentOrderBanners(slug),
      h('h2', { class: 'sec-title pad' }, 'Items', h('small', null, plural(data.menu.length, 'item'))),
      data.menu.length
        ? h('div', { class: 'grid' }, data.menu.map((item, i) => productCard(item, shop, { hideShop: true, onChange: drawBar, eager: i < 6 })))
        : h('div', { class: 'empty' }, h('p', null, 'No items yet.')),
      reportBox(slug, biz.name),
      bar,
      footer(),
    )
    drawBar()
  }

  // ── Product page ───────────────────────────────────────────────────────────
  async function productPage(id) {
    const stop = showLoading(header())
    let data
    try { [data] = await Promise.all([api('/products/' + encodeURIComponent(id)), loadCampuses()]) } catch (e) {
      stop()
      if (e.status === 404) {
        return render(header(), h('div', { class: 'empty' },
          h('h2', null, 'This item isn’t available'),
          h('p', null, 'It may have sold out or been removed.'),
          h('a', { class: 'btn', href: '/shops' }, 'See what else is on sale')), footer())
      }
      return render(header(), errorView(e.message, () => productPage(id)))
    }
    stop()
    const { product: p, shop, more } = data
    const isService = p.type === 'service'
    document.title = `${p.name} — ${shop.name} · EarnOnCampus`
    const shopUrl = '/s/' + encodeURIComponent(shop.slug)

    const qtySel = h('select', { 'aria-label': 'Quantity', id: 'qty' }, Array.from({ length: 10 }, (_, i) => h('option', { value: String(i + 1) }, `Qty: ${i + 1}`)))
    const addQty = (go) => {
      const n = Number(qtySel.value) || 1
      cart.set(shop, p, cart.qty(shop.slug, p.id) + n)
      if (go) location.href = '/cart?checkout=' + encodeURIComponent(shop.slug)
      else toast(`Added ${n} to cart`, 'View cart →', '/cart')
    }
    const buyBox = isService
      ? h('div', { class: 'stack' },
        shop.whatsapp ? h('a', { class: 'btn tall full', href: waLink(shop.whatsapp, askText(p, shop.name)), target: '_blank', rel: 'noopener' }, 'Ask on WhatsApp') : h('p', { class: 'meta' }, 'Contact the shop to book.'),
        h('p', { class: 'secure' }, 'This is a service: you and the seller agree the final price before you pay.'))
      : h('div', { class: 'stack' },
        h('div', { class: 'instock' }, 'Available'),
        qtySel,
        h('button', { class: 'btn tall full', type: 'button', onclick: () => addQty(false) }, 'Add to cart'),
        h('button', { class: 'btn tall full buy', type: 'button', onclick: () => addQty(true) }, 'Buy now'),
        h('p', { class: 'secure' }, 'You pay the seller directly by EcoCash. Your order goes to them on WhatsApp — EarnOnCampus never holds your money.'))

    const meta = [shop.location ? `From ${shop.location}` : null, shop.hours || null].filter(Boolean).join('  ·  ')
    render(
      header(),
      h('div', { class: 'wrap' },
        h('div', { class: 'crumb' }, h('a', { href: shopUrl }, `‹ More from ${shop.name}`)),
        h('section', { class: 'pdp' },
          h('div', { class: 'imgwrap' }, p.image ? h('img', { src: p.image, alt: p.name }) : h('span', { class: 'emoji' }, p.emoji || '🛍️')),
          h('div', null,
            h('h1', null, p.name),
            h('div', { class: 'row' }, h('a', { href: shopUrl }, `Visit ${shop.name}`), shop.verified ? h('span', { class: 'tick' }, '  ✓ Verified seller') : null),
            p.ordered >= 2 ? h('div', { class: 'row social' }, `${p.ordered} ordered on EarnOnCampus`) : null,
            h('hr'),
            price(p.price, { from: isService, big: true }),
            p.campuses && p.campuses.length ? h('div', { class: 'row fact' }, h('b', null, 'Found at'), h('span', null, p.campuses.map(campusName).join(' · '))) : null,
            p.delivery && p.delivery.length
              ? h('div', { class: 'row fact' }, h('b', null, isService ? 'How' : 'Getting it'),
                h('span', null, p.delivery.map((k) => DELIVERY[k] + (isService ? '' : ' · ' + deliveryCost(k, shop.deliveryFee))).join('  /  ')))
              // Older listings, from before sellers chose delivery options.
              : !isService ? h('div', { class: 'row meta' }, shop.deliveryFee ? `+ ${money(shop.deliveryFee)} delivery` : 'No delivery fee — arrange pickup or drop-off with the seller') : null,
            meta ? h('div', { class: 'row meta' }, meta) : null,
            !shop.acceptsPayment && !isService ? h('div', { class: 'row warn' }, 'This shop hasn’t set up EcoCash yet — you’ll arrange payment on WhatsApp.') : null,
            buyBox)),
        p.description ? h('section', { class: 'band about' }, h('h2', null, 'About this item'), h('p', null, p.description)) : null,
        more.length ? h('section', { class: 'band' },
          h('h2', { class: 'sec-title' }, `More from ${shop.name}`),
          h('div', { class: 'hscroll' }, more.map((m) => productCard(m, shop, { hideShop: true })))) : null,
        reportBox(shop.slug, shop.name, p.id)),
      footer(),
    )
  }

  // ── Cart & checkout ────────────────────────────────────────────────────────
  async function cartPage() {
    const params = new URLSearchParams(location.search)
    const stop = showLoading(header())
    // Prices and stock can change after something was added: refresh every
    // shop in the cart first, so the buyer never checks out at a stale total.
    const closed = new Set()
    const c = cart.all()
    await Promise.all(Object.keys(c).map(async (slug) => {
      try {
        const data = await api('/store/' + encodeURIComponent(slug))
        const live = Object.fromEntries(data.menu.map((m) => [m.id, m]))
        const g = c[slug]
        g.shop = { slug, name: data.business.name, deliveryFee: Number(data.business.deliveryFee) || 0 }
        for (const id of Object.keys(g.items)) {
          const m = live[id]
          if (!m || m.type === 'service') delete g.items[id]
          else Object.assign(g.items[id], { name: m.name, price: m.price, image: m.image || null, emoji: m.emoji, delivery: m.delivery || [] })
        }
        if (!Object.keys(g.items).length) delete c[slug]
      } catch (e) {
        if (e.status === 404) closed.add(slug)
      }
    }))
    cart.save(c)
    stop()

    const want = params.get('checkout')
    if (want && cart.all()[want] && !closed.has(want)) return checkoutView(want, true)
    listView()

    function listView() {
      const groups = Object.values(cart.all())
      const total = cart.count()
      render(
        header(),
        h('div', { class: 'wrap' },
          h('h1', { class: 'sec-title pad' }, 'Shopping cart', total ? h('small', null, plural(total, 'item')) : null),
          recentOrderBanners(),
          groups.length ? null : h('div', { class: 'empty' },
            h('h2', null, 'Your cart is empty'),
            h('p', null, 'Find something you like and tap “Add to cart”.'),
            h('a', { class: 'btn', href: '/shops' }, 'Start shopping')),
          groups.length > 1 ? h('p', { class: 'note pad' }, 'Each shop is paid separately by EcoCash, so you check out one shop at a time.') : null,
          groups.map(groupView)),
        footer(),
      )
    }

    function groupView(g) {
      const slug = g.shop.slug
      const items = Object.values(g.items)
      const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0)
      const isClosed = closed.has(slug)
      return h('section', { class: 'cartgroup' },
        h('h2', null, 'From ', h('a', { href: '/s/' + encodeURIComponent(slug) }, g.shop.name)),
        isClosed ? h('p', { class: 'warn' }, 'This shop is closed right now, so these items can’t be ordered.') : null,
        items.map((i) => h('div', { class: 'line' },
          h('a', { class: 'thumb', href: '/p/' + encodeURIComponent(i.id) }, i.image ? h('img', { src: i.image, alt: '' }) : i.emoji || '🛍️'),
          h('div', { class: 'info' },
            h('a', { class: 'title', href: '/p/' + encodeURIComponent(i.id) }, i.name),
            price(i.price),
            h('div', { class: 'ctl' },
              h('div', { class: 'qty' },
                h('button', { type: 'button', 'aria-label': 'Remove one', onclick: () => { cart.set(g.shop, i, i.qty - 1); listView() } }, i.qty === 1 ? '🗑' : '−'),
                h('span', null, String(i.qty)),
                h('button', { type: 'button', 'aria-label': 'Add one', onclick: () => { cart.set(g.shop, i, i.qty + 1); listView() } }, '+')),
              h('button', { class: 'linkbtn', type: 'button', onclick: () => { cart.set(g.shop, i, 0); listView() } }, 'Delete'))))),
        h('div', { class: 'line' }, h('div', { class: 'info' },
          h('div', { class: 'sum' }, h('span', null, `Subtotal (${plural(items.reduce((a, i) => a + i.qty, 0), 'item')})`), h('span', null, money(subtotal))),
          ...(waysToGet(items).length
            // Pick-up or delivery is chosen at checkout; the fee is only for delivery.
            ? [g.shop.deliveryFee ? h('div', { class: 'sum' }, h('span', null, 'Delivery, if you choose it'), h('span', null, money(g.shop.deliveryFee))) : null,
              h('div', { class: 'sum total' }, h('span', null, 'Total'), h('span', null, money(subtotal) + (g.shop.deliveryFee ? '+' : '')))]
            : [g.shop.deliveryFee ? h('div', { class: 'sum' }, h('span', null, 'Delivery'), h('span', null, money(g.shop.deliveryFee))) : null,
              h('div', { class: 'sum total' }, h('span', null, 'Total'), h('span', null, money(subtotal + g.shop.deliveryFee)))]),
          isClosed
            ? h('button', { class: 'btn plain full', type: 'button', onclick: () => { cart.clearShop(slug); listView() } }, 'Remove these items')
            : h('button', { class: 'btn full tall', type: 'button', onclick: () => checkoutView(slug) }, `Checkout with ${g.shop.name}`))))
    }

    function checkoutView(slug, replace) {
      const g = cart.all()[slug]
      if (!g) return listView()
      // Browser Back from checkout should land on the cart, not leave the site.
      if (replace) history.replaceState({ v: 'checkout' }, '', '/cart?checkout=' + encodeURIComponent(slug))
      else history.pushState({ v: 'checkout' }, '', '/cart?checkout=' + encodeURIComponent(slug))
      const items = Object.values(g.items)
      const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0)
      const shopFee = g.shop.deliveryFee || 0
      const ways = waysToGet(items)
      let method = ways.length === 1 ? ways[0] : null // one way: nothing to choose
      // Older listings (no options) pay the shop's fee as before.
      const fee = () => (ways.length ? (FEE_METHODS.includes(method) ? shopFee : 0) : shopFee)
      const needsAddress = () => ways.length > 0 && ADDRESS_METHODS.includes(method)
      const form = Object.assign({ name: '', phone: '', address: '' }, store.get('eoc:me') || {}, { note: '' })
      const err = h('p', { class: 'err', hidden: true })
      const field = (key, label, attrs) => {
        const input = h(attrs.textarea ? 'textarea' : 'input', Object.assign({ class: 'field', id: 'f-' + key, value: form[key] }, attrs, { textarea: null }))
        input.addEventListener('input', () => { form[key] = input.value })
        return [h('label', { for: 'f-' + key }, label), input]
      }
      const place = h('button', { class: 'btn full tall buy', type: 'button' })
      const feeRow = h('div', { class: 'sum' })
      const totalRow = h('div', { class: 'sum total' })
      const [addrLabel, addrInput] = field('address', 'Where to deliver (optional)', { maxlength: '200', placeholder: 'Res block and room, or a meet-up spot' })
      const addrBox = h('div', null, addrLabel, addrInput)
      function refresh() {
        const f = fee()
        feeRow.textContent = ''
        if (f) feeRow.append(h('span', null, 'Delivery'), h('span', null, money(f)))
        else if (method === 'courier') feeRow.append(h('span', null, 'Courier'), h('span', null, 'agreed with the seller'))
        feeRow.hidden = !f && method !== 'courier'
        totalRow.textContent = ''
        totalRow.append(h('span', null, 'Total'), h('span', null, money(subtotal + f)))
        place.textContent = `Place order · ${money(subtotal + f)}`
        // Pick-up needs no address; delivery needs one.
        addrBox.hidden = ways.length > 0 && !needsAddress()
        if (needsAddress()) { addrLabel.textContent = 'Where to deliver'; addrInput.placeholder = ADDRESS_HINT[method] }
      }
      const waysBox = ways.length ? h('section', { class: 'cartgroup' },
        h('h2', null, 'How do you want it?'),
        ways.map((k) => {
          const input = h('input', { type: 'radio', name: 'way', value: k, id: 'way-' + k, checked: method === k || null })
          input.addEventListener('change', () => { method = k; err.hidden = true; refresh() })
          return h('label', { class: 'way', for: 'way-' + k }, input, h('span', null, DELIVERY[k]), h('small', null, deliveryCost(k, shopFee)))
        })) : null
      place.addEventListener('click', async () => {
        err.hidden = true
        if (ways.length && !method) { err.textContent = 'Choose how you want to get your order.'; err.hidden = false; return }
        if (!form.name.trim() || !form.phone.trim()) { err.textContent = 'Please enter your name and phone number.'; err.hidden = false; return }
        if (needsAddress() && !form.address.trim()) { err.textContent = 'Tell the seller where to deliver.'; err.hidden = false; return }
        place.disabled = true
        place.textContent = 'Placing your order…'
        try {
          const result = await api(`/store/${encodeURIComponent(slug)}/order`, {
            method: 'POST',
            body: {
              items: items.map((i) => ({ id: i.id, qty: i.qty })),
              customer: ways.length && !needsAddress() ? Object.assign({}, form, { address: '' }) : form,
              fulfilment: ways.length ? method : undefined,
            },
          })
          store.set('eoc:me', { name: form.name, phone: form.phone, address: form.address })
          store.set(LAST_PREFIX + slug, Object.assign({ at: Date.now(), shopName: g.shop.name }, result))
          cart.clearShop(slug)
          placedView(g.shop, result)
        } catch (e) {
          err.textContent = e.message; err.hidden = false
          place.disabled = false
          refresh()
        }
      })
      render(
        header(),
        h('div', { class: 'wrap' },
          h('div', { class: 'crumb' }, h('a', { href: '/cart', onclick: (e) => { e.preventDefault(); history.back() } }, '‹ Back to cart')),
          h('section', { class: 'cartgroup' },
            h('h2', null, `Checkout · ${g.shop.name}`),
            items.map((i) => h('div', { class: 'sum' }, h('span', null, `${i.qty} × ${i.name}`), h('span', null, money(i.price * i.qty)))),
            feeRow,
            totalRow),
          waysBox,
          h('section', { class: 'cartgroup' },
            h('h2', null, 'Your details'),
            h('p', { class: 'note' }, 'Sent to the seller so they can deliver or arrange pickup.'),
            field('name', 'Full name', { autocomplete: 'name', maxlength: '80', placeholder: 'Tendai Moyo' }),
            field('phone', 'Phone number', { type: 'tel', autocomplete: 'tel', maxlength: '30', placeholder: '077 123 4567' }),
            addrBox,
            field('note', 'Note for the seller (optional)', { textarea: true, maxlength: '300', placeholder: 'No chilli please' }),
            err,
            h('div', { class: 'stack' }, place),
            h('p', { class: 'secure' }, 'Next you’ll see the seller’s EcoCash number. You pay them directly — EarnOnCampus never holds your money.'))),
        footer(),
      )
      refresh()
      window.scrollTo(0, 0)
    }

    function placedView(shop, r) {
      history.replaceState({ v: 'placed' }, '', '/cart')
      render(
        header(),
        h('div', { class: 'wrap' },
          h('section', { class: 'cartgroup done' },
            h('h2', null, '✓ Order placed'),
            h('p', null, `${shop.name} · ref ${r.reference}`),
            r.ecocashNumber
              ? [
                h('p', null, `Now send ${money(r.total)} by EcoCash to`),
                h('div', { class: 'eco' },
                  h('div', { class: 'num' }, r.ecocashNumber),
                  r.ecocashName ? h('div', { class: 'meta' }, r.ecocashName) : null,
                  h('div', { class: 'note' }, 'Dial *151# or use the EcoCash app.')),
              ]
              : h('p', null, `Message the seller on WhatsApp to arrange payment (${money(r.total)}).`),
            r.whatsappUrl
              ? h('div', { class: 'stack' }, h('a', { class: 'btn full tall go', href: r.whatsappUrl, target: '_blank', rel: 'noopener' }, 'Send order on WhatsApp'))
              : h('p', null, 'This shop has no WhatsApp number yet — keep your reference and contact them directly.'),
            h('p', { class: 'note' }, 'Send proof of payment on WhatsApp so they confirm and deliver.')),
          Object.keys(cart.all()).length
            ? h('div', { class: 'pad' }, h('a', { class: 'btn full plain', href: '/cart' }, `Back to cart (${plural(cart.count(), 'item')} from other shops)`))
            : h('div', { class: 'pad' }, h('a', { class: 'btn full plain', href: '/shops' }, 'Continue shopping'))),
        footer(),
      )
      window.scrollTo(0, 0)
    }

    window.addEventListener('popstate', () => { if (!new URLSearchParams(location.search).get('checkout')) listView() })
  }

  // ── Report a shop ──────────────────────────────────────────────────────────
  function reportBox(slug, shopName, productId = '') {
    const reasons = [['scam', 'Scam or fraud'], ['not-as-described', 'Not as described'], ['offensive', 'Offensive content'], ['illegal', 'Illegal items'], ['other', 'Something else']]
    const reason = h('select', { class: 'field', id: 'r-reason' }, reasons.map(([k, l]) => h('option', { value: k }, l)))
    const detail = h('textarea', { class: 'field', id: 'r-detail', maxlength: '500', placeholder: 'What happened? (optional)' })
    const msg = h('p', { class: 'err', hidden: true })
    const send = h('button', { class: 'btn plain', type: 'button' }, 'Send report')
    const box = h('details', { class: 'report wrap' },
      h('summary', null, productId ? 'Report this item' : 'Report this shop'),
      h('label', { for: 'r-reason' }, 'Reason'), reason,
      h('label', { for: 'r-detail' }, 'Details'), detail,
      msg, h('div', { class: 'stack' }, send))
    send.addEventListener('click', async () => {
      send.disabled = true
      try {
        await api('/report', { method: 'POST', body: { slug, productId, reason: reason.value, detail: detail.value } })
        box.replaceWith(h('p', { class: 'note pad' }, `Thank you. We’ve received your report about ${shopName} and will look into it.`))
      } catch (e) {
        msg.textContent = e.message; msg.hidden = false; send.disabled = false
      }
    })
    return box
  }

  // Keep the cart count right when the cart changes in another tab.
  window.addEventListener('storage', (e) => { if (e.key === CART_KEY) refreshCartCount() })

  const path = location.pathname
  let m
  if ((m = path.match(/^\/s\/([^/]+)\/?$/))) shopPage(decodeURIComponent(m[1]))
  else if ((m = path.match(/^\/p\/([^/]+)\/?$/))) productPage(decodeURIComponent(m[1]))
  else if (/^\/cart\/?$/.test(path)) cartPage()
  else homePage()
})()
