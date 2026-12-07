/**
 * Headless smoke test for the background bundle.
 *
 * The plugin is a browser module, so this harness supplies the smallest possible
 * DOM, storage, and timer stubs plus a React stand-in that only needs
 * `createElement`. It then exercises the parts that do not need a React
 * renderer: activation, slot registration, the state actions, the wallpaper
 * layer's DOM output, surface-token overrides, and the rotation clock.
 *
 * Run with: node scripts/smoke.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const bundleRoot = path.resolve(here, '..')

let failures = 0
const check = (label, condition, detail) => {
  if (condition) {
    console.log(`  ok   ${label}`)
  } else {
    failures++
    console.log(`  FAIL ${label}${detail === undefined ? '' : ` — ${detail}`}`)
  }
}

/* -------------------------------------------------------------------- */
/* Stubs                                                                 */
/* -------------------------------------------------------------------- */

const makeClassList = () => {
  const names = new Set()
  return {
    add: (...values) => { for (const value of values) names.add(value) },
    remove: (...values) => { for (const value of values) names.delete(value) },
    contains: value => names.has(value),
    toString: () => Array.from(names).join(' '),
  }
}

const makeElement = (tagName) => {
  const listeners = new Map()
  const node = {
    tagName: String(tagName || 'div').toUpperCase(),
    style: {},
    children: [],
    parentNode: null,
    classList: makeClassList(),
    className: '',
    attributes: {},
    textContent: '',
    setAttribute(name, value) { this.attributes[name] = String(value) },
    getAttribute(name) { return this.attributes[name] },
    removeAttribute(name) { delete this.attributes[name] },
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(handler)
    },
    removeEventListener(type, handler) {
      const list = listeners.get(type) || []
      listeners.set(type, list.filter(item => item !== handler))
    },
    dispatch(type, event) {
      for (const handler of listeners.get(type) || []) handler(event || {})
    },
    appendChild(child) {
      child.parentNode = this
      this.children.push(child)
      return child
    },
    insertBefore(child, reference) {
      child.parentNode = this
      const index = reference ? this.children.indexOf(reference) : -1
      if (index >= 0) this.children.splice(index, 0, child)
      else this.children.push(child)
      return child
    },
    removeChild(child) {
      const index = this.children.indexOf(child)
      if (index >= 0) this.children.splice(index, 1)
      child.parentNode = null
      return child
    },
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this)
    },
    play() { return Promise.resolve() },
    pause() {},
    focus() {},
    click() {},
    get firstChild() { return this.children[0] || null },
  }
  return node
}

const documentStub = {
  head: makeElement('head'),
  body: makeElement('body'),
  documentElement: makeElement('html'),
  hidden: false,
  createElement: tag => makeElement(tag),
  addEventListener() {},
  removeEventListener() {},
  getElementById: () => null,
  querySelector(selector) {
    const wanted = selector.startsWith('.') ? selector.slice(1) : ''
    if (!wanted) return null
    const search = node => {
      for (const child of node.children) {
        if (String(child.className || '').split(/\s+/).includes(wanted)) return child
        const found = search(child)
        if (found) return found
      }
      return null
    }
    return search(this.head) || search(this.body)
  },
}

const storage = new Map()
const localStorageStub = {
  getItem: key => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => { storage.set(key, String(value)) },
  removeItem: key => { storage.delete(key) },
  clear: () => storage.clear(),
  key: index => Array.from(storage.keys())[index] ?? null,
  get length() { return storage.size },
}

const timers = new Map()
const intervals = new Map()
let timerSeq = 0

const RealDate = Date
let fakeNow = RealDate.now()
class FakeDate extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(fakeNow)
    else super(...args)
  }

  static now() { return fakeNow }
}

const windowStub = {
  localStorage: localStorageStub,
  sessionStorage: localStorageStub,
  setTimeout(fn) { const id = ++timerSeq; timers.set(id, fn); return id },
  clearTimeout(id) { timers.delete(id) },
  setInterval(fn) { const id = ++timerSeq; intervals.set(id, fn); return id },
  clearInterval(id) { intervals.delete(id) },
  requestAnimationFrame(fn) { fn(0); return 1 },
  cancelAnimationFrame() {},
  Image: class FakeImage {
    set src(value) {
      this._src = value
      if (typeof this.onload === 'function') this.onload()
    }
  },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
}
windowStub.window = windowStub

let createObjectUrlCount = 0
const urlStub = {
  createObjectURL() { createObjectUrlCount++; return `blob:smoke/${createObjectUrlCount}` },
  revokeObjectURL() {},
}

const warnings = []
const originalWarn = console.warn
console.warn = (...args) => { warnings.push(args.map(String).join(' ')) }

globalThis.window = windowStub
globalThis.document = documentStub
globalThis.localStorage = localStorageStub
globalThis.URL = urlStub
globalThis.Date = FakeDate
Object.defineProperty(globalThis, 'indexedDB', { value: undefined, configurable: true })

/* -------------------------------------------------------------------- */
/* Load the module the way the browser shell does                       */
/* -------------------------------------------------------------------- */

const source = fs.readFileSync(path.join(bundleRoot, 'client.js'), 'utf8')
let factory = null
let declaredId = ''
const loader = {
  load(options) {
    declaredId = options.id
    factory = options.factory
  },
}
windowStub.__ModuleLoader__ = loader

const context = vm.createContext({
  window: windowStub,
  document: documentStub,
  localStorage: localStorageStub,
  URL: urlStub,
  Date: FakeDate,
  crypto: globalThis.crypto,
  console,
  setTimeout: windowStub.setTimeout,
  clearTimeout: windowStub.clearTimeout,
  setInterval: windowStub.setInterval,
  clearInterval: windowStub.clearInterval,
  requestAnimationFrame: windowStub.requestAnimationFrame,
  Image: windowStub.Image,
  Math,
  JSON,
  Object,
  Array,
  Number,
  String,
  Promise,
  Set,
  Map,
  Uint8Array,
  Error,
  RegExp,
  Boolean,
})
context.globalThis = context
vm.runInContext(source, context, { filename: 'client.js' })

check('module registers a factory', typeof factory === 'function', typeof factory)
check('module id matches the package name', declaredId === '@local/dsh-better-background', declaredId)

const React = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useCallback: fn => fn,
  useEffect: () => {},
  useId: () => 'id',
  useMemo: fn => fn(),
  useRef: value => ({ current: value }),
  useState: value => [value, () => {}],
}
const plugin = factory(name => {
  if (name === 'react') return React
  throw new Error(`unexpected require(${name})`)
})

check('plugin exports inject + apply', Array.isArray(plugin.inject) && typeof plugin.apply === 'function')
check('plugin injects slots and locale', plugin.inject.includes('slots') && plugin.inject.includes('locale'))

/* -------------------------------------------------------------------- */
/* A context that records what a real Client context would provide      */
/* -------------------------------------------------------------------- */

const dictionaries = new Map()
const registrations = []
const effects = []
let tokenCalls = []
let disposeTokens = 0

const themeStub = {
  overrideTokens(source, tokens) {
    tokenCalls.push({ source, tokens })
    let active = true
    return () => {
      if (!active) return
      active = false
      disposeTokens++
    }
  },
}

const ctx = {
  get(name) { return name === 'theme' ? themeStub : undefined },
  effect(setup, label) {
    const dispose = setup()
    effects.push({ label, dispose })
    return dispose
  },
  locale: {
    register(namespace, dicts) { dictionaries.set(namespace, dicts); return () => {} },
    bind(namespace) {
      const dicts = dictionaries.get(namespace) || {}
      return key => dicts.zh[key] ?? key
    },
  },
  slots: {
    inject(key, callback) {
      callback()
      return () => {}
    },
    register(options, component) {
      registrations.push({ options, component })
      return () => {}
    },
  },
}

plugin.apply(ctx)

check('registers locale dictionaries', dictionaries.has('betterBackground'))
check('registers the settings section', registrations.some(entry => entry.options.name === 'settings.section' && entry.options.id === 'better-background'))
check('registers the settings nav icon', registrations.some(entry => entry.options.name === 'settings.section.icon' && entry.options.id === 'better-background'))
check('registers no other slot', registrations.length === 2, String(registrations.length))
check('stays out of the sidebar and the main panel', !registrations.some(entry => entry.options.name === 'sidebar.panellist' || entry.options.name === 'main'))
check('installs the stylesheet', documentStub.head.children.some(node => node.attributes['data-dbb'] === 'styles'))

const section = registrations.find(entry => entry.options.name === 'settings.section')
const face = section.options.inject()
check('exposes a store hook and actions', typeof face.hooks.betterBackground.getSnapshot === 'function' && typeof face.actions.saveBackground === 'function')

const store = face.hooks.betterBackground
const actions = face.actions

const empty = store.getSnapshot()
check('starts with an empty library', empty.config.backgrounds.length === 0, JSON.stringify(empty.config.backgrounds))
check('starts enabled in fixed mode', empty.config.enabled === true && empty.config.rotation.mode === 'fixed')

/* -------------------------------------------------------------------- */
/* Library actions                                                      */
/* -------------------------------------------------------------------- */

const first = await actions.saveBackground({ name: 'Night', type: 'color', color: '#112233', fit: 'cover', rotate: true }, null)
check('saves a solid color', first.ok === true, JSON.stringify(first))

let snapshot = store.getSnapshot()
check('selects the first background', snapshot.activeId === first.id, String(snapshot.activeId))
check('persists to localStorage', storage.has('dsh-better-background/state/v1'))

const layer = documentStub.body.children.find(node => node.className === 'dbb-layer')
check('paints a wallpaper layer', Boolean(layer))
check('layer holds one media node', layer ? layer.children.length === 1 : false)
const colorNode = layer ? layer.children[0] : null
check('applies the color', colorNode ? colorNode.style.backgroundColor === '#112233' : false, colorNode && colorNode.style.backgroundColor)

const second = await actions.saveBackground({ name: 'Sea', type: 'color', color: '#00aa88', fit: 'contain', rotate: true }, null)
check('saves a second background', second.ok === true)
check('keeps the active background', store.getSnapshot().activeId === first.id)

const missingFile = await actions.saveBackground({ name: 'Photo', type: 'image', fit: 'cover', rotate: true }, null)
check('refuses an image without media', missingFile.ok === false && missingFile.code === 'file', JSON.stringify(missingFile))

/* -------------------------------------------------------------------- */
/* Display settings                                                     */
/* -------------------------------------------------------------------- */

actions.setDisplay({ blur: 12, brightness: 60, surface: 64 })
snapshot = store.getSnapshot()
check('stores display settings', snapshot.config.display.blur === 12 && snapshot.config.display.brightness === 60 && snapshot.config.display.surface === 64,
  JSON.stringify(snapshot.config.display))
const adjusted = documentStub.body.children.find(node => node.className === 'dbb-layer')
check('applies blur and brightness', adjusted.children[0].style.filter === 'blur(12px) brightness(0.6)', adjusted.children[0].style.filter)
check('expands the layer for the blur radius', adjusted.children[0].style.inset === '-36px', adjusted.children[0].style.inset)

check('overrides theme tokens', tokenCalls.length > 0)
const lastTokens = tokenCalls[tokenCalls.length - 1]
check('token override targets the base surface', Boolean(lastTokens.tokens['--dsw-alias-bg-base']))
check('surface alpha reaches the token', lastTokens.tokens['--dsw-alias-bg-base'].light.includes('64%'), lastTokens.tokens['--dsw-alias-bg-base'].light)
check('token override has both palettes', Boolean(lastTokens.tokens['--dsw-alias-bg-base'].dark))
check('marks the document while a wallpaper is painted', documentStub.documentElement.attributes['data-dbb-background'] === 'on',
  String(documentStub.documentElement.attributes['data-dbb-background']))

/* Control opacity is relative: it changes control aliases without touching the
   two interface aliases that carry the wallpaper-through opacity. */
actions.setDisplay({ controlOpacity: 45 })
snapshot = store.getSnapshot()
check('stores the control opacity', snapshot.config.display.controlOpacity === 45, String(snapshot.config.display.controlOpacity))
let controlTokens = tokenCalls[tokenCalls.length - 1].tokens
check('control alpha reaches the code block', controlTokens['--dsw-alias-markdown-code-block'].light.includes('45%'),
  controlTokens['--dsw-alias-markdown-code-block'].light)
check('control alpha reaches the input box', controlTokens['--dsw-specific-input-major'].light.includes('45%'))
check('control alpha reaches the user bubble', controlTokens['--dsw-specific-bubble'].light.includes('45%'))
check('control alpha has both palettes', Boolean(controlTokens['--dsw-alias-markdown-code-block'].dark))
check('interface alpha stays independent of the control alpha', controlTokens['--dsw-alias-bg-base'].light.includes('64%'),
  controlTokens['--dsw-alias-bg-base'].light)

/* The lower bound used to be 30; 0 must survive normalization and actions. */
actions.setDisplay({ surface: 0 })
snapshot = store.getSnapshot()
check('allows a fully transparent interface', snapshot.config.display.surface === 0, String(snapshot.config.display.surface))
controlTokens = tokenCalls[tokenCalls.length - 1].tokens
check('zero interface alpha reaches the token', controlTokens['--dsw-alias-bg-base'].light.includes('0%'),
  controlTokens['--dsw-alias-bg-base'].light)

/* -------------------------------------------------------------------- */
/* Rotation                                                             */
/* -------------------------------------------------------------------- */

const tick = Array.from(intervals.values())[0]
check('schedules a rotation tick', typeof tick === 'function')

actions.setMode('interval')
actions.setIntervalMinutes(1)
snapshot = store.getSnapshot()
const beforeRotate = snapshot.activeId
check('reports the next switch in timed mode', typeof snapshot.nextSwitchAt === 'number',
  JSON.stringify({ mode: snapshot.config.rotation.mode, next: snapshot.nextSwitchAt, switchedAt: snapshot.config.rotation.switchedAt, cycle: snapshot.config.rotation.cycle }))
check('names the next background', Boolean(snapshot.nextBackground) && snapshot.nextBackground.id !== beforeRotate)

actions.advance()
snapshot = store.getSnapshot()
check('advances on demand', snapshot.activeId !== beforeRotate, `${beforeRotate} -> ${snapshot.activeId}`)

fakeNow += 61000
const beforeTime = store.getSnapshot().activeId
tick()
snapshot = store.getSnapshot()
check('advances to the next background', snapshot.activeId !== beforeTime, `${beforeTime} -> ${snapshot.activeId}`)
check('cycle covers both backgrounds', snapshot.config.rotation.cycle.length === 2, JSON.stringify(snapshot.config.rotation.cycle))

actions.setMode('clock')
snapshot = store.getSnapshot()
check('seeds a schedule', snapshot.config.rotation.rules.length === 2, JSON.stringify(snapshot.config.rotation.rules))
const [morning, evening] = snapshot.config.rotation.rules
const atNine = new FakeDate(2026, 0, 5, 9, 0, 0)
fakeNow = atNine.getTime()
tick()
snapshot = store.getSnapshot()
check('follows the morning rule', snapshot.activeId === morning.backgroundId, `${snapshot.activeId} vs ${morning.backgroundId}`)
fakeNow = new FakeDate(2026, 0, 5, 21, 30, 0).getTime()
tick()
snapshot = store.getSnapshot()
check('follows the evening rule', snapshot.activeId === evening.backgroundId, `${snapshot.activeId} vs ${evening.backgroundId}`)

actions.addRule()
check('adds a time point', store.getSnapshot().config.rotation.rules.length === 3)
const added = store.getSnapshot().config.rotation.rules[2]
actions.updateRule(added.id, { at: '23:15' })
check('edits a time point', store.getSnapshot().config.rotation.rules[2].at === '23:15')
actions.removeRule(added.id)
check('removes a time point', store.getSnapshot().config.rotation.rules.length === 2)

/* -------------------------------------------------------------------- */
/* Enable switch, deletion, reset                                       */
/* -------------------------------------------------------------------- */

actions.setEnabled(false)
snapshot = store.getSnapshot()
check('keeps the definition while disabled', snapshot.config.backgrounds.length === 2 && snapshot.config.enabled === false)
check('clears the wallpaper layer when disabled', !documentStub.body.children.some(node => node.className === 'dbb-layer'))
check('clears the corner marker when disabled', documentStub.documentElement.attributes['data-dbb-background'] === undefined,
  String(documentStub.documentElement.attributes['data-dbb-background']))
check('releases the theme tokens', disposeTokens > 0, String(disposeTokens))

actions.setEnabled(true)
check('repaints when enabled again', documentStub.body.children.some(node => node.className === 'dbb-layer'))

await actions.deleteBackground(second.id)
snapshot = store.getSnapshot()
check('deletes a background', snapshot.config.backgrounds.length === 1, String(snapshot.config.backgrounds.length))
check('keeps the selection valid', snapshot.activeId === first.id, String(snapshot.activeId))

await actions.resetAll()
snapshot = store.getSnapshot()
check('reset clears the library', snapshot.config.backgrounds.length === 0)
check('reset clears the wallpaper', !documentStub.body.children.some(node => node.className === 'dbb-layer'))
check('reset clears stored state', JSON.parse(storage.get('dsh-better-background/state/v1')).backgrounds.length === 0)

/* -------------------------------------------------------------------- */
/* Boot before the theme service exists                                 */
/* -------------------------------------------------------------------- */

/**
 * Activation order between this plugin and the theme owner is not fixed. When
 * the theme service is still missing, the surface override falls back to a
 * stylesheet — which the host presenter's inline token writes would otherwise
 * outrank — and the startup repair pass re-stacks it once the service appears.
 */
storage.clear()
const lateTheme = { available: false, calls: [] }
const lateThemeStub = {
  overrideTokens(source, tokens) {
    lateTheme.calls.push({ source, tokens })
    let active = true
    return () => { if (active) { active = false; disposeTokens++ } }
  },
}
const lateCtx = {
  get(name) { return name === 'theme' && lateTheme.available ? lateThemeStub : undefined },
  effect(setup, label) {
    const dispose = setup()
    effects.push({ label, dispose })
    return dispose
  },
  locale: ctx.locale,
  slots: {
    inject(key, callback) { callback(); return () => {} },
    register(options, component) { registrations.push({ options, component }); return () => {} },
  },
}

plugin.apply(lateCtx)
const lateSection = registrations.filter(entry => entry.options.name === 'settings.section').pop()
const lateActions = lateSection.options.inject().actions
const lateStore = lateSection.options.inject().hooks.betterBackground
const lateSave = await lateActions.saveBackground({ name: 'Late', type: 'color', color: '#2b3a4a', fit: 'cover', rotate: true }, null)
check('boots without the theme service', lateSave.ok === true && lateTheme.calls.length === 0)

const fallbackStyle = documentStub.head.children.find(node => node.attributes['data-dbb'] === 'surface')
check('falls back to a stylesheet surface override', Boolean(fallbackStyle))
check('the fallback outranks inline token writes', (fallbackStyle ? fallbackStyle.textContent : '').includes('!important'))
check('the fallback covers both palettes', (fallbackStyle ? fallbackStyle.textContent : '').includes('data-ds-dark-theme'))
check('the fallback covers control surfaces', (fallbackStyle ? fallbackStyle.textContent : '').includes('--dsw-alias-markdown-code-block'))

lateTheme.available = true
for (const run of Array.from(timers.values())) run()

check('retries through the theme service once it exists', lateTheme.calls.length > 0, String(lateTheme.calls.length))
check('the stylesheet fallback is removed', !documentStub.head.children.some(node => node.attributes['data-dbb'] === 'surface'))
check('the retried layer carries the surface alpha', lateTheme.calls[lateTheme.calls.length - 1].tokens['--dsw-alias-bg-base'].light.includes('72%'))
check('the active background is still painted', lateStore.getSnapshot().activeId === lateSave.id)

const diag = storage.get('dsh-better-background/diag/v1')
check('records a boot snapshot for bug reports', typeof diag === 'string', String(diag))
check('the boot snapshot names the winning surface path', JSON.parse(diag || '{}').surfaces === 'theme', diag)

const lateLayer = documentStub.body.children.find(node => node.className === 'dbb-layer')
check('paints the wallpaper at boot', Boolean(lateLayer))
if (lateLayer) {
  documentStub.body.removeChild(lateLayer)
  check('the layer can be detached', !documentStub.body.children.some(node => node.className === 'dbb-layer'))
  const lateTick = Array.from(intervals.values())[Array.from(intervals.values()).length - 1]
  lateTick()
  check('the periodic repair puts the layer back', documentStub.body.children.some(node => node.className === 'dbb-layer'))
}

/* -------------------------------------------------------------------- */
/* Teardown                                                             */
/* -------------------------------------------------------------------- */

for (const effect of effects) {
  if (typeof effect.dispose === 'function') effect.dispose()
}
check('teardown removes the stylesheet', !documentStub.head.children.some(node => node.attributes['data-dbb'] === 'styles'))
check('teardown stops the tick', intervals.size === 0, String(intervals.size))

console.warn = originalWarn
if (warnings.length) {
  console.log(`\n${warnings.length} warning(s):`)
  for (const warning of warnings.slice(0, 6)) console.log(`  - ${warning}`)
}

if (failures) {
  console.log(`\n${failures} check(s) failed`)
  process.exitCode = 1
} else {
  console.log('\nall smoke checks passed')
}
