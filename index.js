/**
 * Host half of the notification bundle.
 *
 * Every effect lives in the browser half; this side declares the live
 * preferences the browser edits, so they persist in the profile's Cordis patch
 * instead of one browser's storage, and tells Settings not to generate a second
 * form for the same fields.
 *
 * The schema builder is loaded from the bundle's own dependency tree when it
 * has one, and from the running Harness otherwise: a profile installs a local
 * checkout as a symlink without installing its dependencies, so the bundle
 * reuses the Host's own `@deepseek-ai/schemastery` instead of shipping a second
 * copy. That also keeps the install offline and dependency-free.
 */
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Directories that may hold the running Harness's own `node_modules`. */
function hostAnchors() {
  const anchors = []
  const fromEnv = process.env.DSH_INSTALL_DIR
  if (typeof fromEnv === 'string' && fromEnv !== '') anchors.push(fromEnv)
  // The Desktop host receives the runtime directory as its first argument.
  const runtimeDir = process.argv[2]
  if (typeof runtimeDir === 'string' && runtimeDir !== '') {
    anchors.push(join(runtimeDir, 'node_modules', '@deepseek-ai', 'dsh'))
  }
  // Electron exposes `resources/`, where the packaged runtime lives.
  if (typeof process.resourcesPath === 'string' && process.resourcesPath !== '') {
    anchors.push(join(process.resourcesPath, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh'))
    anchors.push(join(process.resourcesPath, 'app', 'dsh', 'node_modules', '@deepseek-ai', 'dsh'))
  }
  return anchors
}

/** Resolve a package from one of the Host anchors. */
function resolveFromHost(specifier) {
  for (const anchor of hostAnchors()) {
    try {
      return createRequire(join(anchor, 'package.json')).resolve(specifier)
    } catch {
      // Try the next anchor; a wrong guess must not end the search.
    }
  }
  return undefined
}

/** Load the Host's schema builder, preferring an installed one. */
async function loadSchema() {
  try {
    const installed = await import('@deepseek-ai/schemastery')
    return installed.default ?? installed
  } catch {
    // Not installed with the bundle: reuse the running Harness's copy.
  }
  const resolved = resolveFromHost('@deepseek-ai/schemastery')
  if (resolved === undefined) {
    throw new Error('dsh-notify: the Host does not expose @deepseek-ai/schemastery; install the bundle with its dependencies')
  }
  const loaded = await import(pathToFileURL(resolved).href)
  return loaded.default ?? loaded
}

const z = await loadSchema()

/**
 * Live preferences projected to the browser. Each field is `.volatile()`, so a
 * form write updates this plugin in place instead of restarting it.
 */
export const Config = z.object({
  /** Master switch; off silences every notification, the chime, and the pill. */
  master: z.boolean().default(true).volatile(),
  /** When a finished turn announces itself. */
  completion: z.union(['never', 'unfocused', 'always']).default('unfocused').volatile(),
  /** Announce a tool or action that waits for approval. */
  approvals: z.boolean().default(true).volatile(),
  /** Announce a plan review, a question, or an input request that waits for you. */
  pending: z.boolean().default(true).volatile(),
  /** Chime played with each notification. */
  sound: z.union(['off', 'default', 'custom']).default('default').volatile(),
  /** Keep the conversation title out of notifications and the unread card. */
  hideTitle: z.boolean().default(false).volatile(),
  /** Show the unread card; it can also be dismissed for the current run. */
  unread: z.boolean().default(true).volatile(),
  /** Where the unread card sits, as `right:<px>,bottom:<px>`; empty is the default spot. */
  unreadPosition: z.string().default('').volatile(),
})

/**
 * Register the plugin.
 * @param ctx - Host plugin context.
 */
export function apply(ctx) {
  // A packaged page means no generated one: the browser half draws these fields
  // in Settings → General and writes them through the config-form transport.
  ctx.inject(['settings'], (child) => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber), 'dsh-notify: settings presentation')
  })
}
