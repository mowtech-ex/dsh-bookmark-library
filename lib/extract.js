/**
 * Fetch one saved page and extract the signals the library actually uses:
 * title, description, body keywords, and the key sentences of the body.
 *
 * The point is that a bookmark title lies; the body does not. Extraction is
 * intentionally self-contained (no parser dependency): remove non-content
 * regions, collect paragraph-like blocks, rank sentences by keyword weight,
 * and keep the strongest few in reading order.
 */

import { isNoiseTerm, normalizeText, rankTerms, splitSentences, tokenSet, tokenize } from './text.js'

const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const MAX_BODY_BYTES = 1_500_000
const MAX_TEXT_CHARS = 60_000
const MAX_SENTENCES = 600

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…',
  mdash: '—', ndash: '–', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’',
  middot: '·', copy: '©', reg: '®', times: '×', laquo: '«', raquo: '»',
  zwnj: '', zwj: '',
}

/** Decode the small set of entities that appear in extracted prose. */
export function decodeEntities(value) {
  return String(value ?? '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X'
        ? Number.parseInt(body.slice(2), 16)
        : Number.parseInt(body.slice(1), 10)
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match
      try {
        return String.fromCodePoint(code)
      } catch {
        return match
      }
    }
    const known = ENTITIES[body.toLowerCase()]
    return known === undefined ? match : known
  })
}

/** Remove markup from one fragment and collapse its whitespace. */
export function htmlToText(html) {
  return decodeEntities(
    String(html ?? '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|h[1-6]|tr|blockquote|figcaption)>/gi, '\n')
      .replace(/<[^>]*>/g, ' '),
  )
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim()
}

function metaContent(html, attribute, value) {
  const pattern = new RegExp(
    `<meta[^>]+${attribute}\\s*=\\s*["']${value}["'][^>]*>`,
    'i',
  )
  const tag = pattern.exec(html)
  if (!tag) return ''
  const content = /content\s*=\s*["']([\s\S]*?)["']/i.exec(tag[0])
  return content ? decodeEntities(content[1]).replace(/\s+/g, ' ').trim() : ''
}

function pageTitle(html) {
  const og = metaContent(html, 'property', 'og:title')
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  const plain = title ? decodeEntities(title[1]).replace(/\s+/g, ' ').trim() : ''
  const chosen = og.length >= 4 ? og : plain || og
  return chosen.slice(0, 240)
}

function pageDescription(html) {
  return (metaContent(html, 'name', 'description')
    || metaContent(html, 'property', 'og:description')
    || metaContent(html, 'name', 'twitter:description')).slice(0, 500)
}

const BOILERPLATE_PREFIX = /^(sign in|sign up|log in|登录|注册|订阅|share|copy link|follow|subscribe|cookie|accept all|terms of|privacy policy|skip to content|you signed in|github sponsors|watch|star|fork|赞助|赞赏|分享|关注|上一篇|下一篇)/i
const BOILERPLATE_HINT = /(all rights reserved|版权所有|cookie policy|newsletter|订阅我们|扫码关注|京icp|沪icp|粤icp|隐私政策|服务条款|广告合作|联系我们|access to this repository has been disabled|has been disabled by github|page not found|404 not found|enable javascript|javascript is required|too many requests|rate limit|内容不存在|页面不存在|已被删除|请登录后|登录后查看)/i

function isBoilerplateSentence(sentence, uniqueTokens) {
  if (uniqueTokens < 3) return true
  if (sentence.length <= 140 && BOILERPLATE_PREFIX.test(sentence)) return true
  if (sentence.length <= 140 && BOILERPLATE_HINT.test(sentence)) return true
  return false
}

/**
 * Pick the strongest sentences of one page.
 * @returns {{ sentences: string[], excerpt: string }}
 */
function keySentences(sentences, keywords) {
  const weights = new Map()
  keywords.forEach((entry, index) => {
    weights.set(entry.term, 1 - index / (keywords.length + 2))
  })
  const scored = sentences.map((sentence, index) => {
    const terms = new Set(tokenSet(sentence))
    let score = 0
    for (const term of terms) score += weights.get(term) ?? 0
    score /= Math.sqrt(Math.max(8, sentence.length))
    if (index < Math.max(2, Math.floor(sentences.length * 0.15))) score += 0.06
    if (/\d/.test(sentence)) score += 0.02
    return { sentence, index, score, terms }
  })
  scored.sort((a, b) => b.score - a.score)
  const picked = []
  for (const candidate of scored) {
    if (candidate.score <= 0) break
    const overlap = picked.some((other) => {
      let shared = 0
      for (const term of candidate.terms) if (other.terms.has(term)) shared += 1
      return shared / Math.max(1, Math.min(candidate.terms.size, other.terms.size)) > 0.5
    })
    if (overlap) continue
    picked.push(candidate)
    if (picked.length >= 4) break
  }
  picked.sort((a, b) => a.index - b.index)
  const chosen = picked.map(item => item.sentence)
  let excerpt = chosen.join(' ')
  if (excerpt.length > 800) excerpt = `${excerpt.slice(0, 798)}…`
  return { sentences: chosen, excerpt }
}

/**
 * Extract content from one HTML document.
 * @param {string} html
 * @param {string} url
 */
export function extractFromHtml(html, url) {
  const source = String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe|canvas|select|textarea|nav|header|footer|aside|form|dialog)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
  const title = pageTitle(source)
  const description = pageDescription(source)

  const blocks = []
  const seen = new Set()
  const blockPattern = /<(p|h[1-4]|blockquote|figcaption)\b[^>]*>([\s\S]*?)<\/\1>/gi
  for (const match of source.matchAll(blockPattern)) {
    const text = htmlToText(match[2]).replace(/\s+/g, ' ').trim()
    if (text.length < 10 || text.length > 1200) continue
    const key = text.slice(0, 80).toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    blocks.push(text)
  }
  if (blocks.length < 4) {
    const region = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(source)
      ?? /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(source)
      ?? /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(source)
    const fallback = htmlToText(region ? region[1] : source)
    if (fallback.length > 60) blocks.push(fallback)
  }
  let text = blocks.join('\n').replace(/[ \t]+/g, ' ').trim()
  if (text.length > MAX_TEXT_CHARS) text = text.slice(0, MAX_TEXT_CHARS)

  const sentences = []
  const sentenceSeen = new Set()
  for (const sentence of splitSentences(text)) {
    const value = sentence.replace(/\s+/g, ' ').trim()
    if (value.length < 15 || value.length > 400) continue
    const key = value.slice(0, 60).toLowerCase()
    if (sentenceSeen.has(key)) continue
    const uniqueTokens = new Set(tokenize(value)).size
    if (isBoilerplateSentence(value, uniqueTokens)) continue
    sentenceSeen.add(key)
    sentences.push(value)
    if (sentences.length >= MAX_SENTENCES) break
  }

  const ranked = rankTerms([
    { text: title, weight: 3 },
    { text: description, weight: 1.4 },
    { text: sentences.slice(0, 160).join(' '), weight: 1 },
  ])
    .filter(entry => !isNoiseTerm(entry.term))
    .filter(entry => entry.term.length >= 2)
    .slice(0, 14)
  const keywords = ranked.map(entry => entry.term)
  const { sentences: key, excerpt } = keySentences(sentences, ranked)

  return {
    title,
    description,
    text,
    sentences: key,
    excerpt: excerpt || sentences.slice(0, 3).join(' '),
    keywords,
    textPreview: text.slice(0, 1000),
  }
}

function detectCharset(contentType, bytes) {
  const header = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType ?? '')
  if (header) return header[1].toLowerCase()
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096))
  const meta = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)
  return meta ? meta[1].toLowerCase() : 'utf-8'
}

function decodeBody(bytes, contentType) {
  const charset = detectCharset(contentType, bytes)
  for (const label of [charset, 'utf-8', 'gb18030']) {
    try {
      return new TextDecoder(label).decode(bytes)
    } catch {
      // Try the next candidate.
    }
  }
  return new TextDecoder('utf-8').decode(bytes)
}

async function readLimited(response, maxBytes) {
  if (!response.body) return new Uint8Array(await response.arrayBuffer())
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  let ended = false
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read()
      if (done) {
        ended = true
        break
      }
      if (!value) continue
      const remaining = maxBytes - total
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining))
        total = maxBytes
        break
      }
      chunks.push(value)
      total += value.byteLength
    }
  } finally {
    if (!ended) {
      try {
        await reader.cancel()
      } catch {
        // The stream may already be closed.
      }
    }
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

const RETRYABLE_NETWORK_CODES = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'EAI_AGAIN', 'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_SOCKET', 'UND_ERR_CLOSED',
])

function networkFailure(error, outerSignal) {
  const name = error && typeof error === 'object' ? error.name : ''
  const message = error instanceof Error ? error.message : String(error)
  const cause = error && typeof error === 'object' ? error.cause : undefined
  const code = cause && typeof cause === 'object'
    ? String(cause.code ?? cause.errno ?? '')
    : ''
  if (outerSignal && outerSignal.aborted) {
    return { retryable: false, value: { ok: false, error: '已取消', code: 'CANCELLED' } }
  }
  if (name === 'AbortError' || /aborted|timeout/i.test(message)) {
    return { retryable: false, value: { ok: false, error: '抓取超时', code: 'TIMEOUT' } }
  }
  return {
    retryable: RETRYABLE_NETWORK_CODES.has(code),
    value: {
      ok: false,
      error: `抓取失败${code ? `（${code}）` : ''}：${message.slice(0, 140)}`,
      code,
    },
  }
}

async function fetchOnce(url, timeoutMs, outerSignal) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs)
  const forwardAbort = () => controller.abort(new Error('cancelled'))
  if (outerSignal) {
    if (outerSignal.aborted) controller.abort(new Error('cancelled'))
    else outerSignal.addEventListener('abort', forwardAbort, { once: true })
  }
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
    })
    const finalUrl = response.url || url
    if (!response.ok) {
      return { ok: false, httpStatus: response.status, error: `HTTP ${response.status}`, finalUrl }
    }
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
    if (contentType && !/text\/html|application\/xhtml\+xml|text\/plain/.test(contentType)) {
      return { ok: false, httpStatus: response.status, error: `不支持的内容类型：${contentType.split(';')[0]}`, finalUrl }
    }
    const bytes = await readLimited(response, MAX_BODY_BYTES)
    const body = decodeBody(bytes, contentType)
    if (/text\/plain/.test(contentType)) {
      const preview = normalizeText(body).slice(0, MAX_TEXT_CHARS)
      const sentences = splitSentences(preview).filter(item => item.length >= 15).slice(0, 20)
      const ranked = rankTerms([{ text: preview.slice(0, 20_000), weight: 1 }])
        .filter(entry => !isNoiseTerm(entry.term))
        .slice(0, 12)
      return {
        ok: true,
        httpStatus: response.status,
        finalUrl,
        title: '',
        description: '',
        keywords: ranked.map(entry => entry.term),
        sentences: sentences.slice(0, 4),
        excerpt: sentences.slice(0, 4).join(' ').slice(0, 800),
        textPreview: preview.slice(0, 1000),
        textLength: preview.length,
      }
    }
    const extracted = extractFromHtml(body, finalUrl)
    if (extracted.text.length < 120) {
      return {
        ok: false,
        httpStatus: response.status,
        finalUrl,
        title: extracted.title,
        error: '正文过短（可能需要登录或由脚本渲染）',
      }
    }
    if (extracted.sentences.length === 0) {
      return {
        ok: false,
        httpStatus: response.status,
        finalUrl,
        title: extracted.title,
        error: '正文没有可读段落（可能需要登录或被站点限制）',
      }
    }
    return {
      ok: true,
      httpStatus: response.status,
      finalUrl,
      title: extracted.title,
      description: extracted.description,
      keywords: extracted.keywords,
      sentences: extracted.sentences,
      excerpt: extracted.excerpt,
      textPreview: extracted.textPreview,
      textLength: extracted.text.length,
    }
  } finally {
    clearTimeout(timer)
    if (outerSignal) outerSignal.removeEventListener('abort', forwardAbort)
  }
}

/**
 * Fetch and extract one page, retrying once on a transient connection reset.
 * @param {string} url
 * @param {{ timeoutMs?: number, signal?: AbortSignal }} [options]
 * @returns {Promise<object>} `{ ok: true, ... }` or `{ ok: false, error }`
 */
export async function fetchPage(url, options = {}) {
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 12000
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await fetchOnce(url, timeoutMs, options.signal)
    } catch (error) {
      const failure = networkFailure(error, options.signal)
      if (attempt === 0 && failure.retryable) {
        await new Promise(resolve => setTimeout(resolve, 400))
        continue
      }
      return failure.value
    }
  }
  return { ok: false, error: '抓取失败' }
}

/** Fallback display title from a URL when the page itself has none. */
export function titleFromUrl(url) {
  try {
    const parsed = new URL(url)
    const segment = decodeURIComponent(parsed.pathname.split('/').filter(Boolean).pop() ?? '')
      .replace(/[-_]+/g, ' ')
      .replace(/\.(html?|php|aspx?)$/i, '')
      .trim()
    return segment.length >= 2 ? segment.slice(0, 120) : parsed.hostname
  } catch {
    return url
  }
}

export { tokenize }
