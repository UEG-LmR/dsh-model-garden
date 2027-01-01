// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import vm from 'node:vm'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const bundleCode = readFileSync(path.join(root, 'client.js'), 'utf8')

/**
 * Zero-dependency smoke tests for the prebuilt client bundle (client.js).
 *
 * Provides a miniature React-compatible hook runtime and DOM implementation:
 * - Function components get stable per-path hook bags and persist across renders.
 * - Commit order mirrors React: render vnodes -> reconcile DOM -> attach refs -> run effects.
 * - DocumentPortal behaves like the host's createDocumentPortal: wrapper div in the
 *   tree plus document-level capture keydown listener invoking onKeyDownCapture.
 */
function createHarness({ localeLang = 'zh', selectImpl, overrides = {}, useRealPortal = false } = {}) {
  const bags = new Map()
  let currentBag = null
  let pendingEffects = []
  let dirty = false
  let idCounter = 0

  const docListeners = new Map()
  const winListeners = new Map()
  const storage = new Map()
  const timers = []
  let timerSeq = 0

  const addListener = (map, type, fn, opts) => {
    const capture = typeof opts === 'object' && opts !== null ? Boolean(opts.capture) : Boolean(opts)
    const key = `${type}:${capture ? 1 : 0}`
    if (!map.has(key)) map.set(key, new Set())
    map.get(key).add(fn)
  }
  const removeListener = (map, type, fn, opts) => {
    const capture = typeof opts === 'object' && opts !== null ? Boolean(opts.capture) : Boolean(opts)
    map.get(`${type}:${capture ? 1 : 0}`)?.delete(fn)
  }

  class FakeElement {
    constructor(tag = 'div') {
      this.tagName = String(tag).toUpperCase()
      this.nodeType = 1
      this.className = ''
      this.attrs = {}
      this.style = { setProperty() {} }
      this.textContent = ''
      this.scrollTop = 0
      this.scrollHeight = 400
      this.clientHeight = 400
      this.isConnected = true
      this.parentNode = null
      this.children = []
      this.ownerDocument = null
    }
    getAttribute(name) { return name in this.attrs ? this.attrs[name] : null }
    setAttribute(name, value) { this.attrs[name] = String(value) }
    removeAttribute(name) { delete this.attrs[name] }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child)
      child.parentNode = this
      child.isConnected = true
      this.children.push(child)
      return child
    }
    removeChild(child) {
      const idx = this.children.indexOf(child)
      if (idx >= 0) this.children.splice(idx, 1)
      child.parentNode = null
      child.isConnected = false
      return child
    }
    contains(other) {
      let cur = other
      while (cur) {
        if (cur === this) return true
        cur = cur.parentNode
      }
      return false
    }
    addEventListener() {}
    removeEventListener() {}
    getBoundingClientRect() { return { left: 100, top: 700, width: 800, height: 28, bottom: 728 } }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null }
    querySelectorAll(sel) {
      const out = []
      const visit = node => {
        for (const child of node.children) {
          if (matchesSelector(child, sel)) out.push(child)
          visit(child)
        }
      }
      visit(this)
      return out
    }
    focus() { fakeDocument.activeElement = this }
    scrollIntoView() {}
    matches() { return false }
  }

  function matchesSelector(node, sel) {
    if (!node || !node.tagName) return false
    if (sel.startsWith('[data-row-key="')) {
      const key = sel.slice('[data-row-key="'.length, -2)
      return node.getAttribute('data-row-key') === key
    }
    if (sel === '[role="alertdialog"]') return node.getAttribute('role') === 'alertdialog'
    if (sel === 'button:not([disabled])') return node.tagName === 'BUTTON' && !node.getAttribute('disabled')
    if (sel.startsWith('.')) return String(node.className || '').split(/\s+/).includes(sel.slice(1))
    return false
  }

  const fakeDocument = {
    activeElement: null,
    body: new FakeElement('body'),
    head: new FakeElement('head'),
    createElement: tag => new FakeElement(tag),
    addEventListener(type, fn, opts) { addListener(docListeners, type, fn, opts) },
    removeEventListener(type, fn, opts) { removeListener(docListeners, type, fn, opts) },
  }
  fakeDocument.body.ownerDocument = fakeDocument
  fakeDocument.head.ownerDocument = fakeDocument

  function allDomNodes() {
    const out = []
    const visit = node => {
      if (!node || node.tagName === '#text') return
      out.push(node)
      for (const child of node.children) visit(child)
    }
    visit(fakeDocument.body)
    return out
  }

  function textOf(node) {
    if (node == null) return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(textOf).join('')
    if (node.tagName) {
      return (node.textContent || '') + node.children.map(textOf).join('')
    }
    return textOf(node.props?.children || [])
  }

  const React = {
    createElement: (type, props, ...children) => ({
      type,
      props: { ...(props || {}), children: children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false) },
    }),
    useState(init) {
      const i = currentBag.cursor++
      if (!(i in currentBag.state)) currentBag.state[i] = typeof init === 'function' ? init() : init
      const bag = currentBag
      const set = next => {
        const value = typeof next === 'function' ? next(bag.state[i]) : next
        if (!Object.is(value, bag.state[i])) {
          bag.state[i] = value
          dirty = true
        }
      }
      return [currentBag.state[i], set]
    },
    useRef(init) {
      const i = currentBag.cursor++
      if (!(i in currentBag.refs)) currentBag.refs[i] = { current: init }
      return currentBag.refs[i]
    },
    useMemo(fn, deps) {
      const i = currentBag.cursor++
      const prev = currentBag.memo[i]
      if (!prev || !deps || deps.length !== prev.deps.length || deps.some((d, j) => !Object.is(d, prev.deps[j]))) {
        currentBag.memo[i] = { value: fn(), deps }
      }
      return currentBag.memo[i].value
    },
    useCallback(fn, deps) { return React.useMemo(() => fn, deps) },
    useEffect(fn, deps) {
      const i = currentBag.cursor++
      const prev = currentBag.effects[i]
      if (!prev || !deps || deps.length !== prev.deps.length || deps.some((d, j) => !Object.is(d, prev.deps[j]))) {
        const bag = currentBag
        pendingEffects.push(() => {
          if (bag.effects[i]?.cleanup) bag.effects[i].cleanup()
          const cleanup = fn()
          bag.effects[i] = { deps, cleanup: typeof cleanup === 'function' ? cleanup : null }
        })
        currentBag.effects[i] = { deps, cleanup: prev?.cleanup || null }
      }
    },
    useLayoutEffect(fn, deps) { React.useEffect(fn, deps) },
    useId() {
      const i = currentBag.cursor++
      if (!(i in currentBag.ids)) currentBag.ids = {}
      if (!(i in currentBag.ids)) currentBag.ids[i] = `dmg-test-${++idCounter}`
      return currentBag.ids[i]
    },
    useSyncExternalStore(_sub, get) { currentBag.cursor++; return get() },
  }

  // Mimics the host createDocumentPortal: wrapper div on document.body + document-level keydown listeners.
  function DocumentPortal({ children, onKeyDownCapture }) {
    React.useEffect(() => {
      if (typeof onKeyDownCapture !== 'function') return undefined
      const listener = event => onKeyDownCapture(event)
      fakeDocument.addEventListener('keydown', listener, true)
      return () => fakeDocument.removeEventListener('keydown', listener, true)
    }, [onKeyDownCapture])
    return React.createElement('div', { 'data-document-portal': '' }, children)
  }

  function flushEffects() {
    let guard = 0
    while (pendingEffects.length > 0) {
      if (++guard > 50) throw new Error('effect loop')
      const batch = pendingEffects
      pendingEffects = []
      for (const run of batch) run()
    }
  }

  // Resolve function components recursively with stable hook bags keyed by tree path.
  function resolveTree(vnode, keyPath = 'root') {
    if (vnode === null || vnode === undefined || typeof vnode === 'boolean') return []
    if (typeof vnode === 'string' || typeof vnode === 'number') return [String(vnode)]
    if (Array.isArray(vnode)) {
      const out = []
      vnode.forEach((child, index) => {
        const childKey = child && typeof child === 'object' && child.key !== undefined
          ? `${keyPath}.${index}[${String(child.key)}]`
          : `${keyPath}.${index}`
        out.push(...resolveTree(child, childKey))
      })
      return out
    }
    if (typeof vnode.type === 'function') {
      const bagKey = `${keyPath}::${vnode.type.name || 'Anon'}`
      if (!bags.has(bagKey)) {
        bags.set(bagKey, { state: [], refs: [], memo: [], effects: [], ids: {}, cursor: 0, prevChildVnodes: [] })
      }
      const bag = bags.get(bagKey)
      bag.childRerender = null
      const prevBag = currentBag
      currentBag = bag
      bag.cursor = 0
      let output
      try {
        output = vnode.type(vnode.props)
      } finally {
        currentBag = prevBag
      }
      return resolveTree(output, `${bagKey}>out`)
    }
    const nextProps = { ...vnode.props }
    nextProps.children = resolveTree(nextProps.children || [], `${keyPath}>${vnode.type}`)
    return [{ type: vnode.type, key: vnode.key, props: nextProps }]
  }

  // Reconcile resolved host vnodes into persistent DOM nodes (keyed by tree position + type + vnode key).
  const domSlots = new Map()
  function reconcile(parent, vnodes) {
    const nextChildren = []
    const usedSlots = new Set()
    vnodes.forEach((vn, index) => {
      if (typeof vn === 'string') {
        const textNode = new FakeElement('#text')
        textNode.ownerDocument = fakeDocument
        textNode.textContent = vn
        textNode.parentNode = parent
        nextChildren.push(textNode)
        return
      }
      const slotKey = `${parent.__path || 'root'}/${index}:${vn.key !== undefined ? `k:${String(vn.key)}` : vn.type}:${vn.props?.className || vn.props?.role || ''}`
      let dom = domSlots.get(slotKey)
      if (!dom) {
        dom = new FakeElement(vn.type)
        dom.ownerDocument = fakeDocument
        dom.__path = slotKey
        domSlots.set(slotKey, dom)
      }
      usedSlots.add(slotKey)
      // Preserve child DOM identities for focus retention: reconcile children in place.
      dom.className = vn.props.className || ''
      dom.attrs = {}
      dom.__vnode = vn
      for (const [k, v] of Object.entries(vn.props)) {
        if (k === 'children' || k === 'ref' || k.startsWith('on')) continue
        if (v === undefined || v === null || v === false) continue
        dom.attrs[k] = v === true ? 'true' : v
      }
      if (dom.__vnode.props.ref && typeof dom.__vnode.props.ref === 'object') {
        dom.__vnode.props.ref.current = dom
      }
      if (dom.parentNode !== parent) {
        if (dom.parentNode) dom.parentNode.removeChild(dom)
        dom.parentNode = parent
        parent.children.push(dom)
      }
      reconcile(dom, vn.props.children || [])
      nextChildren.push(dom)
    })
    // Remove stale children of this parent that were not re-emitted in this pass.
    for (const child of [...parent.children]) {
      if (!nextChildren.includes(child)) {
        child.isConnected = false
        child.parentNode = null
        parent.children.splice(parent.children.indexOf(child), 1)
      }
    }
    parent.children = nextChildren
    for (const textNode of nextChildren.filter(c => c.tagName === '#text')) {
      if (!parent.children.includes(textNode)) parent.children.push(textNode)
    }
  }

  const rootMount = new FakeElement('div')
  rootMount.ownerDocument = fakeDocument
  rootMount.__path = 'app-root'
  fakeDocument.body.appendChild(rootMount)

  let loadedModuleDef = null
  const sandbox = {
    window: {
      __ModuleLoader__: { load(def) { loadedModuleDef = def } },
      localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) },
      innerWidth: 1440,
      innerHeight: 900,
      addEventListener(type, fn, opts) { addListener(winListeners, type, fn, opts) },
      removeEventListener(type, fn, opts) { removeListener(winListeners, type, fn, opts) },
    },
    document: fakeDocument,
    Element: FakeElement,
    CSS: { escape: s => String(s) },
    ResizeObserver: undefined,
    requestAnimationFrame: fn => { queueMicrotask(fn); return 1 },
    cancelAnimationFrame() {},
    setTimeout(fn, ms) { const id = ++timerSeq; timers.push({ id, fn, ms }); return id },
    clearTimeout(id) { const idx = timers.findIndex(t => t.id === id); if (idx >= 0) timers.splice(idx, 1) },
    console,
  }
  sandbox.window.document = fakeDocument
  sandbox.globalThis = sandbox
  vm.createContext(sandbox)
  vm.runInContext(bundleCode, sandbox, { filename: 'client.js' })
  assert.ok(loadedModuleDef, 'client.js called window.__ModuleLoader__.load')

  const mod = loadedModuleDef.factory(spec => {
    assert.equal(spec, 'react')
    return React
  })

  let component = null
  let baseProps = null
  const selectedCalls = []
  const teamCalls = []
  let selectHandler = selectImpl || null
  let teamHandler = null
  let dicts = null
  const snapshot = {
    groups: [
      {
        id: 'deepseek-account',
        name: 'DeepSeek',
        models: [
          { id: 'ds-v4', name: 'DeepSeek-V4', reasoning: { efforts: [{ id: 'high', name: 'High' }, { id: 'max', name: 'Max' }], defaultEffort: 'high' } },
          { id: 'ds-flash', name: 'DeepSeek-Flash' },
        ],
      },
      { id: 'openai', name: 'OpenAI', models: [{ id: 'gpt-5', name: 'GPT-5' }] },
    ],
    current: { provider: 'deepseek-account', model: 'ds-v4', reasoningEffort: 'high' },
    status: 'ready',
    pending: null,
    error: null,
    failures: [],
    retainedEffort: undefined,
  }
  const directory = { subscribe() { return () => {} }, getSnapshot: () => snapshot }

  mod.apply({
    effect(fn) { fn() },
    locale: { register(ns, d) { if (ns === 'model-garden') dicts = d }, resolveText: t => t },
    inject(_names, cb) {
      cb({
        locale: { resolveText: t => t },
        slots: {
          inject(_slot, fn) { fn() },
          register(opts, comp) {
            component = comp
            baseProps = opts.inject('session-1')
          },
        },
        modelDirectories: {
          directoryFor: () => ({
            store: directory,
            load: () => Promise.resolve(),
            select: sel => (selectHandler ? selectHandler(sel) : Promise.resolve({ ok: true })),
          }),
        },
        sessions: { subagentAddress: () => undefined },
        remote: { agentTeams: { setEnabled: (sid, enabled) => (teamHandler ? teamHandler(sid, enabled) : Promise.resolve({ ok: true })) } },
      })
    },
  })

  const t = (key, params) => {
    const dict = (dicts && dicts[localeLang]) || dicts?.en || {}
    let text = dict[key] ?? key
    if (params) for (const [k, v] of Object.entries(params)) text = text.split(`{${k}}`).join(String(v))
    return text
  }

  const props = {
    ...baseProps,
    sessionId: 'session-1',
    locked: false,
    available: true,
    t,
    select: sel => {
      selectedCalls.push(sel)
      return selectHandler ? selectHandler(sel) : Promise.resolve({ ok: true })
    },
    selectTeamMode: async (sid, enabled) => {
      teamCalls.push([sid, enabled])
      return teamHandler ? teamHandler(sid, enabled) : null
    },
    useSession: () => false,
    useSessions: () => undefined,
    useProjection: key => (key === 'agentTeam' ? { enabled: true } : { lastUsed: '2027-01-01T00:00:00Z' }),
    useMobile: () => false,
    useDocumentPortal: () => (useRealPortal ? DocumentPortal : undefined),
    ...overrides,
  }

  function render() {
    for (let pass = 0; pass < 25; pass++) {
      dirty = false
      pendingEffects = []
      // Root component hooks live under a fixed bag key.
      const rootBagKey = 'root::ModelGarden'
      if (!bags.has(rootBagKey)) bags.set(rootBagKey, { state: [], refs: [], memo: [], effects: [], ids: {}, cursor: 0 })
      const prevBag = currentBag
      currentBag = bags.get(rootBagKey)
      currentBag.cursor = 0
      let tree
      try {
        tree = component(props)
      } finally {
        currentBag = prevBag
      }
      const resolved = resolveTree(tree, 'root-out')
      rootMount.children = []
      reconcile(rootMount, resolved)
      flushEffects()
      if (!dirty) return tree
    }
    throw new Error('render did not settle within 25 passes')
  }

  function queryAll(pred) { return allDomNodes().filter(pred) }
  function byClass(cls) { return queryAll(d => String(d.className).split(/\s+/).includes(cls)) }
  function byAttr(attr, value) { return queryAll(d => d.attrs[attr] === value) }

  function dispatchDoc(type, target, propsInit = {}) {
    let prevented = false
    const event = {
      type,
      target,
      key: propsInit.key,
      shiftKey: false,
      ctrlKey: false,
      isComposing: false,
      keyCode: 0,
      defaultPrevented: false,
      ...propsInit,
      preventDefault() { prevented = true; event.defaultPrevented = true },
      stopPropagation() {},
    }
    for (const phase of ['1', '0']) {
      for (const fn of [...(docListeners.get(`${type}:${phase}`) || [])]) fn(event)
    }
    // Non-Portal branch attaches onKeyDownCapture as a React prop on a wrapper div.
    // Simulate React root-level capture delegation by walking target -> root ancestors.
    if (type === 'keydown' && (docListeners.get('keydown:1') || new Set()).size === 0) {
      const chain = []
      let cur = target
      while (cur) { chain.push(cur); cur = cur.parentNode }
      for (const node of chain.reverse()) {
        const handler = node.__vnode?.props?.onKeyDownCapture
        if (typeof handler === 'function') handler(event)
      }
    }
    return { prevented, defaultPrevented: event.defaultPrevented }
  }

  function fireKey(target, key, extra = {}) {
    render()
    const res = dispatchDoc('keydown', target, { key, ...extra })
    render()
    return res
  }

  function clickDom(dom) {
    render()
    dom.__vnode.props.onClick({ target: dom, currentTarget: dom, preventDefault() {} })
    return render()
  }

  return {
    props,
    t,
    render,
    byClass,
    byAttr,
    queryAll,
    textOf,
    selectedCalls,
    teamCalls,
    timers,
    setSelectHandler(fn) { selectHandler = fn },
    setTeamHandler(fn) { teamHandler = fn },
    activeElement: () => fakeDocument.activeElement,
    makeOutsideNode: tag => {
      const el = new FakeElement(tag)
      el.ownerDocument = fakeDocument
      return el
    },
    fireKey,
    clickDom,
    dispatchDoc,
    runTimers(maxMs = Infinity) {
      const due = timers.filter(timer => timer.ms <= maxMs)
      for (const timer of due) {
        const idx = timers.indexOf(timer)
        if (idx >= 0) timers.splice(idx, 1)
        timer.fn()
      }
      render()
    },
    flushPromises: () => new Promise(resolve => setTimeout(resolve, 5)),
  }
}

async function openPanel(h) {
  h.render()
  const trigger = h.byClass('dmg-trigger')[0]
  assert.ok(trigger, 'trigger button rendered')
  h.clickDom(trigger)
  await Promise.resolve()
  h.render()
  h.runTimers(20) // focus-search timeout scheduled on open
  assert.ok(h.byClass('dmg-panel')[0], 'panel opened')
}

test('view bundle: trigger renders and hides completely when session is unavailable', () => {
  const h1 = createHarness()
  h1.render()
  assert.equal(h1.byClass('dmg-trigger').length, 1)
  assert.equal(h1.byClass('dmg-panel').length, 0)

  const h2 = createHarness({ overrides: { available: false } })
  assert.equal(h2.render(), null)
})

for (const useRealPortal of [false, true]) {
  test(`view bundle (${useRealPortal ? 'Portal' : 'inline'}): non-modal keyboard isolation (composer, IME, other controls)`, async () => {
    const h = createHarness({ useRealPortal })
    await openPanel(h)

    // Composer outside the panel: keys must not be swallowed and must not close the panel.
    const composer = h.makeOutsideNode('textarea')
    assert.equal(h.fireKey(composer, 'Escape').prevented, false)
    assert.equal(h.fireKey(composer, 'ArrowDown').prevented, false)
    assert.equal(h.byClass('dmg-panel').length, 1, 'panel still open after outside Escape')

    // IME candidate confirmation on search input: Enter / Esc / arrows pass through.
    const searchDom = h.byClass('dmg-search')[0]
    assert.ok(searchDom)
    assert.equal(h.fireKey(searchDom, 'Enter', { isComposing: true }).prevented, false)
    assert.equal(h.fireKey(searchDom, 'Escape', { isComposing: true }).prevented, false)
    assert.equal(h.fireKey(searchDom, 'ArrowDown', { keyCode: 229 }).prevented, false)
    assert.equal(h.selectedCalls.length, 0)
    assert.equal(h.byClass('dmg-panel').length, 1, 'IME Escape must not close panel')

    // Star button, switch and tick buttons keep their own arrow / Enter behavior.
    for (const dom of [h.byClass('dmg-star')[0], h.byClass('dmg-switch')[0], h.byClass('dmg-tick')[0]]) {
      assert.ok(dom)
      assert.equal(h.fireKey(dom, 'ArrowDown').prevented, false)
      assert.equal(h.fireKey(dom, 'ArrowUp').prevented, false)
      assert.equal(h.fireKey(dom, 'Enter').prevented, false)
    }
    assert.equal(h.selectedCalls.length, 0, 'Enter on star/switch/tick must not pick a model')

    // Tab buttons: ArrowDown does not move model highlight, ArrowRight moves scope.
    const tabs = h.byClass('dmg-tab')
    assert.equal(tabs[0].attrs['aria-selected'], 'true')
    assert.equal(h.fireKey(tabs[0], 'ArrowDown').prevented, false)
    assert.equal(h.fireKey(tabs[0], 'ArrowRight').prevented, true)
    const tabsAfter = h.byClass('dmg-tab')
    assert.equal(tabsAfter[1].attrs['aria-selected'], 'true')
    h.clickDom(tabsAfter[0])

    // Search box: ArrowDown starts from the CURRENT model's index (ds-v4 = index 0)
    // or highlightedIndex. Move to ds-flash and select via Enter.
    const searchDom2 = h.byClass('dmg-search')[0]
    h.fireKey(searchDom2, 'ArrowDown')
    h.fireKey(searchDom2, 'ArrowDown')
    assert.equal(h.fireKey(searchDom2, 'Enter').prevented, true)
    assert.equal(h.selectedCalls.length, 1)
    assert.equal(h.selectedCalls[0].model, 'ds-flash')
    await h.flushPromises()
    h.render()
    assert.equal(h.byClass('dmg-panel').length, 0, 'successful model switch closes panel')
  })
}

test('view bundle: focused model row Enter activates that exact row, never a hovered neighbor', async () => {
  const h = createHarness()
  await openPanel(h)
  let rows = h.byAttr('data-model-row', 'true')
  assert.equal(rows.length, 3)
  assert.equal(rows.filter(r => r.attrs.tabIndex === 0).length, 1, 'roving tabindex leaves one Tab stop')
  assert.equal(rows.filter(r => r.attrs.tabIndex === -1).length, 2)

  // Hover row 0, then focus row 1 (ds-flash) and press Enter: must pick row 1.
  rows[0].__vnode.props.onMouseEnter()
  h.render()
  rows = h.byAttr('data-model-row', 'true')
  rows[1].focus()
  assert.equal(h.fireKey(rows[1], 'Enter').prevented, true)
  assert.equal(h.selectedCalls.length, 1)
  assert.equal(h.selectedCalls[0].model, 'ds-flash')

  // ArrowDown on a focused row moves DOM focus along flatRows starting from the focused row.
  await h.flushPromises() // flush requestAnimationFrame from close(true)
  h.render()
  await openPanel(h)
  rows = h.byAttr('data-model-row', 'true')
  rows[2].focus()
  assert.equal(h.fireKey(rows[2], 'ArrowDown').prevented, true)
  assert.equal(h.activeElement(), h.byAttr('data-model-row', 'true')[0], 'ArrowDown from last row wraps focus to first row')
})

test('view bundle: team card labels localized; disable confirm Esc closes only confirm and restores focus', async () => {
  const h = createHarness()
  await openPanel(h)
  assert.equal(h.textOf(h.byClass('dmg-teamOnLabel')[0]), '开')
  assert.equal(h.byClass('dmg-teamOnLabel')[0].attrs['data-on'], 'true')

  const switchDom = h.byClass('dmg-switch')[0]
  switchDom.focus()
  h.clickDom(switchDom)
  assert.ok(h.byAttr('role', 'alertdialog')[0], 'confirmation alertdialog shown when modelSelection.lastUsed exists')

  const cancelBtn = h.byClass('dmg-btn').find(b => h.textOf(b) === h.t('team.confirmNo'))
  assert.ok(cancelBtn)
  assert.equal(h.activeElement(), cancelBtn, 'focus moved into confirmation dialog')
  assert.equal(h.fireKey(cancelBtn, 'Escape').prevented, true)
  assert.equal(h.byAttr('role', 'alertdialog').length, 0)
  assert.equal(h.byClass('dmg-panel').length, 1, 'main panel remains open')
  assert.equal(h.teamCalls.length, 0, 'team not disabled by Esc')
  assert.equal(h.activeElement(), h.byClass('dmg-switch')[0], 'focus returned to team switch')

  // Confirm button uses danger styling and calls selectTeamMode(false).
  h.setTeamHandler(async (_sid, enabled) => {
    props.useProjection = key => (key === 'agentTeam' ? { enabled } : { lastUsed: '2027-01-01T00:00:00Z' })
    return null
  })
  h.clickDom(h.byClass('dmg-switch')[0])
  const dangerBtn = h.byClass('dmg-btnDanger')[0]
  assert.ok(dangerBtn, 'confirm button uses dmg-btnDanger class')
  h.clickDom(dangerBtn)
  await h.flushPromises()
  h.render()
  assert.deepEqual(h.teamCalls[0], ['session-1', false])
})

test('view bundle: failed selection after Escape-closing panel shows viewport live toast', async () => {
  let releaseSelect
  const h = createHarness({
    selectImpl: () => new Promise(resolve => { releaseSelect = resolve }),
  })
  await openPanel(h)
  const row = h.byAttr('data-model-row', 'true')[1]
  h.clickDom(row) // starts async chooseModel -> select() (pending on releaseSelect)
  assert.equal(h.fireKey(row, 'Escape').prevented, true)
  assert.equal(h.byClass('dmg-panel').length, 0)

  releaseSelect({ ok: false, error: { code: 'session/writer-held', message: 'busy' } })
  await h.flushPromises()
  await h.flushPromises()
  h.render()
  assert.equal(h.byClass('dmg-panel').length, 0)
  const toasts = h.byClass('dmg-toast')
  assert.equal(toasts.length, 1, 'toast remains visible after panel closes')
  assert.equal(toasts[0].attrs.role, 'status')
  assert.equal(toasts[0].attrs['aria-live'], 'polite')
  assert.ok(h.textOf(toasts[0]).includes('当前会话已被占用'), `toast text: ${h.textOf(toasts[0])}`)

  // Toast auto-clears after 3200ms.
  h.runTimers(3200)
  assert.equal(h.byClass('dmg-toast').length, 0)
})

test('view bundle: toast promotes to role=status when panel closes during its lifetime', async () => {
  let releaseSelect
  const h = createHarness({
    selectImpl: () => new Promise(resolve => { releaseSelect = resolve }),
  })
  await openPanel(h)
  // Trigger model failure while panel stays OPEN: toast.announce is false initially
  // because in-panel role=alert banner covers announcement; closing panel promotes toast.
  h.clickDom(h.byAttr('data-model-row', 'true')[1])
  releaseSelect({ ok: false, error: { code: 'other', message: 'upstream 500' } })
  await h.flushPromises()
  h.render()
  const toastWhileOpen = h.byClass('dmg-toast')[0]
  assert.ok(toastWhileOpen)
  assert.equal(toastWhileOpen.attrs.role, undefined)

  h.fireKey(h.byClass('dmg-search')[0], 'Escape')
  h.render()
  const toastAfterClose = h.byClass('dmg-toast')[0]
  assert.ok(toastAfterClose, 'toast survives panel close')
  assert.equal(toastAfterClose.attrs.role, 'status')
})

test('view bundle: wheel handler scrolls .dmg-rail (not overflow:hidden wrapper) and respects edges', async () => {
  const h = createHarness({ useRealPortal: true })
  await openPanel(h)

  // Rail ref must be on the actual scrolling element `.dmg-rail`, NOT `.dmg-railWrap`.
  const rails = h.byClass('dmg-rail')
  assert.equal(rails.length, 1)
  const rail = rails[0]
  const wrap = h.byClass('dmg-railWrap')[0]
  assert.ok(wrap)

  // Deliberately leave wrapper metrics un-scrolled (as real CSS overflow:hidden does);
  // only `.dmg-rail` overflows. If railRef were on railWrap, this test would fail.
  wrap.scrollHeight = 300
  wrap.clientHeight = 300
  rail.scrollHeight = 1000
  rail.clientHeight = 300
  rail.scrollTop = 0

  assert.equal(h.dispatchDoc('wheel', rail, { deltaY: -100 }).prevented, false, 'at top scrolling up passes through')
  assert.equal(h.dispatchDoc('wheel', rail, { deltaY: 100 }).prevented, true)
  assert.equal(rail.scrollTop, 100)

  rail.scrollTop = 700 // maxTop = 1000 - 300
  assert.equal(h.dispatchDoc('wheel', rail, { deltaY: 50 }).prevented, false, 'at bottom scrolling down passes through')
  assert.equal(h.dispatchDoc('wheel', rail, { deltaY: 50, ctrlKey: true }).prevented, false, 'Ctrl+wheel passes through')
  assert.equal(h.dispatchDoc('wheel', rail, { deltaY: 0 }).prevented, false, 'horizontal deltaY=0 passes through')

  // Line-mode delta (deltaMode === 1) multiplied by 18px.
  rail.scrollTop = 0
  h.dispatchDoc('wheel', rail, { deltaY: 2, deltaMode: 1 })
  assert.equal(rail.scrollTop, 36)

  // Wheel outside panel passes through untouched.
  const outside = h.makeOutsideNode('div')
  assert.equal(h.dispatchDoc('wheel', outside, { deltaY: 100 }).prevented, false)
})
