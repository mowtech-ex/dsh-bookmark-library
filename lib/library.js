/**
 * The bookmark knowledge library: durable state, the import -> fetch ->
 * cluster pipeline, the compact view the browser panel reads, lexical search,
 * the local HTTP bridge, and the queue behind the agent tool.
 *
 * All state is local (`$DSH_HOME/bookmark-library/state.json`). The only
 * outbound traffic is one HTTP GET per saved page, made directly from this
 * machine to the page that was saved months ago.
 */

import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { buildSearchIndex, clusterDocuments, searchIndex } from './cluster.js'
import { fetchPage } from './extract.js'
import {
  discoverBookmarkSources,
  parseChromeBookmarks,
  parseImportedContent,
  parseNetscapeBookmarks,
} from './import-bookmarks.js'

const STATE_VERSION = 1
const CLUSTER_VERSION = 3
const SAVE_DEBOUNCE_MS = 1500
const AUTO_FIRST_DELAY_MS = 3500
const RETRY_AFTER_MS = 60 * 60 * 1000
const MAX_LINKS_PER_CLUSTER = 80

function nowIso() {
  return new Date().toISOString()
}

function clampInteger(value, fallback, min, max) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.max(min, Math.min(max, Math.round(number)))
}

function urlKey(raw) {
  try {
    const url = new URL(raw)
    url.hash = ''
    return url.toString()
  } catch {
    return String(raw)
  }
}

function linkId(raw) {
  return crypto.createHash('sha1').update(urlKey(raw)).digest('hex').slice(0, 12)
}

function hostOf(raw) {
  try {
    return new URL(raw).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function compactKeywords(keywords) {
  if (!Array.isArray(keywords)) return []
  return keywords.filter(term => typeof term === 'string' && term.length > 1).slice(0, 5)
}

function truncate(value, max) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

/** Config is optional on a local patch row; every field has a safe default. */
export function normalizeConfig(config) {
  const source = config && typeof config === 'object' ? config : {}
  return {
    dataDir: typeof source.dataDir === 'string' && source.dataDir.trim() ? path.resolve(source.dataDir.trim()) : null,
    source: typeof source.source === 'string' && source.source.trim() ? source.source.trim() : 'auto',
    bookmarksPath: typeof source.bookmarksPath === 'string' && source.bookmarksPath.trim() ? source.bookmarksPath.trim() : '',
    importOnStart: source.importOnStart !== false,
    autoSync: source.autoSync !== false,
    maxFetchesPerRun: clampInteger(source.maxFetchesPerRun, 300, 1, 5000),
    concurrency: clampInteger(source.concurrency, 5, 1, 12),
    timeoutMs: clampInteger(source.timeoutMs, 12000, 3000, 60000),
    staleDays: clampInteger(source.staleDays, 60, 1, 3650),
  }
}

function freshState() {
  return {
    version: STATE_VERSION,
    createdAt: nowIso(),
    updatedAt: nowIso(),
    lastSyncAt: null,
    rev: 1,
    source: { kind: 'none', importedAt: null, sources: [], errors: [] },
    links: [],
    docs: {},
    clusters: [],
    clustersVersion: CLUSTER_VERSION,
  }
}

function emptyRun() {
  return {
    running: false,
    phase: 'idle',
    message: '',
    startedAt: null,
    finishedAt: null,
    total: 0,
    done: 0,
    ok: 0,
    failed: 0,
    linksTotal: 0,
    current: '',
  }
}

export class BookmarkLibrary {
  constructor({ config, log } = {}) {
    this.config = normalizeConfig(config)
    this.log = typeof log === 'function' ? log : () => {}
    this.dataDir = this.config.dataDir
      ?? path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'bookmark-library')
    this.stateFile = path.join(this.dataDir, 'state.json')
    this.state = freshState()
    this.run = emptyRun()
    this.ready = false
    this.rev = 1
    this.viewCache = null
    this.indexCache = null
    this.abort = null
    this.disposed = false
    this.autoTimer = null
    this.continueAfterRun = false
    this.lastOutcome = ''
    this.saveQueue = Promise.resolve()
    this.saveTimer = null
    // Last client-generation beacon from the Web UI, if one has reported yet.
    this.client = null
  }

  /** Record a client liveness/error beacon for diagnostics. */
  recordClient(kind, detail) {
    const body = detail && typeof detail === 'object' ? detail : {}
    this.client = {
      kind,
      version: typeof body.version === 'string' ? truncate(body.version, 40) : '',
      href: typeof body.href === 'string' ? truncate(body.href, 300) : '',
      message: typeof body.message === 'string' ? truncate(body.message, 400) : '',
      stack: typeof body.stack === 'string' ? truncate(body.stack, 1600) : '',
      at: new Date().toISOString(),
    }
    this.log('info', kind === 'hello'
      ? `客户端已加载：${this.client.version}`
      : `客户端报错：${this.client.message}`)
  }

  /** Load durable state, then start the one delayed background scan. */
  async init() {
    await this.load()
    this.ready = true
    this.scheduleAutoScan(AUTO_FIRST_DELAY_MS)
  }

  scheduleAutoScan(delay) {
    if (!this.config.autoSync || this.disposed) return
    if (this.autoTimer) clearTimeout(this.autoTimer)
    this.autoTimer = setTimeout(() => {
      this.autoTimer = null
      void this.autoScan()
    }, delay)
    if (typeof this.autoTimer.unref === 'function') this.autoTimer.unref()
  }

  async autoScan() {
    if (this.disposed || this.run.running) return
    try {
      if (!this.needsWork()) return
      await this.sync({ reason: 'auto' })
    } catch (error) {
      this.log('warn', `自动扫描失败：${error instanceof Error ? error.message : String(error)}`)
    }
  }

  needsWork() {
    if (this.state.links.length === 0) return true
    if (this.state.clusters.length === 0) return true
    const now = Date.now()
    const staleMs = this.config.staleDays * 86400000
    for (const link of this.state.links) {
      const doc = this.state.docs[link.id]
      if (!doc) return true
      if (doc.status === 'failed' && (doc.tries ?? 1) < 3 && now - (doc.lastTryAt ?? 0) > RETRY_AFTER_MS) return true
      if (doc.status === 'ok' && now - (doc.fetchedAt ?? 0) > staleMs) return true
    }
    return false
  }

  async load() {
    try {
      const raw = await fs.readFile(this.stateFile, 'utf8')
      const data = JSON.parse(raw)
      if (!data || typeof data !== 'object' || !Array.isArray(data.links)) throw new Error('invalid state')
      const storedClusterVersion = Number(data.clustersVersion) || 0
      this.state = {
        ...freshState(),
        ...data,
        docs: data.docs && typeof data.docs === 'object' ? data.docs : {},
        clusters: Array.isArray(data.clusters) ? data.clusters : [],
        clustersVersion: storedClusterVersion,
      }
      this.rev = Number(data.rev) || 1
      if (storedClusterVersion !== CLUSTER_VERSION) {
        // A plugin update changed how topics and summaries are built: keep the
        // fetched bodies, drop the old piles, and rebuild from local data.
        this.state.clusters = []
        this.state.clustersVersion = CLUSTER_VERSION
      }
      this.log('info', `已载入 ${this.state.links.length} 条收藏`)
    } catch (error) {
      if (error && error.code !== 'ENOENT') {
        this.log('warn', `状态文件无法读取，重新开始：${error instanceof Error ? error.message : String(error)}`)
        try {
          await fs.rename(this.stateFile, `${this.stateFile}.bak`)
        } catch {
          // Keep going with a fresh state.
        }
      }
      this.state = freshState()
      this.rev = this.state.rev
    }
  }

  invalidate() {
    this.rev += 1
    this.state.rev = this.rev
    this.viewCache = null
    this.indexCache = null
  }

  async save() {
    this.saveQueue = this.saveQueue.then(() => this.writeState(), () => this.writeState())
    return this.saveQueue
  }

  async writeState() {
    const snapshot = JSON.stringify(this.state)
    await fs.mkdir(this.dataDir, { recursive: true })
    const temporary = `${this.stateFile}.${process.pid}.tmp`
    await fs.writeFile(temporary, snapshot, 'utf8')
    await fs.rename(temporary, this.stateFile)
  }

  scheduleSave() {
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      void this.save().catch(error => this.log('warn', `保存失败：${error instanceof Error ? error.message : String(error)}`))
    }, SAVE_DEBOUNCE_MS)
    if (typeof this.saveTimer.unref === 'function') this.saveTimer.unref()
  }

  /** Merge parsed bookmark records into the library, preserving learned content. */
  mergeLinks(records) {
    const byKey = new Map(this.state.links.map(link => [urlKey(link.url), link]))
    let added = 0
    let updated = 0
    for (const record of records) {
      const key = urlKey(record.url)
      const existing = byKey.get(key)
      if (existing) {
        let changed = false
        if (record.title && record.title !== existing.title) {
          existing.title = record.title
          changed = true
        }
        if (record.folder && record.folder !== existing.folder) {
          existing.folder = record.folder
          changed = true
        }
        if (record.addedAt && record.addedAt !== existing.addedAt) {
          existing.addedAt = record.addedAt
          changed = true
        }
        if (changed) updated += 1
        continue
      }
      const link = {
        id: linkId(record.url),
        url: record.url,
        title: record.title || record.url,
        host: hostOf(record.url),
        folder: record.folder || '',
        addedAt: record.addedAt || null,
        importedAt: Date.now(),
      }
      this.state.links.push(link)
      byKey.set(key, link)
      added += 1
    }
    if (added > 0 || updated > 0) this.invalidate()
    return { added, updated }
  }

  /**
   * Read every configured browser bookmark source and merge the URLs.
   * Failures are recorded per source instead of aborting the run.
   */
  async importSources() {
    if (!this.config.importOnStart) return { count: 0, added: 0, updated: 0, sources: [], errors: [] }
    const discovered = await discoverBookmarkSources(this.config)
    const sources = []
    const errors = []
    const records = []
    const seen = new Set()
    for (const source of discovered) {
      try {
        const text = await fs.readFile(source.file, 'utf8')
        const parsed = source.format === 'html' ? parseNetscapeBookmarks(text) : parseChromeBookmarks(text)
        if (parsed.length === 0) continue
        let count = 0
        for (const record of parsed) {
          const key = urlKey(record.url)
          if (seen.has(key)) continue
          seen.add(key)
          records.push(record)
          count += 1
        }
        sources.push({ browser: source.browser, file: path.basename(source.file), count })
      } catch (error) {
        errors.push({
          browser: source.browser,
          file: path.basename(source.file),
          error: truncate(error instanceof Error ? error.message : String(error), 160),
        })
      }
    }
    const { added, updated } = this.mergeLinks(records)
    this.state.source = {
      kind: sources.map(source => source.browser).join(', ') || 'none',
      importedAt: nowIso(),
      sources,
      errors,
    }
    if (sources.length > 0 || errors.length > 0) this.scheduleSave()
    return { count: records.length, added, updated, sources, errors }
  }

  /** Import content pasted or uploaded from a bookmarks export. */
  async importContent(content, format) {
    const records = parseImportedContent(content, format === 'html' ? 'html' : 'json')
    if (records.length === 0) return { added: 0, updated: 0, total: this.state.links.length, records: 0 }
    const { added, updated } = this.mergeLinks(records)
    this.state.updatedAt = nowIso()
    this.state.source = {
      ...this.state.source,
      kind: `${this.state.source.kind === 'none' ? '' : `${this.state.source.kind}, `}imported`,
      importedAt: nowIso(),
    }
    await this.save()
    return { added, updated, total: this.state.links.length, records: records.length }
  }

  /** Which links still need a network read, and in what order. */
  selectFetchPlan({ force = false, retryFailed = false } = {}) {
    const now = Date.now()
    const staleMs = this.config.staleDays * 86400000
    const plan = []
    if (retryFailed) {
      for (const link of this.state.links) {
        const doc = this.state.docs[link.id]
        if (doc && doc.status === 'failed') plan.push({ link, priority: 1 })
      }
      plan.sort((a, b) => (b.link.addedAt ?? 0) - (a.link.addedAt ?? 0))
      return plan.slice(0, this.config.maxFetchesPerRun)
    }
    for (const link of this.state.links) {
      const doc = this.state.docs[link.id]
      if (!doc) {
        plan.push({ link, priority: 0 })
      } else if (doc.status === 'failed') {
        const tries = doc.tries ?? 1
        const retryable = tries < 3 && now - (doc.lastTryAt ?? 0) > RETRY_AFTER_MS
        if (force ? tries < 4 : retryable) plan.push({ link, priority: 1 })
      } else if (doc.status === 'ok') {
        if (force || now - (doc.fetchedAt ?? 0) > staleMs) plan.push({ link, priority: force ? 3 : 2 })
      }
    }
    plan.sort((a, b) => a.priority - b.priority || (b.link.addedAt ?? 0) - (a.link.addedAt ?? 0))
    return plan.slice(0, this.config.maxFetchesPerRun)
  }

  recordDoc(link, result) {
    const previous = this.state.docs[link.id]
    if (result.ok) {
      this.state.docs[link.id] = {
        status: 'ok',
        fetchedAt: Date.now(),
        lastTryAt: Date.now(),
        httpStatus: result.httpStatus ?? null,
        finalUrl: result.finalUrl ?? link.url,
        pageTitle: result.title || previous?.pageTitle || '',
        description: result.description || '',
        keywords: compactKeywords(result.keywords),
        sentences: Array.isArray(result.sentences) ? result.sentences.slice(0, 5) : [],
        excerpt: truncate(result.excerpt || '', 900),
        textLength: result.textLength ?? 0,
        tries: (previous?.tries ?? 0) + 1,
      }
    } else if (previous?.status === 'ok') {
      this.state.docs[link.id] = {
        ...previous,
        lastTryAt: Date.now(),
        lastError: truncate(result.error || '抓取失败', 200),
        tries: (previous.tries ?? 1) + 1,
      }
    } else {
      this.state.docs[link.id] = {
        status: 'failed',
        httpStatus: result.httpStatus ?? null,
        pageTitle: result.title || '',
        error: truncate(result.error || '抓取失败', 200),
        lastTryAt: Date.now(),
        tries: (previous?.tries ?? 0) + 1,
      }
    }
    this.invalidate()
  }

  async fetchPlan(plan, signal) {
    this.run.total = plan.length
    this.run.done = 0
    this.run.ok = 0
    this.run.failed = 0
    let cursor = 0
    const worker = async () => {
      while (!signal.aborted) {
        const index = cursor
        cursor += 1
        if (index >= plan.length) return
        const { link } = plan[index]
        this.run.current = link.title || link.host
        let result
        try {
          result = await fetchPage(link.url, { timeoutMs: this.config.timeoutMs, signal })
        } catch (error) {
          result = { ok: false, error: error instanceof Error ? error.message : String(error) }
        }
        if (signal.aborted) return
        this.recordDoc(link, result)
        this.run.done += 1
        if (result.ok) this.run.ok += 1
        else this.run.failed += 1
        this.run.current = ''
        if (this.run.done % 10 === 0) await this.save()
      }
    }
    const workers = Array.from(
      { length: Math.max(1, Math.min(this.config.concurrency, plan.length)) },
      () => worker(),
    )
    await Promise.all(workers)
  }

  buildItems() {
    const items = []
    for (const link of this.state.links) {
      const doc = this.state.docs[link.id]
      const ok = doc?.status === 'ok'
      items.push({
        id: link.id,
        url: link.url,
        title: (ok && doc.pageTitle) || link.title,
        bookmarkTitle: link.title,
        pageTitle: doc?.pageTitle || '',
        host: link.host,
        folder: link.folder,
        addedAt: link.addedAt,
        status: doc?.status ?? 'pending',
        keywords: ok ? doc.keywords : [],
        description: ok ? doc.description : '',
        sentences: ok && Array.isArray(doc.sentences) ? doc.sentences : [],
        excerpt: ok ? doc.excerpt : '',
        error: doc?.status === 'failed' ? doc.error : '',
      })
    }
    return items
  }

  rebuildClusters() {
    const items = this.buildItems()
    const { clusters } = clusterDocuments(items)
    this.state.clusters = clusters
    this.state.clustersVersion = CLUSTER_VERSION
    this.indexCache = null
    this.viewCache = null
    this.invalidate()
    return clusters
  }

  ensureClusters() {
    if (this.state.clusters.length === 0 && this.state.links.length > 0) this.rebuildClusters()
    return this.state.clusters
  }

  ensureIndex() {
    if (!this.indexCache) this.indexCache = buildSearchIndex(this.buildItems())
    return this.indexCache
  }

  stats() {
    let fetched = 0
    let failed = 0
    for (const link of this.state.links) {
      const doc = this.state.docs[link.id]
      if (doc?.status === 'ok') fetched += 1
      else if (doc?.status === 'failed') failed += 1
    }
    return {
      links: this.state.links.length,
      fetched,
      failed,
      pending: Math.max(0, this.state.links.length - fetched - failed),
      clusters: this.state.clusters.length,
    }
  }

  getStatus() {
    return {
      ready: this.ready,
      running: this.run.running,
      phase: this.run.phase,
      message: this.run.message,
      total: this.run.total,
      done: this.run.done,
      ok: this.run.ok,
      failed: this.run.failed,
      linksTotal: this.run.linksTotal,
      current: this.run.current,
      startedAt: this.run.startedAt,
      finishedAt: this.run.finishedAt,
      outcome: this.lastOutcome,
      rev: this.rev,
      stats: this.stats(),
      source: this.state.source,
      lastSyncAt: this.state.lastSyncAt,
      dataDirectory: this.dataDir,
      client: this.client,
    }
  }

  getLibrary() {
    if (this.viewCache && this.viewCache.rev === this.rev) return this.viewCache.value
    const clusters = this.ensureClusters()
    const docs = this.state.docs
    const byId = new Map(this.state.links.map(link => [link.id, link]))
    const view = clusters.map((cluster) => {
      const links = cluster.links
        .map(entry => byId.get(entry.id))
        .filter(Boolean)
        .slice(0, MAX_LINKS_PER_CLUSTER)
        .map((link) => {
          const doc = docs[link.id]
          const ok = doc?.status === 'ok'
          return {
            id: link.id,
            url: link.url,
            title: (ok && doc.pageTitle) || link.title,
            bookmarkTitle: link.title,
            host: link.host,
            folder: link.folder,
            status: doc?.status ?? 'pending',
            error: doc?.status === 'failed' ? truncate(doc.error || '', 160) : '',
            updatedAt: doc?.status === 'ok' ? doc.fetchedAt ?? null : null,
            keywords: ok ? compactKeywords(doc.keywords) : [],
            excerpt: ok ? truncate(doc.excerpt || '', 320) : '',
            addedAt: link.addedAt,
          }
        })
      return {
        id: cluster.id,
        label: cluster.label,
        summary: cluster.summary,
        keywords: cluster.keywords,
        size: cluster.links.length,
        hosts: cluster.hosts,
        links,
      }
    })
    const value = {
      rev: this.rev,
      updatedAt: this.state.updatedAt,
      lastSyncAt: this.state.lastSyncAt,
      source: this.state.source,
      stats: this.stats(),
      clusters: view,
    }
    this.viewCache = { rev: this.rev, value }
    return value
  }

  search(query, limit, options = {}) {
    const index = this.ensureIndex()
    const hits = searchIndex(index, query, { limit, ...options })
    const clusters = this.ensureClusters()
    const clusterOf = new Map()
    for (const cluster of clusters) {
      for (const entry of cluster.links) clusterOf.set(entry.id, cluster)
    }
    const docs = this.state.docs
    return hits.map(({ item, score, snippet }) => {
      const cluster = clusterOf.get(item.id)
      const doc = docs[item.id]
      return {
        id: item.id,
        url: item.url,
        title: item.title,
        bookmarkTitle: item.bookmarkTitle,
        host: item.host,
        folder: item.folder,
        status: item.status,
        error: item.status === 'failed' ? truncate(doc?.error || '', 160) : '',
        keywords: compactKeywords(item.keywords),
        snippet: snippet || (item.status === 'ok' ? truncate(doc?.excerpt || '', 200) : ''),
        score: Number(score.toFixed(3)),
        clusterLabel: cluster?.label ?? '',
        excerpt: doc?.status === 'ok' ? truncate(doc.excerpt || '', 700) : '',
      }
    })
  }

  getLink(id) {
    const link = this.state.links.find(item => item.id === id)
    if (!link) return null
    const doc = this.state.docs[id]
    const clusters = this.ensureClusters()
    const cluster = clusters.find(entry => entry.links.some(item => item.id === id))
    return {
      id: link.id,
      url: link.url,
      title: (doc?.status === 'ok' && doc.pageTitle) || link.title,
      bookmarkTitle: link.title,
      host: link.host,
      folder: link.folder,
      status: doc?.status ?? 'pending',
      error: doc?.status === 'failed' ? doc.error : '',
      keywords: doc?.status === 'ok' ? compactKeywords(doc.keywords) : [],
      sentences: doc?.status === 'ok' ? doc.sentences ?? [] : [],
      excerpt: doc?.status === 'ok' ? doc.excerpt ?? '' : '',
      finalUrl: doc?.finalUrl ?? link.url,
      fetchedAt: doc?.fetchedAt ?? null,
      cluster: cluster ? { id: cluster.id, label: cluster.label } : null,
    }
  }

  /** Run one import -> fetch -> cluster pass. Returns the finished status. */
  async sync({ reason = 'manual', force = false, retryFailed = false } = {}) {
    if (this.run.running) return this.getStatus()
    if (this.state.links.length === 0 && !this.config.importOnStart && !force && !retryFailed) {
      this.run.message = '没有收藏可扫描。请导入书签 HTML 或 JSON 文件。'
      return this.getStatus()
    }
    const controller = new AbortController()
    this.abort = controller
    this.run = {
      ...emptyRun(),
      running: true,
      phase: 'import',
      message: '正在读取浏览器书签…',
      startedAt: nowIso(),
      linksTotal: this.state.links.length,
    }
    this.invalidate()
    try {
      if (this.config.importOnStart) {
        const imported = await this.importSources()
        if (imported.count > 0) {
          this.run.message = `已读取书签：新增 ${imported.added} 条`
          this.log('info', `导入 ${imported.count} 条收藏（新增 ${imported.added}）`)
        }
      }
      this.run.linksTotal = this.state.links.length
      this.run.phase = 'fetch'
      const plan = this.selectFetchPlan({ force, retryFailed })
      if (this.state.links.length === 0) {
        this.run.phase = 'idle'
        this.run.message = '没有找到浏览器书签。可以导入书签 HTML/JSON 文件，或稍后重试。'
        this.state.lastSyncAt = nowIso()
        await this.save()
        return this.getStatus()
      }
      if (plan.length === 0) {
        this.run.message = '所有收藏已有正文，正在整理主题…'
      } else {
        this.run.message = `正在抓取正文，共 ${plan.length} 条…`
        await this.fetchPlan(plan, controller.signal)
      }
      this.run.phase = 'cluster'
      this.run.message = '正在聚类并生成摘要…'
      this.rebuildClusters()
      this.state.updatedAt = nowIso()
      this.state.lastSyncAt = this.state.updatedAt
      await this.save()
      this.run.phase = 'idle'
      if (controller.signal.aborted) {
        this.run.message = `已停止。本次抓到 ${this.run.ok} 条正文。`
      } else {
        const finalStats = this.stats()
        const failedNote = finalStats.failed > 0 ? `，${finalStats.failed} 条正文未取到（可在面板里打开原文）` : ''
        this.run.message = `扫描完成：${finalStats.links} 条收藏，读到正文 ${finalStats.fetched} 条，分入 ${finalStats.clusters} 个主题${failedNote}。`
      }
      this.log('info', this.run.message)
    } catch (error) {
      this.run.phase = 'idle'
      this.run.message = `扫描出错：${error instanceof Error ? error.message : String(error)}`
      this.log('error', this.run.message)
    } finally {
      this.run.running = false
      this.run.finishedAt = nowIso()
      this.run.current = ''
      this.abort = null
      this.lastOutcome = controller.signal.aborted
        ? 'stopped'
        : (this.run.message.startsWith('扫描出错') ? 'error' : 'done')
      this.invalidate()
      if (!controller.signal.aborted) {
        if (this.continueAfterRun) {
          this.continueAfterRun = false
          this.scheduleAutoScan(1200)
        } else if (this.config.autoSync && reason === 'auto' && this.stats().pending > 0) {
          // A first pass is capped; keep going in the background until every
          // saved link has been attempted once.
          this.scheduleAutoScan(15000)
        }
      }
      try {
        this.state.lastSyncAt = this.state.lastSyncAt ?? nowIso()
        await this.save()
      } catch {
        // A failed final save keeps the in-memory library usable.
      }
    }
    return this.getStatus()
  }

  cancel() {
    if (this.abort) this.abort.abort(new Error('cancelled'))
    this.run.message = '正在停止…'
    return this.getStatus()
  }

  async handleHttp(request) {
    const url = new URL(request.url)
    try {
      if (request.method === 'GET') {
        const operation = url.searchParams.get('op') || 'state'
        if (operation === 'status') return this.json(this.getStatus())
        if (operation === 'state') return this.json(this.getLibrary())
        if (operation === 'search') {
          const query = (url.searchParams.get('q') || '').trim()
          const limit = clampInteger(url.searchParams.get('limit'), 6, 1, 20)
          if (!query) return this.json({ query, matches: [] })
          const suggest = url.searchParams.get('suggest') === '1'
          const matches = suggest
            ? this.search(query, Math.min(limit, 5), { minTerms: 2, minScore: 1, minScoreRatio: 0.4 })
            : this.search(query, limit)
          return this.json({ query, matches })
        }
        if (operation === 'link') {
          const id = url.searchParams.get('id') || ''
          const link = this.getLink(id)
          return link ? this.json({ link }) : this.json({ error: 'not found' }, 404)
        }
        return this.json({ error: `unknown operation ${operation}` }, 404)
      }
      if (request.method !== 'POST') return this.json({ error: 'method not allowed' }, 405)
      let body = null
      try {
        body = await request.json()
      } catch {
        body = null
      }
      const operation = url.searchParams.get('op') || (body && body.op) || 'refresh'
      if (operation === 'client-hello' || operation === 'client-error') {
        this.recordClient(operation === 'client-hello' ? 'hello' : 'error', body)
        return this.json({ ok: true })
      }
      if (operation === 'refresh') {
        if (!this.run.running) {
          void this.sync({
            reason: 'manual',
            force: body?.force === true,
            retryFailed: body?.retryFailed === true,
          })
        }
        return this.json(this.getStatus(), 202)
      }
      if (operation === 'stop') {
        return this.json(this.cancel(), 202)
      }
      if (operation === 'import') {
        if (!body || typeof body.content !== 'string' || body.content.length === 0) {
          return this.json({ error: '导入内容为空' }, 400)
        }
        if (body.content.length > 30 * 1024 * 1024) return this.json({ error: '导入文件过大' }, 413)
        const result = await this.importContent(body.content, body.format === 'html' ? 'html' : 'json')
        if (this.run.running) this.continueAfterRun = true
        else if (result.total > 0) void this.sync({ reason: 'import' })
        return this.json({ ...result, status: this.getStatus() })
      }
      return this.json({ error: `unknown operation ${operation}` }, 404)
    } catch (error) {
      this.log('error', `HTTP 请求失败：${error instanceof Error ? error.message : String(error)}`)
      return this.json({ error: truncate(error instanceof Error ? error.message : String(error), 240) }, 500)
    }
  }

  json(value, status = 200) {
    return new Response(JSON.stringify(value), {
      status,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      },
    })
  }

  dispose() {
    this.disposed = true
    if (this.autoTimer) clearTimeout(this.autoTimer)
    this.autoTimer = null
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    if (this.abort) this.abort.abort(new Error('disposed'))
    this.abort = null
  }
}
