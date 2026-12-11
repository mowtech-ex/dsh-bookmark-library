/**
 * Host half of the bookmark-library bundle.
 *
 * Owns the local bookmark library service, exposes it to the agent as the
 * `bookmarks` tool, and registers one authenticated `/api/bookmark-library`
 * route so the Web Client can read the same library.
 */

import { BookmarkLibrary, normalizeConfig } from './lib/library.js'
import { createBookmarkTool } from './lib/tool.js'

export const name = 'bookmark-library'

/** The tool registry must be ready when this plugin activates. */
export const inject = ['tools']

const API_PATH = '/api/bookmark-library'

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {object} [config] optional row configuration (see lib/library.js normalizeConfig)
 */
export function apply(ctx, config) {
  const resolved = normalizeConfig(config)
  const logger = ctx.logger('bookmark-library')
  const library = new BookmarkLibrary({
    config: resolved,
    log: (level, message) => {
      const method = logger && typeof logger[level] === 'function' ? logger[level] : logger?.info
      try {
        if (typeof method === 'function') method.call(logger, message)
        else console.log(`[bookmark-library] ${message}`)
      } catch {
        // Logging must never break the library.
      }
    },
  })

  ctx.effect(() => () => library.dispose(), 'bookmark-library: lifecycle')

  ctx.effect(
    () => ctx.tools.register(createBookmarkTool(library)),
    'bookmark-library: bookmarks tool',
  )

  // The browser bridge is optional: a non-Web profile still gets the agent tool.
  ctx.inject(['connection'], (connectionCtx) => {
    connectionCtx.effect(
      () => connectionCtx.connection.fetch.register({
        path: API_PATH,
        methods: ['GET', 'POST'],
        requestBody: 'buffered',
        fetch: request => library.handleHttp(request),
      }),
      'bookmark-library: local HTTP bridge',
    )
  })

  void library.init().catch((error) => {
    try {
      logger?.error?.(`初始化失败：${error instanceof Error ? error.message : String(error)}`)
    } catch {
      // Ignore logging failures.
    }
  })
}
