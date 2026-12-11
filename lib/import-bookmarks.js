/**
 * Discover and parse browser bookmark exports.
 *
 * Chrome-family browsers keep JSON trees (Chrome, Edge, Brave, Vivaldi,
 * Chromium), while most other browsers export Netscape-style HTML. Both forms
 * are normalized to `{ url, title, folder, addedAt }` records.
 */

import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const CHROME_EPOCH_MS = Date.UTC(1601, 0, 1)

/** Bookmark files worth checking, by platform. */
export function browserBookmarkCandidates(platform = process.platform) {
  const home = os.homedir()
  if (platform === 'win32') {
    const local = process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local')
    const appData = process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming')
    return [
      { browser: 'Chrome', formats: ['json'], roots: [path.join(local, 'Google', 'Chrome', 'User Data')] },
      { browser: 'Edge', formats: ['json'], roots: [path.join(local, 'Microsoft', 'Edge', 'User Data')] },
      { browser: 'Brave', formats: ['json'], roots: [path.join(local, 'BraveSoftware', 'Brave-Browser', 'User Data')] },
      { browser: 'Vivaldi', formats: ['json'], roots: [path.join(local, 'Vivaldi', 'User Data')] },
      { browser: 'Chromium', formats: ['json'], roots: [path.join(local, 'Chromium', 'User Data')] },
      { browser: 'Firefox', formats: ['html'], roots: [path.join(appData, 'Mozilla', 'Firefox', 'Profiles')] },
    ]
  }
  if (platform === 'darwin') {
    const support = path.join(home, 'Library', 'Application Support')
    return [
      { browser: 'Chrome', formats: ['json'], roots: [path.join(support, 'Google', 'Chrome')] },
      { browser: 'Edge', formats: ['json'], roots: [path.join(support, 'Microsoft Edge')] },
      { browser: 'Brave', formats: ['json'], roots: [path.join(support, 'BraveSoftware', 'Brave-Browser')] },
      { browser: 'Vivaldi', formats: ['json'], roots: [path.join(support, 'Vivaldi')] },
      { browser: 'Chromium', formats: ['json'], roots: [path.join(support, 'Chromium')] },
      { browser: 'Firefox', formats: ['html'], roots: [path.join(support, 'Firefox', 'Profiles')] },
    ]
  }
  return [
    { browser: 'Chrome', formats: ['json'], roots: [path.join(home, '.config', 'google-chrome')] },
    { browser: 'Edge', formats: ['json'], roots: [path.join(home, '.config', 'microsoft-edge')] },
    { browser: 'Brave', formats: ['json'], roots: [path.join(home, '.config', 'BraveSoftware', 'Brave-Browser')] },
    { browser: 'Chromium', formats: ['json'], roots: [path.join(home, '.config', 'chromium')] },
    { browser: 'Firefox', formats: ['html'], roots: [path.join(home, '.mozilla', 'firefox')] },
  ]
}

const PROFILE_NAME = /^(Default|Profile \d+|Guest Profile|System Profile)$/

/** Existing profile-level bookmark files for one browser root. */
async function profileBookmarkFiles(root, format) {
  const found = []
  let entries
  try {
    entries = await fs.readdir(root, { withFileTypes: true })
  } catch {
    return found
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !PROFILE_NAME.test(entry.name)) continue
    const file = path.join(root, entry.name, format === 'json' ? 'Bookmarks' : 'bookmarks.html')
    try {
      const stat = await fs.stat(file)
      if (stat.isFile() && stat.size > 0) found.push(file)
    } catch {
      // A profile without a bookmark file is normal.
    }
  }
  return found
}

/**
 * Resolve the bookmark files this run should import.
 * @param {{ bookmarksPath?: string, source?: string }} config
 * @returns {Promise<Array<{ browser: string, file: string, format: 'json'|'html' }>>}
 */
export async function discoverBookmarkSources(config = {}) {
  if (typeof config.bookmarksPath === 'string' && config.bookmarksPath.trim()) {
    const file = path.resolve(config.bookmarksPath.trim())
    const format = /\.html?$/i.test(file) ? 'html' : 'json'
    return [{ browser: 'file', file, format }]
  }
  const wanted = typeof config.source === 'string' ? config.source.toLowerCase() : 'auto'
  const all = []
  for (const candidate of browserBookmarkCandidates()) {
    if (wanted !== 'auto' && candidate.browser.toLowerCase() !== wanted) continue
    for (const root of candidate.roots) {
      for (const format of candidate.formats) {
        for (const file of await profileBookmarkFiles(root, format)) {
          all.push({ browser: candidate.browser, file, format })
        }
      }
    }
  }
  return all
}

/** Chrome timestamp (microseconds since 1601-01-01) to epoch milliseconds. */
function chromeTime(value) {
  const micros = Number(value)
  if (!Number.isFinite(micros) || micros <= 0) return null
  const ms = CHROME_EPOCH_MS + micros / 1000
  return Number.isFinite(ms) ? ms : null
}

function cleanUrl(input) {
  if (typeof input !== 'string') return null
  const raw = input.trim()
  if (!raw || raw.length > 4000) return null
  let url
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  return url.toString()
}

function makeLink(url, title, folder, addedAt) {
  return {
    url,
    title: normalizeTitle(title) || url,
    folder: pathOrRoot(folder),
    addedAt: Number.isFinite(addedAt) ? addedAt : null,
  }
}

function normalizeTitle(title) {
  return String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
}

function pathOrRoot(parts) {
  if (!Array.isArray(parts) || parts.length === 0) return ''
  return parts
    .map(part => normalizeTitle(part))
    .filter(Boolean)
    .slice(-2)
    .join(' / ')
    .slice(0, 160)
}

/**
 * Parse a Chrome-family bookmarks JSON file.
 * @param {string} text
 * @returns {Array<{ url: string, title: string, folder: string, addedAt: number|null }>}
 */
export function parseChromeBookmarks(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return []
  }
  const links = []
  const seen = new Set()
  const walk = (node, folders) => {
    if (!node || typeof node !== 'object') return
    if (node.type === 'url' || (node.type === undefined && typeof node.url === 'string')) {
      const url = cleanUrl(node.url)
      if (!url || seen.has(url)) return
      seen.add(url)
      links.push(makeLink(url, node.name, folders, chromeTime(node.date_added) ?? null))
      return
    }
    const nextFolders = node.name ? [...folders, node.name] : folders
    if (Array.isArray(node.children)) {
      for (const child of node.children) walk(child, nextFolders)
    }
  }
  const roots = data && typeof data === 'object' ? data.roots : undefined
  if (roots && typeof roots === 'object') {
    for (const value of Object.values(roots)) walk(value, [])
  } else if (Array.isArray(data)) {
    for (const node of data) walk(node, [])
  }
  return links
}

/**
 * Parse a Netscape bookmark HTML export (Firefox, Safari, Chrome's HTML export).
 * @param {string} text
 * @returns {Array<{ url: string, title: string, folder: string, addedAt: number|null }>}
 */
export function parseNetscapeBookmarks(text) {
  const links = []
  const seen = new Set()
  const folders = []
  let depth = 0
  let pendingFolder = ''
  const token = /<DT\b[^>]*>|<H3\b[^>]*>([\s\S]*?)<\/H3>|<A\b([^>]*)>([\s\S]*?)<\/A>|(<\/DL\s*>)|(<DL\b[^>]*>)/gi
  for (const match of String(text).matchAll(token)) {
    const h3 = match[1]
    const attrs = match[2]
    const body = match[3]
    if (h3 !== undefined) {
      pendingFolder = htmlUnescape(h3).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
      continue
    }
    if (match[4] !== undefined) {
      depth = Math.max(0, depth - 1)
      folders.length = Math.min(folders.length, depth)
      continue
    }
    if (match[5] !== undefined) {
      depth += 1
      if (pendingFolder) {
        folders.length = depth
        folders[depth - 1] = pendingFolder
        pendingFolder = ''
      }
      continue
    }
    if (!attrs) continue
    const href = /\bHREF\s*=\s*"([^"]*)"/i.exec(attrs) ?? /\bHREF\s*=\s*([^\s>]+)/i.exec(attrs)
    if (!href) continue
    const url = cleanUrl(htmlUnescape(href[1]))
    if (!url || seen.has(url)) continue
    seen.add(url)
    const added = /\bADD_DATE\s*=\s*"(\d+)"/i.exec(attrs)
    links.push(makeLink(
      url,
      htmlUnescape(body ?? '').replace(/<[^>]*>/g, ' '),
      folders.slice(0, depth),
      added ? Number(added[1]) * 1000 : null,
    ))
  }
  return links
}

/** Parse an imported free-form list: Chrome JSON tree, Netscape HTML, or a `{url,title}` array. */
export function parseImportedContent(content, format) {
  const text = String(content ?? '').replace(/^\ufeff/, '')
  if (/<a\b[^>]*href=/i.test(text)) return parseNetscapeBookmarks(text)
  if (format === 'html') return parseNetscapeBookmarks(text)
  if (format === 'json') {
    let data
    try {
      data = JSON.parse(text)
    } catch {
      return []
    }
    if (Array.isArray(data)) return parsePlainList(data)
    const chrome = parseChromeBookmarks(text)
    if (chrome.length > 0) return chrome
    return parsePlainList(data)
  }
  const json = parseChromeBookmarks(text)
  return json.length > 0 ? json : parsePlainListSafe(text)
}

function parsePlainListSafe(text) {
  try {
    return parsePlainList(JSON.parse(text))
  } catch {
    return []
  }
}

function parsePlainList(data) {
  if (!Array.isArray(data)) {
    if (data && Array.isArray(data.links)) data = data.links
    else return []
  }
  const links = []
  const seen = new Set()
  for (const item of data) {
    if (!item || typeof item !== 'object') continue
    const url = cleanUrl(item.url ?? item.href)
    if (!url || seen.has(url)) continue
    seen.add(url)
    const addedAt = item.addedAt ?? item.added_at ?? item.dateAdded
    links.push(makeLink(url, item.title ?? item.name, item.folder ? [item.folder] : [], Number(addedAt) || null))
  }
  return links
}

function htmlUnescape(value) {
  return String(value)
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
}
