/**
 * Headless checks for the notification bundle's Client module.
 *
 * Loads client.js in a VM with a stub Module Loader, DOM, Notification, audio,
 * settings form, Session catalog, and slot registry, then drives Session events
 * and renders the registered components to assert what a person would see.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const source = readFileSync(join(root, 'client.js'), 'utf8')
const PACKAGE = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

// ---- stubs ------------------------------------------------------------

class FakeNotification {
  static permission = 'granted'
  static instances = []
  static requestPermission() { return Promise.resolve('granted') }
  constructor(title, options) {
    this.title = title
    this.options = options ?? {}
    this.onclick = null
    this.closed = false
    FakeNotification.instances.push(this)
  }
  close() { this.closed = true }
}

const tones = []
class FakeAudioContext {
  constructor() {
    this.state = 'running'
    this.currentTime = 0
    this.destination = {}
  }
  createOscillator() {
    const oscillator = {
      type: '',
      frequency: { value: 0 },
      connect() {},
      start() { tones.push(oscillator.frequency.value) },
      stop() {},
    }
    return oscillator
  }
  createGain() {
    return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }
  }
  resume() { this.state = 'running'; return Promise.resolve() }
  close() { this.state = 'closed'; return Promise.resolve() }
}

const media = { duration: 3.2, broken: false, played: [] }
class FakeAudio {
  constructor(src) {
    this.src = src
    this.duration = media.duration
  }
  addEventListener(name, fn) {
    if (name === 'error' && media.broken) queueMicrotask(() => fn())
    if (name === 'loadedmetadata' && !media.broken) queueMicrotask(() => fn())
  }
  play() { media.played.push(this.src); return Promise.resolve() }
}

class FakeFileReader {
  readAsDataURL(file) {
    this.result = `data:audio/wav;base64,${'A'.repeat(Math.min(file.size ?? 8, 16))}`
    queueMicrotask(() => { this.onload?.() })
  }
}

const storage = new Map()
const localStorageStub = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => { storage.set(key, String(value)) },
  removeItem: (key) => { storage.delete(key) },
  clear: () => { storage.clear() },
}

/** Stateful `useState` so a mounted component re-renders like React would. */
let renderState = { stores: {}, index: 0 }
/** Element clicks a component asked for through a ref, e.g. a hidden file input. */
const refClicks = []
const fakeReact = {
  createElement: (type, props, ...children) => ({
    type,
    props: props ?? {},
    children: children.flat(),
  }),
  useState: (initial) => {
    const index = renderState.index
    renderState.index += 1
    if (!(index in renderState.stores)) {
      renderState.stores[index] = typeof initial === 'function' ? initial() : initial
    }
    const set = (next) => {
      renderState.stores[index] = typeof next === 'function' ? next(renderState.stores[index]) : next
    }
    return [renderState.stores[index], set]
  },
  useEffect: () => {},
  useRef: (value) => ({
    current: value ?? {
      click: () => { refClicks.push('click') },
      style: {},
      getBoundingClientRect: () => ({ left: 900, right: 1180, top: 600, bottom: 720, width: 280, height: 120 }),
    },
  }),
}

let registration
const windowStub = {
  __ModuleLoader__: { load: (module) => { registration = module } },
  addEventListener() {},
  removeEventListener() {},
  AudioContext: FakeAudioContext,
  focus() {},
  innerWidth: 1200,
  innerHeight: 800,
}

/** Document listeners, so a pointer drag can be driven from a test. */
const documentListeners = new Map()
function dispatch(type, event = {}) {
  for (const listener of [...(documentListeners.get(type) ?? [])]) listener(event)
}

const documentStub = {
  visibilityState: 'visible',
  hidden: false,
  hasFocus: () => true,
  addEventListener(type, listener) {
    documentListeners.set(type, [...(documentListeners.get(type) ?? []), listener])
  },
  removeEventListener(type, listener) {
    documentListeners.set(type, (documentListeners.get(type) ?? []).filter(entry => entry !== listener))
  },
}

const sandbox = {
  window: windowStub,
  document: documentStub,
  Notification: FakeNotification,
  localStorage: localStorageStub,
  Audio: FakeAudio,
  FileReader: FakeFileReader,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  queueMicrotask,
  Date,
  console,
}
vm.createContext(sandbox)
vm.runInContext(source, sandbox)

const requireStub = (name) => {
  if (name === 'react') return fakeReact
  throw new Error(`unexpected require: ${name}`)
}

// ---- harness ----------------------------------------------------------

const results = []
function check(name, condition, detail) {
  results.push({ name, ok: Boolean(condition), detail })
}

const localeState = { active: 'en', dicts: {} }

function translate(key, params) {
  const dictionary = localeState.dicts[localeState.active] ?? localeState.dicts.en ?? {}
  const template = dictionary[key] ?? localeState.dicts.en?.[key] ?? key
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
}

const tick = () => new Promise((resolve) => { setTimeout(resolve, 0) })
/** Wait out the per-Session announcement window (1.5 s) so the next turn is not deduplicated. */
const beyondDedupe = () => new Promise((resolve) => { setTimeout(resolve, 1600) })

/** One settings form with the same surface the client uses. */
function createForm(initial = {}, options = {}) {
  const state = {
    status: 'ready',
    value: { ...initial },
    base: {},
    user: options.user ?? {},
    revision: 0,
    writable: true,
  }
  const listeners = new Set()
  const writes = []
  return {
    state,
    writes,
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set: async (field, value) => {
      writes.push({ field, value })
      if (options.refuse === true) return false
      state.value = { ...state.value, [field]: value }
      state.user = { ...state.user, [field]: value }
      state.revision += 1
      for (const listener of [...listeners]) listener()
      return true
    },
  }
}

/**
 * Build a client context.
 * @param config.rows Session catalog rows.
 * @param config.form Host settings form, or null when no transport exists.
 * @param config.formMissing the transport exists but serves no such namespace.
 * @param config.statuses initial uiSession status map entries.
 * @param config.layoutPanel active panel id (null = the Conversation).
 * @param config.uiSession whether the Session status service exists.
 */
function makeCtx(config = {}) {
  const rows = config.rows ?? {}
  const state = { ids: Object.keys(rows), byId: { ...rows }, phase: 'ready' }
  const listListeners = []
  const statusListeners = new Set()
  const statusMap = new Map(config.statuses ?? [])
  const handlers = new Map()
  const registrations = []
  const disposers = []
  const warns = []
  const opened = []
  const form = config.form ?? null
  const panel = { activePanelId: config.layoutPanel ?? null }

  const services = {}
  if (config.formMissing === true) {
    services.configForms = { get: () => undefined }
  } else if (form !== null) {
    services.configForms = { get: (namespace) => (namespace === 'dsh-notify' ? form : undefined) }
  }
  if (config.uiSession !== false) {
    services.uiSession = {
      sessionStatus: {
        getSnapshot: () => statusMap,
        subscribe: (listener) => {
          statusListeners.add(listener)
          return () => { statusListeners.delete(listener) }
        },
      },
    }
  }

  const publishStatuses = () => {
    for (const listener of [...statusListeners]) listener()
  }

  const slots = {
    inject: (name, callback) => { callback() },
    register: (options, Component) => {
      registrations.push({ options, Component })
      return () => {}
    },
  }

  const ctx = {
    locale: {
      register: (namespace, dictionaries) => {
        localeState.dicts = dictionaries
        return () => {}
      },
      bind: () => translate,
    },
    sessions: {
      list: {
        getSnapshot: () => state,
        subscribe: (listener) => {
          listListeners.push(listener)
          return () => {
            const index = listListeners.indexOf(listener)
            if (index >= 0) listListeners.splice(index, 1)
          }
        },
      },
    },
    remote: {
      $on: (name, listener) => {
        handlers.set(name, [...(handlers.get(name) ?? []), listener])
        return () => {
          handlers.set(name, (handlers.get(name) ?? []).filter(entry => entry !== listener))
        }
      },
    },
    slots,
    logger: { warn: (message) => { warns.push(message) } },
    get: (name) => {
      if (name === 'layout') return { panelInfo: { getSnapshot: () => panel } }
      if (name === 'uiWorkspace') return { openSession: (id) => { opened.push(id) } }
      return undefined
    },
    effect: (body) => {
      const dispose = body()
      if (typeof dispose === 'function') disposers.push(dispose)
    },
    inject: (deps, callback) => {
      const names = Array.isArray(deps) ? deps : Object.keys(deps)
      if (!names.every(name => services[name] !== undefined)) return
      const extra = {}
      for (const name of names) extra[name] = services[name]
      callback({ ...ctx, ...extra })
    },
  }

  return {
    ctx,
    form,
    opened,
    warns,
    registrations,
    statusMap,
    panel,
    state,
    status: (id, running) => {
      for (const listener of handlers.get('api-session/status') ?? []) listener(id, running)
    },
    error: (id, message) => {
      for (const listener of handlers.get('api-session/error') ?? []) listener(id, message)
    },
    addRow: (id, row) => {
      state.byId[id] = row
      if (!state.ids.includes(id)) state.ids.push(id)
    },
    setPending: (id, interaction) => {
      const previous = statusMap.get(id) ?? { running: false, completionUnread: false }
      statusMap.set(id, { ...previous, pendingInteraction: interaction })
      publishStatuses()
    },
    clearPending: (id) => {
      const previous = statusMap.get(id) ?? { running: false, completionUnread: false }
      statusMap.set(id, { ...previous, pendingInteraction: undefined })
      publishStatuses()
    },
    setUnread: (id, unread, row) => {
      const previous = statusMap.get(id) ?? { running: false }
      statusMap.set(id, { ...previous, completionUnread: unread })
      if (row !== undefined) {
        state.byId[id] = row
        if (!state.ids.includes(id)) state.ids.push(id)
      }
      publishStatuses()
    },
    disposeAll: () => {
      for (const dispose of disposers) dispose()
      for (const dispose of listListeners.slice()) dispose()
    },
    row: (name) => registrations.find(entry => entry.options.name === name),
    settingsRows: () => registrations.filter(entry => entry.options?.name === 'settings.general.item'),
  }
}

function reset() {
  FakeNotification.instances.length = 0
  FakeNotification.permission = 'granted'
  tones.length = 0
  media.played.length = 0
  media.duration = 3.2
  media.broken = false
  storage.clear()
  refClicks.length = 0
  documentListeners.clear()
  windowStub.innerWidth = 1200
  windowStub.innerHeight = 800
  localeState.active = 'en'
  localeState.dicts = {}
  documentStub.visibilityState = 'visible'
  documentStub.hasFocus = () => true
}

/** Flatten an element tree into its text content. */
function textOf(node) {
  if (node === null || node === undefined || node === false) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return (node.children ?? []).map(textOf).join('')
}

/** Expand function components once, in render order, so hooks keep their slots. */
function expand(node) {
  if (node === null || node === undefined || node === false) return node
  if (Array.isArray(node)) return node.map(expand)
  if (typeof node !== 'object') return node
  if (typeof node.type === 'function') {
    return expand(node.type({ ...node.props, children: node.children }))
  }
  return { ...node, children: (node.children ?? []).map(expand) }
}

/** Descend into one element by child index path. */
function at(node, ...path) {
  let current = node
  for (const index of path) current = current?.children?.[index]
  return current
}

/** Render one registered row with its real inject face and live hooks. */
function rowProps(entry, extra = {}) {
  const face = entry.options.inject()
  return {
    ...face,
    usePrefs: (selector) => selector(face.hooks.prefs.getSnapshot()),
    useDisclosure: (selector) => selector(face.hooks.disclosure.getSnapshot()),
    t: translate,
    ...extra,
  }
}

/** Expand the master row's sub-rows the way its chevron button does. */
function openDisclosure(context) {
  context.settingsRows()[0].options.inject().toggleDisclosure()
}

/** Render the unread card with the renderer's standard Session props. */
function cardView(entry, context) {
  const face = entry.options.inject()
  const props = {
    ...face,
    usePrefs: (selector) => selector(face.hooks.prefs.getSnapshot()),
    useCard: (selector) => selector(face.hooks.card.getSnapshot()),
    t: translate,
    useSessions: (selector) => selector(context.state),
    useSessionStatus: (selector) => selector(context.statusMap),
  }
  // One store set per view, so a card's own state survives its re-renders.
  const stores = {}
  return {
    get tree() {
      renderState = { stores, index: 0 }
      return expand(entry.Component(props))
    },
  }
}

/** Render the card once, with fresh state. */
function renderCard(entry, context) {
  return cardView(entry, context).tree
}

/** Mount one component with stateful hooks; every read re-renders it. */
function mount(Component, props) {
  const stores = {}
  return {
    get tree() {
      renderState = { stores, index: 0 }
      return expand(Component(props))
    },
  }
}

const plugin = registration.factory(requireStub)

check('module registers under the package name', registration?.id === PACKAGE.name, registration?.id)
check(
  'plugin requires only services that always exist',
  JSON.stringify(plugin.inject) === JSON.stringify(['slots', 'sessions', 'remote', 'locale']),
  plugin.inject,
)

// ---- event state machine ---------------------------------------------

// 1. A background turn announces itself.
{
  reset()
  const context = makeCtx({
    rows: { s1: { id: 's1', displayTitle: 'Fix login tests', running: false, retainedBy: {}, blank: false } },
    form: createForm({}),
  })
  plugin.apply(context.ctx)
  context.status('s1', true)
  context.status('s1', false)
  const notice = FakeNotification.instances[0]
  check('a finished background turn raises one notification', FakeNotification.instances.length === 1, FakeNotification.instances.length)
  check('the notification heading names the outcome', notice?.title === 'Reply finished', notice?.title)
  check('the notification body carries the conversation title', notice?.options?.body === '“Fix login tests” finished replying', notice?.options?.body)
  check('the toast itself is silent (the plugin plays the chime)', notice?.options?.silent === true, notice?.options)
  check('the toast carries no tag (Windows would update it in place)', notice?.options?.tag === undefined, notice?.options)
  check('the two-tone chime played', tones.length === 2, tones)
  context.disposeAll()
}

// 2. A burst shares one chime and keeps one notification per conversation.
{
  reset()
  const context = makeCtx({
    rows: {
      parent: { id: 'parent', displayTitle: 'Main task', running: false, retainedBy: {}, blank: false },
      child: { id: 'child', displayTitle: 'Subtask', running: false, retainedBy: {}, blank: false, origin: 'subagent' },
    },
    form: createForm({}),
  })
  plugin.apply(context.ctx)
  context.status('parent', true)
  context.status('child', true)
  context.status('child', false)
  context.status('parent', false)
  check('each conversation gets its own notification', FakeNotification.instances.length === 2, FakeNotification.instances.length)
  check('a burst plays one chime', tones.length === 2, tones.length)
  check(
    'a subagent reply names its origin',
    FakeNotification.instances.some(notice => notice.options.body === '“Subagent · Subtask” finished replying'),
    FakeNotification.instances.map(notice => notice.options.body),
  )
  context.disposeAll()
}

// 3. A stale stop signal without a preceding start never pings.
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Old', running: false, retainedBy: {}, blank: false } },
    form: createForm({}),
  })
  plugin.apply(context.ctx)
  context.status('s', false)
  check('a stop signal for a turn never seen running stays silent', FakeNotification.instances.length === 0, FakeNotification.instances.length)
  context.disposeAll()
}

// 4. Duplicate stop signals collapse.
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Once', running: false, retainedBy: {}, blank: false } },
    form: createForm({}),
  })
  plugin.apply(context.ctx)
  context.status('s', true)
  context.status('s', false)
  context.status('s', false)
  check('repeated stop signals do not ping twice', FakeNotification.instances.length === 1, FakeNotification.instances.length)
  context.disposeAll()
}

// 5. A turn whose error arrived first reports failure.
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Sync', running: false, retainedBy: {}, blank: false } },
    form: createForm({}),
  })
  plugin.apply(context.ctx)
  context.status('s', true)
  context.error('s', 'provider timeout')
  context.status('s', false)
  check('a failed turn is not reported as finished', FakeNotification.instances[0]?.title === 'Turn failed', FakeNotification.instances[0]?.title)
  check('the failed body does not claim completion', FakeNotification.instances[0]?.options?.body === '“Sync” did not finish', FakeNotification.instances[0]?.options?.body)
  await beyondDedupe()
  context.status('s', true)
  context.status('s', false)
  check('the next turn starts from a clean state', FakeNotification.instances[1]?.title === 'Reply finished', FakeNotification.instances[1]?.title)
  context.disposeAll()
}

// 6. The conversation in front stays silent in the default mode.
{
  reset()
  const context = makeCtx({
    rows: {
      main: { id: 'main', displayTitle: 'Watched', running: false, retainedBy: { mainView: 1 }, blank: false },
      background: { id: 'background', displayTitle: 'Background', running: false, retainedBy: {}, blank: false },
    },
    form: createForm({}),
  })
  plugin.apply(context.ctx)
  context.status('main', true)
  context.status('main', false)
  check('the conversation being watched is not announced', FakeNotification.instances.length === 0, FakeNotification.instances.length)
  context.status('background', true)
  context.status('background', false)
  check('a background conversation is still announced', FakeNotification.instances.length === 1, FakeNotification.instances.length)
  context.disposeAll()
}

// 7. Leaving the Conversation panel counts as not watching.
{
  reset()
  const context = makeCtx({
    rows: { main: { id: 'main', displayTitle: 'Watched', running: false, retainedBy: { mainView: 1 }, blank: false } },
    form: createForm({}),
    layoutPanel: 'plugins',
  })
  plugin.apply(context.ctx)
  context.status('main', true)
  context.status('main', false)
  check('a covered conversation is announced', FakeNotification.instances.length === 1, FakeNotification.instances.length)
  context.disposeAll()
}

// 8. Completion modes.
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Never', running: false, retainedBy: {}, blank: false } },
    form: createForm({ completion: 'never' }),
  })
  plugin.apply(context.ctx)
  context.status('s', true)
  context.status('s', false)
  check('the "never" mode suppresses completion notices', FakeNotification.instances.length === 0, FakeNotification.instances.length)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Always', running: false, retainedBy: { mainView: 2 }, blank: false } },
    form: createForm({ completion: 'always' }),
  })
  plugin.apply(context.ctx)
  context.status('s', true)
  context.status('s', false)
  check('the "always" mode announces the conversation in front', FakeNotification.instances.length === 1, FakeNotification.instances.length)
  context.disposeAll()
}

// 9. Blank draft Sessions and the master switch.
{
  reset()
  const context = makeCtx({
    rows: { draft: { id: 'draft', displayTitle: '', running: false, retainedBy: {}, blank: true } },
    form: createForm({}),
  })
  plugin.apply(context.ctx)
  context.status('draft', true)
  context.status('draft', false)
  check('a blank draft Session is never announced', FakeNotification.instances.length === 0, FakeNotification.instances.length)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Muted', running: false, retainedBy: {}, blank: false } },
    form: createForm({ master: false }),
  })
  plugin.apply(context.ctx)
  context.status('s', true)
  context.status('s', false)
  check('the master switch silences completion notices', FakeNotification.instances.length === 0, FakeNotification.instances.length)
  check('the master switch also silences the chime', tones.length === 0, tones)
  context.disposeAll()
}

// 10. Clicking a notification opens the conversation and closes the toast.
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Open me', running: false, retainedBy: {}, blank: false } },
    form: createForm({}),
  })
  plugin.apply(context.ctx)
  context.status('s', true)
  context.status('s', false)
  const notice = FakeNotification.instances[0]
  notice.onclick()
  check('a toast click opens that conversation', context.opened.length === 1 && context.opened[0] === 's', context.opened)
  check('a toast click closes the toast', notice.closed === true, notice.closed)
  context.disposeAll()
}

// 11. Degradations around notification permission and sound.
{
  reset()
  FakeNotification.permission = 'denied'
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Denied', running: false, retainedBy: {}, blank: false } },
    form: createForm({}),
  })
  plugin.apply(context.ctx)
  context.status('s', true)
  context.status('s', false)
  check('a denied permission skips the toast', FakeNotification.instances.length === 0, FakeNotification.instances.length)
  check('a denied permission keeps the chime', tones.length === 2, tones.length)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Quiet', running: false, retainedBy: {}, blank: false } },
    form: createForm({ sound: 'off' }),
  })
  plugin.apply(context.ctx)
  context.status('s', true)
  context.status('s', false)
  check('the "off" sound keeps the toast', FakeNotification.instances.length === 1, FakeNotification.instances.length)
  check('the "off" sound plays nothing', tones.length === 0, tones.length)
  context.disposeAll()
}

// 12. Privacy mode removes the title from every surface.
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Secret project', running: false, retainedBy: {}, blank: false } },
    form: createForm({ hideTitle: true }),
  })
  plugin.apply(context.ctx)
  context.status('s', true)
  context.status('s', false)
  check('privacy mode hides the conversation title', FakeNotification.instances[0]?.options?.body === 'A reply is ready', FakeNotification.instances[0]?.options?.body)
  check('privacy mode keeps a readable heading', FakeNotification.instances[0]?.title === 'Reply finished', FakeNotification.instances[0]?.title)
  context.disposeAll()
}

// 13. Pending interactions: approvals, questions, plan reviews.
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Deploy', running: true, retainedBy: {}, blank: false } },
    form: createForm({}),
  })
  plugin.apply(context.ctx)
  context.setPending('s', { key: 'k1', kind: 'approval', sessionId: 's' })
  check('an approval request announces itself', FakeNotification.instances.length === 1, FakeNotification.instances.length)
  check('the approval heading names the request', FakeNotification.instances[0]?.title === 'Approval needed', FakeNotification.instances[0]?.title)
  check('the approval body names the conversation', FakeNotification.instances[0]?.options?.body === '“Deploy” is waiting for your approval', FakeNotification.instances[0]?.options?.body)
  context.setPending('s', { key: 'k1', kind: 'approval', sessionId: 's' })
  check('the same pending request never repeats', FakeNotification.instances.length === 1, FakeNotification.instances.length)
  context.clearPending('s')
  await beyondDedupe()
  context.setPending('s', { key: 'k2', kind: 'approval', sessionId: 's' })
  check('a cleared and renewed request announces again', FakeNotification.instances.length === 2, FakeNotification.instances.length)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Plan work', running: true, retainedBy: {}, blank: false } },
    form: createForm({}),
  })
  plugin.apply(context.ctx)
  context.setPending('s', { key: 'p', kind: 'plan-review', sessionId: 's' })
  check('a plan review has its own heading', FakeNotification.instances[0]?.title === 'Plan awaiting review', FakeNotification.instances[0]?.title)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Ask', running: true, retainedBy: {}, blank: false } },
    form: createForm({}),
  })
  plugin.apply(context.ctx)
  context.setPending('s', { key: 'q', kind: 'question', sessionId: 's' })
  check('a question has its own heading', FakeNotification.instances[0]?.title === 'Waiting for you', FakeNotification.instances[0]?.title)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Approvals off', running: true, retainedBy: {}, blank: false } },
    form: createForm({ approvals: false }),
  })
  plugin.apply(context.ctx)
  context.setPending('s', { key: 'a', kind: 'approval', sessionId: 's' })
  check('the approval switch silences approval requests', FakeNotification.instances.length === 0, FakeNotification.instances.length)
  context.setPending('s', { key: 'q', kind: 'question', sessionId: 's' })
  check('the approval switch leaves questions alone', FakeNotification.instances.length === 1, FakeNotification.instances.length)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Pending off', running: true, retainedBy: {}, blank: false } },
    form: createForm({ pending: false }),
  })
  plugin.apply(context.ctx)
  context.setPending('s', { key: 'q', kind: 'question', sessionId: 's' })
  check('the pending switch silences questions', FakeNotification.instances.length === 0, FakeNotification.instances.length)
  context.setPending('s', { key: 'a', kind: 'approval', sessionId: 's' })
  check('the pending switch leaves approvals alone', FakeNotification.instances.length === 1, FakeNotification.instances.length)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Watched approval', running: true, retainedBy: { mainView: 1 }, blank: false } },
    form: createForm({}),
    statuses: [['s', { running: true, completionUnread: false }]],
  })
  plugin.apply(context.ctx)
  check('a request already pending at load is not announced', FakeNotification.instances.length === 0, FakeNotification.instances.length)
  context.setPending('s', { key: 'fresh', kind: 'approval', sessionId: 's' })
  check('a request on the conversation in view stays silent', FakeNotification.instances.length === 0, FakeNotification.instances.length)
  documentStub.hasFocus = () => false
  context.setPending('s', { key: 'unfocused', kind: 'approval', sessionId: 's' })
  check('the same request announces once the window is not in front', FakeNotification.instances.length === 1, FakeNotification.instances.length)
  context.disposeAll()
}

// 14. A Host without ui-session keeps the rest working.
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'No session service', running: false, retainedBy: {}, blank: false } },
    form: createForm({}),
    uiSession: false,
  })
  plugin.apply(context.ctx)
  context.status('s', true)
  context.status('s', false)
  check('without ui-session, completions still announce', FakeNotification.instances.length === 1, FakeNotification.instances.length)
  context.disposeAll()
}

// 15. Disposal removes every subscription.
{
  reset()
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Gone', running: false, retainedBy: {}, blank: false } },
    form: createForm({}),
  })
  plugin.apply(context.ctx)
  context.status('s', true)
  context.disposeAll()
  context.status('s', false)
  check('an unloaded plugin stops announcing', FakeNotification.instances.length === 0, FakeNotification.instances.length)
}

// ---- unread card ------------------------------------------------------

{
  reset()
  const context = makeCtx({ form: createForm({}) })
  plugin.apply(context.ctx)
  const entry = context.row('shell.overlay')
  check('the unread card registers into shell.overlay', entry !== undefined, context.registrations.map(registered => registered.options?.name))
  check('the unread card has its own id and order', entry?.options?.id === 'local.dshNotify.unread' && entry?.options?.order === 20, entry?.options)
  check('an empty unread set renders nothing', renderCard(entry, context) === null, renderCard(entry, context))

  context.setUnread('a', true, { id: 'a', displayTitle: 'Older', updatedAt: 10, blank: false })
  const single = renderCard(entry, context)
  check('the card names the only unread conversation', textOf(at(single, 0, 0)) === '“Older” has a new reply', textOf(at(single, 0, 0)))
  check(
    'the card is a panel, not a one-line pill',
    single?.props?.style?.borderRadius === '12px' && single?.props?.style?.width === '300px',
    single?.props?.style,
  )
  check(
    'the header reads as a band above the list',
    at(single, 0)?.props?.style?.borderBottom?.includes('1px solid') === true
      && at(single, 0)?.props?.style?.background?.includes('bg-layer-2') === true,
    at(single, 0)?.props?.style,
  )
  check('the summary is the heaviest text in the card', at(single, 0, 0, 1)?.props?.style?.fontWeight === '600', at(single, 0, 0, 1)?.props?.style)
  check('the card lists the unread conversation', textOf(at(single, 1, 0)) === 'Older', textOf(at(single, 1, 0)))
  at(single, 1, 0).props.onClick()
  check('clicking a list row opens that conversation', context.opened.length === 1 && context.opened[0] === 'a', context.opened)

  context.setUnread('b', true, { id: 'b', displayTitle: 'Newer', updatedAt: 99, blank: false })
  const many = renderCard(entry, context)
  check('several unread replies count themselves', textOf(at(many, 0, 0)) === '2 conversations have new replies', textOf(at(many, 0, 0)))
  check('the newest conversation comes first', textOf(at(many, 1, 0)) === 'Newer', textOf(at(many, 1, 0)))
  at(many, 1, 1).props.onClick()
  check('the second row opens its own conversation', context.opened.at(-1) === 'a', context.opened)

  context.setUnread('c', true, { id: 'c', displayTitle: 'Third', updatedAt: 50, blank: false })
  context.setUnread('d', true, { id: 'd', displayTitle: 'Fourth', updatedAt: 40, blank: false })
  const four = renderCard(entry, context)
  check('the card caps its list at three rows', at(four, 1)?.children?.length === 3, at(four, 1)?.children?.length)
  check('the card reports the hidden remainder', textOf(at(four, 2)) === '1 more', textOf(at(four, 2)))
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({ form: createForm({ hideTitle: true }) })
  plugin.apply(context.ctx)
  const entry = context.row('shell.overlay')
  context.setUnread('a', true, { id: 'a', displayTitle: 'Secret', updatedAt: 1, blank: false })
  const card = renderCard(entry, context)
  check('privacy mode keeps titles out of the card', textOf(at(card, 0, 0)) === 'A conversation has a new reply', textOf(at(card, 0, 0)))
  check('privacy mode drops the conversation list', at(card, 1) === null, at(card, 1))
  check('a bodyless card drops the header band', at(card, 0)?.props?.style?.borderBottom === undefined, at(card, 0)?.props?.style)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({ form: createForm({ master: false }) })
  plugin.apply(context.ctx)
  const entry = context.row('shell.overlay')
  context.setUnread('a', true, { id: 'a', displayTitle: 'Muted', updatedAt: 1, blank: false })
  check('the master switch hides the unread card', renderCard(entry, context) === null, renderCard(entry, context))
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({ form: createForm({ unread: false }) })
  plugin.apply(context.ctx)
  const entry = context.row('shell.overlay')
  context.setUnread('a', true, { id: 'a', displayTitle: 'Off', updatedAt: 1, blank: false })
  check('the unread switch hides the card', renderCard(entry, context) === null, renderCard(entry, context))
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({
    form: createForm({}),
    statuses: [['blank', { running: false, completionUnread: true }]],
  })
  context.addRow('blank', { id: 'blank', displayTitle: '', updatedAt: 1, blank: true })
  plugin.apply(context.ctx)
  const entry = context.row('shell.overlay')
  check('a blank draft never appears in the card', renderCard(entry, context) === null, renderCard(entry, context))
  context.disposeAll()
}

// ---- card placement ---------------------------------------------------

{
  reset()
  const context = makeCtx({ form: createForm({}) })
  plugin.apply(context.ctx)
  const entry = context.row('shell.overlay')
  context.setUnread('a', true, { id: 'a', displayTitle: 'Placed', updatedAt: 1, blank: false })
  const card = renderCard(entry, context)
  check('the default spot clears the composer', card?.props?.style?.right === '20px' && card?.props?.style?.bottom === '140px', card?.props?.style)
  check('the card floats above the columns', card?.props?.style?.position === 'fixed', card?.props?.style?.position)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({ form: createForm({ unreadPosition: 'right:200,bottom:300' }) })
  plugin.apply(context.ctx)
  const entry = context.row('shell.overlay')
  context.setUnread('a', true, { id: 'a', displayTitle: 'Stored', updatedAt: 1, blank: false })
  const card = renderCard(entry, context)
  check('a stored position is restored', card?.props?.style?.right === '200px' && card?.props?.style?.bottom === '300px', card?.props?.style)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({ form: createForm({ unreadPosition: 'right:5000,bottom:5000' }) })
  plugin.apply(context.ctx)
  const entry = context.row('shell.overlay')
  context.setUnread('a', true, { id: 'a', displayTitle: 'Far', updatedAt: 1, blank: false })
  const card = renderCard(entry, context)
  check(
    'an off-screen position is clamped into the window',
    card?.props?.style?.right === '892px' && card?.props?.style?.bottom === '672px',
    card?.props?.style,
  )
  context.disposeAll()
}
{
  reset()
  const form = createForm({})
  const context = makeCtx({ form })
  plugin.apply(context.ctx)
  const entry = context.row('shell.overlay')
  context.setUnread('a', true, { id: 'a', displayTitle: 'Drag me', updatedAt: 1, blank: false })
  const card = renderCard(entry, context)
  at(card, 0, 0).props.onPointerDown({ button: 0, clientX: 600, clientY: 700 })
  dispatch('pointermove', { clientX: 560, clientY: 660 })
  dispatch('pointerup', {})
  await tick()
  check(
    'a drag stores the new position in the Host setting',
    form.writes.at(-1)?.field === 'unreadPosition' && form.writes.at(-1)?.value === 'right:60,bottom:120',
    form.writes.at(-1),
  )
  check('the drag leaves no listeners behind', (documentListeners.get('pointermove') ?? []).length === 0, documentListeners.get('pointermove'))
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({ form: createForm({}) })
  plugin.apply(context.ctx)
  const entry = context.row('shell.overlay')
  context.setUnread('a', true, { id: 'a', displayTitle: 'Close me', updatedAt: 1, blank: false })
  const view = cardView(entry, context)
  check('the card offers a close button', at(view.tree, 0, 1)?.props?.['aria-label'] === 'Close', at(view.tree, 0, 1)?.props)

  at(view.tree, 0, 1).props.onClick()
  const asked = view.tree
  check('one press only asks before hiding the card', asked !== null, asked)
  check('the confirm footer explains the consequence', textOf(at(asked, 3, 0)).includes('stays hidden for this run'), textOf(at(asked, 3, 0)))
  check(
    'the confirm footer offers cancel and hide',
    textOf(at(asked, 3, 1, 0)) === 'Cancel' && textOf(at(asked, 3, 1, 1)) === 'Hide',
    [textOf(at(asked, 3, 1, 0)), textOf(at(asked, 3, 1, 1))],
  )
  check('the list is still there behind the question', at(asked, 1)?.children?.length === 1, at(asked, 1)?.children?.length)

  at(asked, 3, 1, 0).props.onClick()
  check('cancel keeps the card open', view.tree !== null, view.tree)
  check('cancel removes the question', at(view.tree, 3) === null, at(view.tree, 3))

  at(view.tree, 0, 1).props.onClick()
  at(view.tree, 0, 1).props.onClick()
  check('a second press on the close button withdraws the question', at(view.tree, 3) === null, at(view.tree, 3))

  at(view.tree, 0, 1).props.onClick()
  at(view.tree, 3, 1, 1).props.onClick()
  check('confirming hides the card for this run', view.tree === null, view.tree)

  const face = entry.options.inject()
  face.setPref('unread', false)
  await tick()
  face.setPref('unread', true)
  await tick()
  check('re-enabling the indicator brings the card back', view.tree !== null, view.tree)
  check('the returning card does not reopen on the question', at(view.tree, 3) === null, at(view.tree, 3))
  context.disposeAll()
}

// ---- settings rows ----------------------------------------------------

{
  reset()
  const context = makeCtx({ form: createForm({}) })
  plugin.apply(context.ctx)
  const rows = context.settingsRows()
  check('seven preference rows are contributed to General', rows.length === 7, rows.map(entry => entry.options?.id))
  check(
    'the rows keep ids and orders clear of the shipped ones',
    JSON.stringify(rows.map(entry => [entry.options.id, entry.options.order])) === JSON.stringify([
      ['local.dshNotify.master', 60],
      ['local.dshNotify.completion', 61],
      ['local.dshNotify.approvals', 62],
      ['local.dshNotify.pending', 63],
      ['local.dshNotify.sound', 64],
      ['local.dshNotify.hideTitle', 65],
      ['local.dshNotify.unreadIndicator', 66],
    ]),
    rows.map(entry => [entry.options?.id, entry.options?.order]),
  )
  check('every row declares the locale namespace', rows.every(entry => entry.options.locale === 'local.dshNotify'), rows.map(entry => entry.options?.locale))

  const master = mount(rows[0].Component, rowProps(rows[0]))
  check('the master row shows its copy', textOf(master.tree).includes('Notifications') && textOf(master.tree).includes('Desktop notifications and a chime'), textOf(master.tree))
  const masterSwitch = at(master.tree, 1, 0)
  check('the master row starts on', masterSwitch?.props?.['aria-checked'] === true, masterSwitch?.props)
  check('the master row uses an accessible switch role', masterSwitch?.props?.role === 'switch' && masterSwitch?.props?.['aria-label'] === 'Notifications', masterSwitch?.props)
  check(
    'the on state matches the shipped switch: primary fill, 36×20 track',
    masterSwitch?.props?.style?.background === 'var(--dsw-alias-label-primary, #101115)'
      && masterSwitch?.props?.style?.width === '36px'
      && masterSwitch?.props?.style?.height === '20px',
    masterSwitch?.props?.style,
  )
  check(
    'the knob sits inset on the far side when on',
    at(master.tree, 1, 0, 0)?.props?.style?.left === '18px' && at(master.tree, 1, 0, 0)?.props?.style?.width === '16px',
    at(master.tree, 1, 0, 0)?.props?.style,
  )
  masterSwitch.props.onClick()
  await tick()
  check('the master switch writes the Host setting', context.form.writes.at(-1)?.field === 'master' && context.form.writes.at(-1)?.value === false, context.form.writes)
  check('the switch reflects the accepted value', at(master.tree, 1, 0)?.props?.['aria-checked'] === false, at(master.tree, 1, 0)?.props?.['aria-checked'])
  check('the off state uses the neutral track', at(master.tree, 1, 0)?.props?.style?.background === 'rgba(127, 127, 127, 0.32)', at(master.tree, 1, 0)?.props?.style)

  const chevron = at(master.tree, 1, 1)
  check('the master row ends with a disclosure button', chevron?.props?.type === 'button' && chevron?.props?.['aria-expanded'] === false, chevron?.props)
  check('the disclosure button explains itself on hover', chevron?.props?.title === 'More notification settings', chevron?.props?.title)
  check('the disclosure button has an accessible name', chevron?.props?.['aria-label'] === 'More notification settings', chevron?.props?.['aria-label'])
  check('the chevron points down while collapsed', at(master.tree, 1, 1, 0)?.props?.style?.transform === 'none', at(master.tree, 1, 1, 0)?.props?.style)
  chevron.props.onClick()
  check('the disclosure button opens the sub-rows', at(master.tree, 1, 1)?.props?.['aria-expanded'] === true, at(master.tree, 1, 1)?.props?.['aria-expanded'])
  check('the chevron flips while expanded', at(master.tree, 1, 1, 0)?.props?.style?.transform === 'rotate(180deg)', at(master.tree, 1, 1, 0)?.props?.style)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({ form: createForm({}) })
  plugin.apply(context.ctx)
  const rows = context.settingsRows()
  const childRows = rows.slice(1)
  check(
    'the sub-rows stay hidden until the chevron is used',
    childRows.every(entry => entry.Component(rowProps(entry)) === null),
    childRows.map(entry => entry.options?.id),
  )
  openDisclosure(context)
  check(
    'the chevron reveals every sub-row',
    childRows.every(entry => entry.Component(rowProps(entry)) !== null),
    childRows.map(entry => entry.options?.id),
  )
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({ form: createForm({ master: false }) })
  plugin.apply(context.ctx)
  openDisclosure(context)
  const rows = context.settingsRows()
  const childRows = rows.slice(1)
  check(
    'the sub-rows disappear while the master switch is off',
    childRows.every(entry => entry.Component(rowProps(entry)) === null),
    childRows.map(entry => entry.options?.id),
  )
  check('the master row itself stays visible', rows[0].Component(rowProps(rows[0])) !== null, rows[0].options?.id)
  const master = expand(rows[0].Component(rowProps(rows[0])))
  check('the disclosure is muted while the master switch is off', at(master, 1, 1)?.props?.disabled === true, at(master, 1, 1)?.props)
  check('the disclosure keeps its accessible name while muted', at(master, 1, 1)?.props?.['aria-label'] === 'More notification settings', at(master, 1, 1)?.props?.['aria-label'])
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({ form: createForm({}) })
  plugin.apply(context.ctx)
  openDisclosure(context)
  const rows = context.settingsRows()
  const master = expand(rows[0].Component(rowProps(rows[0])))
  const child = expand(rows[2].Component(rowProps(rows[2])))
  check('the master row starts with its own title, unmarked', textOf(master).startsWith('Notifications'), textOf(master))
  check('a sub-row starts with the child marker', textOf(child).startsWith('—'), textOf(child))
  check('a sub-row indents under the master row', child?.props?.style?.paddingLeft === '20px', child?.props?.style)
  check('the master row is not indented', master?.props?.style?.paddingLeft === undefined, master?.props?.style)
  const marker = at(child, 0, 0)
  check('the child marker is hidden from assistive technology', marker?.props?.['aria-hidden'] === true, marker?.props)
  check('the child marker owns a fixed gutter', marker?.props?.style?.width === '18px', marker?.props?.style)
  check('the title itself carries no marker', textOf(at(child, 0, 1, 0)) === 'Approval requests', textOf(at(child, 0, 1, 0)))
  check('the description aligns with the title', textOf(at(child, 0, 1, 1)).startsWith('Notify when a tool'), textOf(at(child, 0, 1, 1)))
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({ form: createForm({}) })
  plugin.apply(context.ctx)
  const rows = context.settingsRows()

  openDisclosure(context)
  const completion = mount(rows[1].Component, rowProps(rows[1]))
  check('the completion row shows its copy', textOf(completion.tree).includes('When a conversation finishes'), textOf(completion.tree))
  const closedSelect = at(completion.tree, 1, 0, 0)
  check('the completion row renders a dropdown', closedSelect?.props?.['aria-haspopup'] === 'listbox', closedSelect?.props)
  check('the dropdown shows the accepted value', textOf(closedSelect).includes('Only when unfocused'), textOf(closedSelect))
  closedSelect.props.onClick()
  const menu = at(completion.tree, 1, 0, 1)
  check('opening the dropdown lists every choice', menu?.children?.length === 3, menu?.children?.map(option => textOf(option)))
  menu.children[2].props.onClick()
  await tick()
  check('choosing an option writes the Host setting', context.form.writes.at(-1)?.field === 'completion' && context.form.writes.at(-1)?.value === 'always', context.form.writes)
  check('the dropdown closes and shows the new value', textOf(at(completion.tree, 1, 0, 0)).includes('Always'), textOf(at(completion.tree, 1, 0, 0)))

  const hideTitle = mount(rows[5].Component, rowProps(rows[5]))
  const hideSwitch = at(hideTitle.tree, 1, 0)
  check('privacy mode starts off', hideSwitch?.props?.['aria-checked'] === false, hideSwitch?.props?.['aria-checked'])
  hideSwitch.props.onClick()
  await tick()
  check('the privacy switch writes the Host setting', context.form.writes.at(-1)?.field === 'hideTitle' && context.form.writes.at(-1)?.value === true, context.form.writes)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({ form: createForm({}) })
  plugin.apply(context.ctx)
  openDisclosure(context)
  const rows = context.settingsRows()
  const unreadRow = mount(rows[6].Component, rowProps(rows[6]))
  check('the unread row shows its copy', textOf(unreadRow.tree).includes('Unread replies'), textOf(unreadRow.tree))
  const indicatorSwitch = at(unreadRow.tree, 1, 0)
  check('the unread card starts on', indicatorSwitch?.props?.['aria-checked'] === true, indicatorSwitch?.props)
  indicatorSwitch.props.onClick()
  await tick()
  check(
    'the unread switch writes the Host setting',
    context.form.writes.at(-1)?.field === 'unread' && context.form.writes.at(-1)?.value === false,
    context.form.writes.at(-1),
  )
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({ form: createForm({ sound: 'off' }) })
  plugin.apply(context.ctx)
  openDisclosure(context)
  const rows = context.settingsRows()
  const sound = mount(rows[4].Component, rowProps(rows[4]))
  check('the sound row keeps only the preview control beside the dropdown', textOf(sound.tree).includes('Preview'), textOf(sound.tree))
  check('the sound row no longer draws a separate file button', textOf(sound.tree).includes('Choose file') === false, textOf(sound.tree))
  check('the file input exists before a sound is chosen', at(sound.tree, 1, 0, 1)?.props?.type === 'file', at(sound.tree, 1, 0, 1)?.props)

  at(sound.tree, 1, 0, 0, 1, 0).props.onClick()
  const options = at(sound.tree, 1, 0, 0, 1, 1)
  check('the sound dropdown lists every choice', options?.children?.length === 3, options?.children?.map(option => textOf(option)))
  options.children[2].props.onClick()
  await tick()
  check('choosing a custom sound opens the file dialog at once', refClicks.length === 1, refClicks)
  check('choosing a custom sound writes the Host setting', context.form.writes.at(-1)?.field === 'sound' && context.form.writes.at(-1)?.value === 'custom', context.form.writes)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({ form: createForm({ sound: 'custom' }) })
  plugin.apply(context.ctx)
  openDisclosure(context)
  const rows = context.settingsRows()
  const sound = mount(rows[4].Component, rowProps(rows[4]))
  check('a stored custom sound keeps the preview control', textOf(sound.tree).includes('Preview'), textOf(sound.tree))
  const face = rows[4].options.inject()
  face.previewSound()
  check('previewing a custom sound without a file falls back to the chime', tones.length === 2, tones.length)
  context.disposeAll()
}

// ---- custom sound validation -----------------------------------------

{
  reset()
  const context = makeCtx({ form: createForm({}) })
  plugin.apply(context.ctx)
  const face = context.settingsRows()[0].options.inject()
  const format = await face.acceptAudio({ name: 'song.txt', size: 1024 })
  check('a non-audio file is refused', format.ok === false && format.reason === 'format', format)
  const big = await face.acceptAudio({ name: 'long.wav', size: 2 * 1024 * 1024 })
  check('a file above 1 MB is refused', big.ok === false && big.reason === 'size', big)
  media.duration = 9
  const long = await face.acceptAudio({ name: 'nine.wav', size: 4096 })
  check('a sound longer than 5 seconds is refused', long.ok === false && long.reason === 'duration', long)
  media.duration = 3.2
  const accepted = await face.acceptAudio({ name: 'chime.wav', size: 4096 })
  check('an accepted sound is stored', accepted.ok === true && storage.has('dsh-notify.audio.v1'), accepted)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({ form: createForm({ sound: 'custom' }) })
  plugin.apply(context.ctx)
  const face = context.settingsRows()[0].options.inject()
  await face.acceptAudio({ name: 'chime.wav', size: 4096 })
  context.addRow('s', { id: 's', displayTitle: 'Custom', running: false, retainedBy: {}, blank: false })
  context.status('s', true)
  context.status('s', false)
  check('a stored custom sound plays instead of the chime', media.played.length === 1 && tones.length === 0, { played: media.played, tones: tones.length })
  context.disposeAll()
}

// ---- preferences transport --------------------------------------------

{
  reset()
  storage.set('dsh-notify.prefs.v1', JSON.stringify({ sound: 'off' }))
  const context = makeCtx({
    rows: { s: { id: 's', displayTitle: 'Fallback', running: false, retainedBy: {}, blank: false } },
    form: null,
  })
  plugin.apply(context.ctx)
  check('without the settings transport no rows are contributed', context.settingsRows().length === 0, context.settingsRows().length)
  context.status('s', true)
  context.status('s', false)
  check('notifications keep working from browser storage', FakeNotification.instances.length === 1, FakeNotification.instances.length)
  check('the stored preference is honoured', tones.length === 0, tones.length)
  context.disposeAll()
}
{
  reset()
  const context = makeCtx({ formMissing: true })
  plugin.apply(context.ctx)
  check('a namespace the Host does not serve contributes no rows', context.settingsRows().length === 0, context.settingsRows().length)
  check('the missing namespace is reported once', context.warns.length === 1, context.warns)
  context.disposeAll()
}
{
  reset()
  storage.set('dsh-reply-notify.prefs.v1', JSON.stringify({ quietWhenFocused: false, sound: false }))
  const form = createForm({}, { user: {} })
  const context = makeCtx({ form })
  plugin.apply(context.ctx)
  await tick()
  await tick()
  check(
    'legacy browser preferences are migrated once',
    JSON.stringify(form.writes) === JSON.stringify([
      { field: 'completion', value: 'always' },
      { field: 'sound', value: 'off' },
    ]),
    form.writes,
  )
  check('the migrated legacy key is removed', storage.has('dsh-reply-notify.prefs.v1') === false, storage.has('dsh-reply-notify.prefs.v1'))
  context.disposeAll()
}
{
  reset()
  storage.set('dsh-reply-notify.prefs.v1', JSON.stringify({ quietWhenFocused: true, sound: true }))
  const form = createForm({ sound: 'off' }, { user: { sound: 'off' } })
  const context = makeCtx({ form })
  plugin.apply(context.ctx)
  await tick()
  await tick()
  check('an existing Host value is never overwritten by migration', form.writes.length === 0, form.writes)
  check('the legacy key is dropped even without a write', storage.has('dsh-reply-notify.prefs.v1') === false, storage.has('dsh-reply-notify.prefs.v1'))
  context.disposeAll()
}

// ---- locale -----------------------------------------------------------

{
  reset()
  const context = makeCtx({ form: createForm({}) })
  plugin.apply(context.ctx)
  const languages = Object.keys(localeState.dicts)
  check('eight dictionaries are registered', JSON.stringify(languages) === JSON.stringify(['en', 'zh', 'ja', 'es', 'fr', 'de', 'ru', 'pt']), languages)
  const base = Object.keys(localeState.dicts.en).sort()
  const mismatched = languages.filter((language) => {
    const keys = Object.keys(localeState.dicts[language]).sort()
    return JSON.stringify(keys) !== JSON.stringify(base)
  })
  check('every dictionary carries the same keys', mismatched.length === 0, mismatched)

  localeState.active = 'zh'
  const zh = makeCtx({
    rows: { z: { id: 'z', displayTitle: '修复', running: false, retainedBy: {}, blank: false } },
    form: createForm({}),
  })
  plugin.apply(zh.ctx)
  zh.status('z', true)
  zh.status('z', false)
  check('Chinese copy follows the active locale', FakeNotification.instances.at(-1)?.title === '回复已完成', FakeNotification.instances.at(-1)?.title)
  check('Chinese bodies keep the title', FakeNotification.instances.at(-1)?.options?.body === '「修复」已完成回复', FakeNotification.instances.at(-1)?.options?.body)
  context.disposeAll()
  zh.disposeAll()
}

// ---- packaging --------------------------------------------------------

{
  const locales = readdirSync(join(root, 'locale')).filter(name => name.endsWith('.json')).map(name => name.replace('.json', '')).sort()
  check('the plugin page ships eight locales', JSON.stringify(locales) === JSON.stringify(['de', 'en', 'es', 'fr', 'ja', 'pt', 'ru', 'zh']), locales)
  let complete = true
  let detail
  for (const locale of locales) {
    const file = JSON.parse(readFileSync(join(root, 'locale', `${locale}.json`), 'utf8'))
    if (typeof file.meta?.title !== 'string' || typeof file.meta?.description !== 'string') {
      complete = false
      detail = locale
    }
  }
  check('every plugin-page locale carries title and description', complete, detail)
  check('the manifest exports the client bundle', PACKAGE.exports?.['./client'] === './client.js', PACKAGE.exports)
  check('the manifest declares both halves', PACKAGE.dsh?.bundle?.patch === './cordis.patch.yml' && PACKAGE.dsh?.client?.platform === 'web', PACKAGE.dsh)
}

// ---- report -----------------------------------------------------------

let failed = 0
for (const result of results) {
  const mark = result.ok ? 'PASS' : 'FAIL'
  if (!result.ok) failed++
  console.log(`${mark}  ${result.name}${result.ok ? '' : `  (actual: ${JSON.stringify(result.detail)})`}`)
}
console.log(failed === 0 ? `\n${results.length} checks passed` : `\n${failed} of ${results.length} checks failed`)
process.exit(failed === 0 ? 0 : 1)
