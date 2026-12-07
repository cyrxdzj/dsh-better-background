/**
 * UI render test for the background bundle.
 *
 * The browser is not available to the build, so this harness renders the
 * registered page with a minimal hook-aware renderer over DOM stubs. It walks
 * the real component code: the header switch, the library tiles, the segmented
 * rotation modes, the time schedule, and the editor dialog (mount, file state,
 * save, close, delete).
 *
 * Run with: node scripts/render.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const bundleRoot = path.resolve(here, '..')

let failures = 0
const check = (label, condition, detail) => {
  if (condition) console.log(`  ok   ${label}`)
  else {
    failures++
    console.log(`  FAIL ${label}${detail === undefined ? '' : ` — ${detail}`}`)
  }
}

/* -------------------------------------------------------------------- */
/* DOM stubs                                                             */
/* -------------------------------------------------------------------- */

const makeElement = (tagName) => {
  const listeners = new Map()
  const node = {
    tagName: String(tagName || 'div').toUpperCase(),
    style: {},
    children: [],
    props: {},
    parentNode: null,
    className: '',
    attributes: {},
    textContent: '',
    open: false,
    files: null,
    value: '',
    classList: {
      add() {},
      remove() {},
      contains: () => false,
    },
    setAttribute(name, value) { this.attributes[name] = String(value) },
    getAttribute(name) { return this.attributes[name] },
    removeAttribute(name) { delete this.attributes[name] },
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(handler)
    },
    removeEventListener(type, handler) {
      listeners.set(type, (listeners.get(type) || []).filter(item => item !== handler))
    },
    dispatch(type, event) {
      for (const handler of listeners.get(type) || []) handler(event || {})
    },
    appendChild(child) { child.parentNode = this; this.children.push(child); return child },
    insertBefore(child) { child.parentNode = this; this.children.push(child); return child },
    removeChild(child) {
      const index = this.children.indexOf(child)
      if (index >= 0) this.children.splice(index, 1)
      child.parentNode = null
      return child
    },
    remove() { if (this.parentNode) this.parentNode.removeChild(this) },
    showModal() { this.open = true },
    close() { this.open = false },
    play() { return Promise.resolve() },
    pause() {},
    focus() {},
    click() { this.clicked = true },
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
const windowStub = {
  localStorage: localStorageStub,
  setTimeout(fn) { const id = ++timerSeq; timers.set(id, fn); return id },
  clearTimeout(id) { timers.delete(id) },
  setInterval(fn) { const id = ++timerSeq; intervals.set(id, fn); return id },
  clearInterval(id) { intervals.delete(id) },
  requestAnimationFrame(fn) { fn(0); return 1 },
  cancelAnimationFrame() {},
  Image: class {
    set src(value) {
      this._src = value
      if (typeof this.onload === 'function') this.onload()
    }
  },
}
windowStub.window = windowStub

const urlStub = {
  createObjectURL: () => 'blob:render/1',
  revokeObjectURL() {},
}

const warnings = []
const originalWarn = console.warn
console.warn = (...args) => { warnings.push(args.map(String).join(' ')) }

globalThis.window = windowStub
globalThis.document = documentStub
globalThis.localStorage = localStorageStub
globalThis.URL = urlStub
Object.defineProperty(globalThis, 'indexedDB', { value: undefined, configurable: true })

/* -------------------------------------------------------------------- */
/* React stand-in with hooks, effects, and a rerender loop              */
/* -------------------------------------------------------------------- */

let rerenderRequested = false
let pendingEffects = []
const instances = new Map()
const functionIds = new WeakMap()
let functionSeq = 0
let renderCounts = new Map()
let visited = new Set()
let current = null

const functionId = component => {
  let id = functionIds.get(component)
  if (id === undefined) {
    id = ++functionSeq
    functionIds.set(component, id)
  }
  return id
}

const createElement = (type, props, ...children) => ({
  type,
  props: props || {},
  children: children.flat(),
})

const takeSlot = () => {
  const index = current.index++
  return index
}

const hooks = {
  useState(initial) {
    const index = takeSlot()
    if (!(index in current.slots)) {
      current.slots[index] = { value: typeof initial === 'function' ? initial() : initial }
    }
    const cell = current.slots[index]
    const set = next => {
      const value = typeof next === 'function' ? next(cell.value) : next
      if (value !== cell.value) {
        cell.value = value
        rerenderRequested = true
      }
    }
    return [cell.value, set]
  },
  useRef(initial) {
    const index = takeSlot()
    if (!(index in current.slots)) current.slots[index] = { current: initial }
    return current.slots[index]
  },
  useMemo(factory, deps) {
    const index = takeSlot()
    const cell = current.slots[index]
    if (!cell || !cell.deps || !deps || deps.some((item, at) => item !== cell.deps[at])) {
      current.slots[index] = { value: factory(), deps: deps ? deps.slice() : null }
    }
    return current.slots[index].value
  },
  useCallback(fn, deps) {
    return hooks.useMemo(() => fn, deps)
  },
  useEffect(effect, deps) {
    const index = takeSlot()
    const cell = current.slots[index] || (current.slots[index] = {})
    const unchanged = 'deps' in cell && deps && cell.deps
      && deps.length === cell.deps.length && deps.every((item, at) => item === cell.deps[at])
    if (unchanged) return
    cell.deps = deps ? deps.slice() : null
    pendingEffects.push({ cell, effect })
  },
  useId() {
    const index = takeSlot()
    return `h${current.id}-${index}`
  },
}

const React = { createElement, children: {}, ...hooks }

const renderNode = node => {
  if (node === null || node === undefined || node === false || node === true) return null
  if (typeof node === 'string' || typeof node === 'number') return { type: '#text', text: String(node), props: {} }
  if (Array.isArray(node)) return node.map(renderNode).filter(Boolean)
  if (typeof node.type === 'function') {
    const identity = functionId(node.type)
    const occurrence = renderCounts.get(identity) || 0
    renderCounts.set(identity, occurrence + 1)
    const id = `${identity}#${occurrence}`
    visited.add(id)
    let slots = instances.get(id)
    if (!slots) {
      slots = []
      instances.set(id, slots)
    }
    const previous = current
    current = { id, slots, index: 0 }
    let output
    try {
      output = node.type(Object.assign({}, node.props, { children: node.children }))
    } finally {
      current = previous
    }
    return renderNode(output)
  }
  const element = makeElement(node.type)
  element.props = node.props || {}
  if (element.props.ref && typeof element.props.ref === 'object') element.props.ref.current = element
  element.children = node.children.map(renderNode).filter(Boolean)
  for (const child of element.children) child.parentNode = element
  return element
}

const runEffects = () => {
  const queued = pendingEffects
  pendingEffects = []
  for (const { cell, effect } of queued) {
    if (typeof cell.cleanup === 'function') {
      try {
        cell.cleanup()
      } catch (error) {
        console.warn('[render] cleanup failed', error)
      }
    }
    const cleanup = effect()
    cell.cleanup = typeof cleanup === 'function' ? cleanup : undefined
  }
}

const render = factory => {
  let tree = null
  let guard = 0
  do {
    rerenderRequested = false
    renderCounts = new Map()
    visited = new Set()
    tree = renderNode(factory())
    runEffects()
  } while (rerenderRequested && ++guard < 25)
  // Drop the state of components this commit did not render, so a reopened
  // dialog starts fresh instead of inheriting an earlier mount.
  for (const id of Array.from(instances.keys())) {
    if (!visited.has(id)) instances.delete(id)
  }
  return tree
}

const textOf = node => {
  if (!node) return ''
  if (node.type === '#text') return node.text
  return (node.children || []).map(textOf).join('')
}

const walk = node => {
  if (!node) return []
  if (node.type === '#text') return [node]
  return [node].concat(...(node.children || []).map(walk))
}

const findButton = (tree, label) => walk(tree).find(node => (
  String(node.tagName).toLowerCase() === 'button' && textOf(node).trim() === label
))

const findButtonContaining = (tree, label) => walk(tree).find(node => (
  String(node.tagName).toLowerCase() === 'button' && textOf(node).includes(label)
))

const findFirst = (tree, tag, prop) => walk(tree).find(node => (
  String(node.tagName).toLowerCase() === tag && (!prop || node.props[prop] !== undefined)
))

/* -------------------------------------------------------------------- */
/* Load the bundle                                                       */
/* -------------------------------------------------------------------- */

const source = fs.readFileSync(path.join(bundleRoot, 'client.js'), 'utf8')
let factory = null
windowStub.__ModuleLoader__ = { load: options => { factory = options.factory } }

const context = vm.createContext({
  window: windowStub,
  document: documentStub,
  localStorage: localStorageStub,
  URL: urlStub,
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

const plugin = factory(name => {
  if (name === 'react') return React
  throw new Error(`unexpected require(${name})`)
})

const dictionaries = new Map()
const registrations = []
let themeCalls = 0
const ctx = {
  get: name => (name === 'theme' ? { overrideTokens: () => { themeCalls++; return () => {} } } : undefined),
  effect(setup) {
    const dispose = setup()
    return dispose
  },
  locale: {
    register: (namespace, dicts) => { dictionaries.set(namespace, dicts); return () => {} },
    bind: namespace => {
      const dicts = dictionaries.get(namespace) || {}
      return key => dicts.zh[key] ?? key
    },
  },
  slots: {
    inject: (key, callback) => { callback(); return () => {} },
    register: (options, component) => { registrations.push({ options, component }); return () => {} },
  },
}

plugin.apply(ctx)
check('activates without throwing', registrations.length === 2)

const section = registrations.find(entry => entry.options.name === 'settings.section')
const face = section.options.inject()
const store = face.hooks.betterBackground
const actions = face.actions
const Page = section.component

const t = key => {
  const dicts = dictionaries.get('betterBackground') || {}
  return dicts.zh[key] ?? key
}

const props = {
  t,
  ...face,
  useBetterBackground: selector => selector(store.getSnapshot()),
}

/* -------------------------------------------------------------------- */
/* Initial section                                                       */
/* -------------------------------------------------------------------- */

let tree = render(() => createElement(Page, props))
const openDialog = () => walk(tree).find(node => node.props['data-dbb-editor'] === 'true')
check('renders the enable row', textOf(tree).includes('启用背景'))
check('renders the empty library hint', textOf(tree).includes('还没有背景'))
check('renders the enable switch', walk(tree).some(node => node.props.role === 'switch'))
check('renders the add button', Boolean(findButton(tree, '添加背景')))
check('renders no editor before asked', !openDialog())

const addButton = findButton(tree, '添加背景')
addButton.props.onClick({ target: addButton, preventDefault() {} })
tree = render(() => createElement(Page, props))

const dialog = openDialog()
check('opens the inline editor', Boolean(dialog))
check('editor renders the name field', Boolean(walk(dialog).find(node => node.tagName === 'INPUT' && node.props.id)))
check('editor renders type choices', ['纯色', '图片', '视频'].every(label => Boolean(findButton(dialog, label))))
check('editor renders fit choices', ['裁剪填满', '完整显示', '拉伸变形', '平铺重复'].every(label => Boolean(findButton(dialog, label))))

/* -------------------------------------------------------------------- */
/* Create a solid color background through the editor                    */
/* -------------------------------------------------------------------- */

const pick = (node, value) => {
  node.props.onClick({ target: node, preventDefault() {} })
  return render(() => createElement(Page, props))
}

tree = pick(findButton(openDialog(), '纯色'), 'color')
const nameInput = walk(openDialog()).find(node => node.tagName === 'INPUT' && node.props.type === 'text')
nameInput.props.onChange({ target: { value: '海边黄昏' } })
tree = render(() => createElement(Page, props))

const saveButton = findButton(openDialog(), '保存')
check('editor offers save', Boolean(saveButton))
saveButton.props.onClick({ target: saveButton, preventDefault() {} })
await new Promise(resolve => setImmediate(resolve))
tree = render(() => createElement(Page, props))

check('saves through the editor', store.getSnapshot().config.backgrounds.length === 1)
check('overrode theme tokens for the active background', themeCalls > 0, String(themeCalls))
check('editor closes after saving', !openDialog())
check('library shows the tile', textOf(tree).includes('海边黄昏'))
check('current background card shows the name', textOf(tree).includes('固定使用这一个背景'))

/* -------------------------------------------------------------------- */
/* Editing guards a type change that kept the old media                  */
/* -------------------------------------------------------------------- */

const editButton = findButton(tree, '编辑')
editButton.props.onClick({ target: editButton, preventDefault() {} })
tree = render(() => createElement(Page, props))
check('editor reopens for an existing background', Boolean(openDialog()))
const imageChoice = findButton(openDialog(), '图片')
imageChoice.props.onClick({ target: imageChoice, preventDefault() {} })
tree = render(() => createElement(Page, props))
const saveWithoutFile = findButton(openDialog(), '保存')
saveWithoutFile.props.onClick({ target: saveWithoutFile, preventDefault() {} })
await new Promise(resolve => setImmediate(resolve))
tree = render(() => createElement(Page, props))
check('type change without media is refused', textOf(openDialog()).includes('请选择图片或视频文件'))
const closeEditor = findButton(openDialog(), '取消')
closeEditor.props.onClick({ target: closeEditor, preventDefault() {} })
tree = render(() => createElement(Page, props))

/* -------------------------------------------------------------------- */
/* Tiles, switches, rotation modes                                      */
/* -------------------------------------------------------------------- */

const rotationSwitch = walk(tree).find(node => node.props.role === 'switch' && node.props['aria-label'] === '参与轮换')
check('tile exposes the rotation switch', Boolean(rotationSwitch))
rotationSwitch.props.onClick({ target: rotationSwitch, preventDefault() {} })
tree = render(() => createElement(Page, props))
check('rotation switch toggles the flag', store.getSnapshot().config.backgrounds[0].rotate === false)

const enableButton = walk(tree).find(node => (
  node.props.role === 'switch' && /参与轮换|不参与轮换/.test(node.props['aria-label'] || '')
))
check('tile keeps its rotation switch', Boolean(enableButton))
enableButton.props.onClick({ target: enableButton, preventDefault() {} })
tree = render(() => createElement(Page, props))
check('rotation switch toggles back', store.getSnapshot().config.backgrounds[0].rotate === true)

const timedButton = findButton(tree, '定时轮换')
check('renders the timed mode', Boolean(timedButton))
timedButton.props.onClick({ target: timedButton, preventDefault() {} })
tree = render(() => createElement(Page, props))
check('switches to timed mode', store.getSnapshot().config.rotation.mode === 'interval')
const intervalInput = walk(tree).find(node => node.tagName === 'INPUT' && node.props.type === 'number')
check('timed mode renders the interval input', Boolean(intervalInput))
intervalInput.props.onChange({ target: { value: '15' } })
tree = render(() => createElement(Page, props))
check('interval writes through', store.getSnapshot().config.rotation.intervalMinutes === 15)
check('timed mode explains the pool', textOf(tree).includes('个背景参与轮换'))

const clockButton = findButton(tree, '按时间')
clockButton.props.onClick({ target: clockButton, preventDefault() {} })
tree = render(() => createElement(Page, props))
check('switches to clock mode', store.getSnapshot().config.rotation.mode === 'clock')
check('clock mode seeds two time points', store.getSnapshot().config.rotation.rules.length === 2)
check('clock mode renders time inputs', walk(tree).filter(node => node.tagName === 'INPUT' && node.props.type === 'time').length === 2)
check('clock mode renders the background select', Boolean(findFirst(tree, 'select')))

const addTime = findButton(tree, '添加时间点')
addTime.props.onClick({ target: addTime, preventDefault() {} })
tree = render(() => createElement(Page, props))
check('adds a time point from the page', store.getSnapshot().config.rotation.rules.length === 3)
const removeRule = findButton(tree, '移除')
removeRule.props.onClick({ target: removeRule, preventDefault() {} })
tree = render(() => createElement(Page, props))
check('removes a time point from the page', store.getSnapshot().config.rotation.rules.length === 2)

/* -------------------------------------------------------------------- */
/* Second background, editor with a file, delete                        */
/* -------------------------------------------------------------------- */

let addAgain = findButton(tree, '添加背景')
addAgain.props.onClick({ target: addAgain, preventDefault() {} })
tree = render(() => createElement(Page, props))
check('opens the editor again', Boolean(openDialog()))
const fileInput = walk(openDialog()).find(node => node.tagName === 'INPUT' && node.props.type === 'file')
check('editor renders a file input', Boolean(fileInput))
const fakeFile = { name: 'sea.png', size: 2048, type: 'image/png' }
fileInput.props.onChange({ target: { files: [fakeFile], value: '' } })
tree = render(() => createElement(Page, props))
check('file choice reaches the preview', textOf(openDialog()).includes('sea.png'))
const saveWithFile = findButton(openDialog(), '保存')
saveWithFile.props.onClick({ target: saveWithFile, preventDefault() {} })
await new Promise(resolve => setImmediate(resolve))
tree = render(() => createElement(Page, props))
check('refuses to save when the blob store is unavailable', textOf(openDialog()).includes('保存失败'))

const cancel = findButton(openDialog(), '取消')
cancel.props.onClick({ target: cancel, preventDefault() {} })
tree = render(() => createElement(Page, props))
check('cancel closes the editor', !openDialog())

const del = findButton(tree, '删除')
del.props.onClick({ target: del, preventDefault() {} })
tree = render(() => createElement(Page, props))
check('delete asks for confirmation and states the consequence', textOf(tree).includes('删除后就没有背景'))
check('delete confirmation can be cancelled', Boolean(findButton(tree, '取消')))
const confirm = findButton(tree, '删除')
confirm.props.onClick({ target: confirm, preventDefault() {} })
await new Promise(resolve => setImmediate(resolve))
tree = render(() => createElement(Page, props))
check('delete removes the background', store.getSnapshot().config.backgrounds.length === 0)

/* -------------------------------------------------------------------- */
/* Master switch                                                        */
/* -------------------------------------------------------------------- */

const master = walk(tree).find(node => node.props.role === 'switch' && node.props['aria-label'] === '启用背景')
master.props.onClick({ target: master, preventDefault() {} })
tree = render(() => createElement(Page, props))
check('master switch disables the wallpaper', store.getSnapshot().config.enabled === false)
check('page explains the disabled state', textOf(tree).includes('背景已停用'))

/* -------------------------------------------------------------------- */
/* A refused localStorage write keeps the editor open and shows a banner */
/* -------------------------------------------------------------------- */

const realSetItem = localStorageStub.setItem
localStorageStub.setItem = () => { throw new Error('QuotaExceededError') }

const addForFailure = findButton(tree, '添加背景')
addForFailure.props.onClick({ target: addForFailure, preventDefault() {} })
tree = render(() => createElement(Page, props))
const colorChoice = findButton(openDialog(), '纯色')
colorChoice.props.onClick({ target: colorChoice, preventDefault() {} })
tree = render(() => createElement(Page, props))
const failingName = walk(openDialog()).find(node => node.tagName === 'INPUT' && node.props.type === 'text')
failingName.props.onChange({ target: { value: '落盘失败' } })
tree = render(() => createElement(Page, props))
const failingSave = findButton(openDialog(), '保存')
check('storage test reaches the dialog save button', Boolean(failingSave))
failingSave.props.onClick({ target: failingSave, preventDefault() {} })
await new Promise(resolve => setImmediate(resolve))
tree = render(() => createElement(Page, props))
check('a refused write keeps the editor open', Boolean(openDialog()))
check('the editor reports the storage failure', textOf(openDialog()).includes('保存失败'))
check('the page shows a storage banner', textOf(tree).includes('设置未能保存'))
check('the banner can be dismissed', Boolean(findButton(tree, '知道了')))

localStorageStub.setItem = realSetItem
const closeFailing = findButton(openDialog(), '取消')
closeFailing.props.onClick({ target: closeFailing, preventDefault() {} })
tree = render(() => createElement(Page, props))
const dismiss = findButton(tree, '知道了')
dismiss.props.onClick({ target: dismiss, preventDefault() {} })
tree = render(() => createElement(Page, props))
check('dismissing the banner clears it', !textOf(tree).includes('设置未能保存'))

console.warn = originalWarn
if (warnings.length) {
  console.log(`\n${warnings.length} warning(s):`)
  for (const warning of warnings.slice(0, 8)) console.log(`  - ${warning}`)
}

if (failures) {
  console.log(`\n${failures} check(s) failed`)
  process.exitCode = 1
} else {
  console.log('\nall render checks passed')
}
