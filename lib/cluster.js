/**
 * Topic clustering, cluster summaries, and lexical search over extracted
 * bookmarks. Deterministic and dependency-free so the same saved library
 * produces the same piles across restarts.
 */

import { isNoiseTerm, tokenize } from './text.js'

const MAX_CLUSTERS = 10
const KMEANS_ITERATIONS = 24

function mulberry32(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

/** Per-document raw term weights: title and keywords dominate, prose refines. */
function documentWeights(doc) {
  const weights = new Map()
  const add = (text, weight) => {
    if (!text) return
    for (const term of tokenize(text)) {
      const previous = weights.get(term) ?? 0
      if (weight > previous) weights.set(term, weight)
    }
  }
  add(doc.title, 3)
  add((doc.keywords ?? []).join(' '), 2.5)
  add(doc.description, 1.6)
  add((doc.sentences ?? []).join(' '), 1.2)
  if (weights.size === 0 && doc.host) add(doc.host.replace(/\./g, ' '), 1)
  return weights
}

function normalizeVector(vector) {
  let norm = 0
  for (const value of vector.values()) norm += value * value
  if (norm === 0) return vector
  norm = Math.sqrt(norm)
  for (const [term, value] of vector) vector.set(term, value / norm)
  return vector
}

function cosine(a, b) {
  if (a.size > b.size) return cosine(b, a)
  let sum = 0
  for (const [term, value] of a) {
    const other = b.get(term)
    if (other !== undefined) sum += value * other
  }
  return sum
}

function buildVectors(items) {
  const weights = items.map(documentWeights)
  const documentFrequency = new Map()
  for (const map of weights) {
    for (const term of map.keys()) documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1)
  }
  const total = items.length
  const idf = (term) => Math.log((total + 1) / ((documentFrequency.get(term) ?? 0) + 1)) + 1
  const vectors = weights.map((map) => {
    const vector = new Map()
    for (const [term, weight] of map) {
      const frequency = documentFrequency.get(term) ?? 0
      if (frequency < 2 && map.size > 12) continue
      vector.set(term, weight * idf(term))
    }
    if (vector.size === 0) for (const [term, weight] of map) vector.set(term, weight * idf(term))
    return normalizeVector(vector)
  })
  return { weights, vectors, documentFrequency, total }
}

function chooseClusterCount(size) {
  if (size <= 3) return 1
  const estimate = Math.round(Math.sqrt(size / 2.5))
  const cap = size < 8 ? 2 : size < 16 ? 3 : MAX_CLUSTERS
  return Math.max(2, Math.min(cap, estimate))
}

function nearest(vector, centers) {
  let best = 0
  let bestScore = -Infinity
  for (let index = 0; index < centers.length; index += 1) {
    const score = cosine(vector, centers[index])
    if (score > bestScore) {
      bestScore = score
      best = index
    }
  }
  return { index: best, score: bestScore }
}

function kmeans(vectors, k) {
  const random = mulberry32(0x9e3779b9 ^ vectors.length)
  const centers = []
  if (vectors.length === 0) return { assignments: [], centers }
  centers.push(new Map(vectors[Math.floor(random() * vectors.length)]))
  while (centers.length < k) {
    const distances = vectors.map((vector) => {
      let closest = 0
      for (const center of centers) closest = Math.max(closest, cosine(vector, center))
      return Math.max(0, 1 - closest)
    })
    const total = distances.reduce((sum, value) => sum + value * value, 0)
    if (total <= 0) break
    let target = random() * total
    let chosen = 0
    for (let index = 0; index < distances.length; index += 1) {
      target -= distances[index] * distances[index]
      if (target <= 0) {
        chosen = index
        break
      }
    }
    centers.push(new Map(vectors[chosen]))
  }
  const assignments = new Array(vectors.length).fill(0)
  for (let iteration = 0; iteration < KMEANS_ITERATIONS; iteration += 1) {
    let changed = false
    const sums = centers.map(() => new Map())
    const counts = new Array(centers.length).fill(0)
    for (let index = 0; index < vectors.length; index += 1) {
      const { index: centerIndex } = nearest(vectors[index], centers)
      if (assignments[index] !== centerIndex) {
        assignments[index] = centerIndex
        changed = true
      }
      counts[centerIndex] += 1
      const bucket = sums[centerIndex]
      for (const [term, value] of vectors[index]) bucket.set(term, (bucket.get(term) ?? 0) + value)
    }
    for (let centerIndex = 0; centerIndex < centers.length; centerIndex += 1) {
      if (counts[centerIndex] === 0) {
        // Reseed an empty center with the point farthest from its own center.
        let worst = 0
        let worstScore = Infinity
        for (let index = 0; index < vectors.length; index += 1) {
          const score = cosine(vectors[index], centers[assignments[index]] ?? new Map())
          if (score < worstScore) {
            worstScore = score
            worst = index
          }
        }
        centers[centerIndex] = new Map(vectors[worst])
        continue
      }
      const sum = sums[centerIndex]
      if (sum.size > 0) centers[centerIndex] = normalizeVector(sum)
    }
    if (!changed && iteration > 0) break
  }
  return { assignments, centers }
}

const GENERIC_TERMS = new Set([
  'http', 'https', 'www', 'html', 'com', 'cn', 'org', 'net', 'blog', 'post',
  '文章', '分享', '推荐', '收藏', '链接', '内容', '问题', '方法', '东西', '事情',
  'github', 'gitlab', 'google', 'youtube', 'zhihu', 'csdn', 'medium', 'twitter',
  'bilibili', 'stackoverflow', 'huggingface', 'openai', 'notion', 'figma', 'reddit',
  'login', 'home', 'page', 'site', 'official', 'docs', 'documentation',
  'sponsors', 'sponsor', 'platform', 'code', 'build', 'run', 'com',
  'ai', '面型', '博客', '平台', '智能', 'development', 'account', 'face', 'hugging',
  'models', 'model', 'engine', 'nodes', '使用', '进行', '我们', '可以',
  'workflows', 'web', 'releases', 'works', 'api', 'creating', 'contribute',
  'evaluate', 'org', 'comfy-org', 'ltx', 'models', 'repository', 'repositories',
])

const SUMMARY_JUNK = /(access to this repository has been disabled|has been disabled by github|page not found|404 not found|enable javascript|javascript is required|too many requests|rate limit|内容不存在|页面不存在|已被删除|请登录后|登录后查看|github sponsors|evaluate github|why github|sign in|sign up|cookie policy|all rights reserved)/i

function usableSummarySentence(sentence) {
  if (typeof sentence !== 'string') return false
  const value = sentence.trim()
  if (value.length < 20 || value.length > 360) return false
  if (SUMMARY_JUNK.test(value)) return false
  if ((value.match(/https?:\/\//g) ?? []).length >= 2) return false
  return true
}

function labelTerms(members, weights, documentFrequency, total) {
  const totals = new Map()
  for (const index of members) {
    const map = weights[index]
    if (!map) continue
    for (const [term, weight] of map) {
      if (term.length < 2 || isNoiseTerm(term) || GENERIC_TERMS.has(term)) continue
      const frequency = documentFrequency.get(term) ?? 1
      if (frequency > total * 0.35) continue
      const value = weight * (Math.log((total + 1) / (frequency + 1)) + 1)
      totals.set(term, (totals.get(term) ?? 0) + value)
    }
  }
  return [...totals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 4)
    .map(([term]) => term)
}

function sentenceScore(sentence, terms) {
  const tokens = new Set(tokenize(sentence))
  let score = 0
  for (const term of terms) if (tokens.has(term)) score += 1
  return score
}

/** Compose a short extractive summary for one cluster. */
function clusterSummary(members, items, terms) {
  const candidates = []
  const minimumOverlap = Math.min(2, terms.length)
  for (const index of members) {
    const item = items[index]
    if (!item || !Array.isArray(item.sentences)) continue
    item.sentences.forEach((sentence, position) => {
      const score = sentenceScore(sentence, terms) - position * 0.03
      if (score >= minimumOverlap && usableSummarySentence(sentence)) {
        candidates.push({ sentence, docId: item.id, score, position })
      }
    })
  }
  candidates.sort((a, b) => b.score - a.score || a.position - b.position)
  const picked = []
  const usedDocs = new Set()
  const usedSentences = new Set()
  for (const candidate of candidates) {
    if (usedDocs.has(candidate.docId)) continue
    const key = candidate.sentence.replace(/\s+/g, ' ').trim().slice(0, 70).toLowerCase()
    if (usedSentences.has(key)) continue
    usedDocs.add(candidate.docId)
    usedSentences.add(key)
    picked.push(candidate.sentence)
    if (picked.length >= 4) break
  }
  let summary = picked.join(' ')
  if (!summary) {
    for (const index of members) {
      const item = items[index]
      if (item && item.excerpt && usableSummarySentence(item.excerpt)) {
        summary = item.excerpt
        break
      }
    }
  }
  if (summary.length > 420) {
    const cut = summary.slice(0, 418)
    summary = `${cut.slice(0, Math.max(40, cut.lastIndexOf('。') + 1 || cut.length))}…`
  }
  return summary
}

/**
 * Cluster extracted documents into topic piles with summaries.
 * @param {Array<object>} items documents with id/title/keywords/sentences
 * @returns {{ clusters: Array<object> }}
 */
export function clusterDocuments(items) {
  if (!Array.isArray(items) || items.length === 0) return { clusters: [] }
  const { weights, vectors, documentFrequency, total } = buildVectors(items)
  const k = chooseClusterCount(items.length)
  const { assignments, centers } = kmeans(vectors, k)
  const groups = new Map()
  for (let index = 0; index < assignments.length; index += 1) {
    const key = assignments[index]
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(index)
  }
  const clusters = []
  const usedLabels = new Set()
  for (const [centerIndex, members] of groups) {
    if (members.length === 0) continue
    const terms = labelTerms(members, weights, documentFrequency, total)
    let label = terms.slice(0, 3).join(' · ') || '综合收藏'
    if (usedLabels.has(label)) {
      let suffix = 2
      while (usedLabels.has(`${label} ${suffix}`)) suffix += 1
      label = `${label} ${suffix}`
    }
    usedLabels.add(label)
    const scored = members.map((index) => ({
      index,
      id: items[index].id,
      score: cosine(vectors[index], centers[centerIndex] ?? new Map()),
    }))
    scored.sort((a, b) => b.score - a.score)
    clusters.push({
      id: `cluster-${centerIndex + 1}`,
      label,
      keywords: terms,
      summary: clusterSummary(members, items, terms),
      links: scored.map(entry => ({ id: entry.id, score: Number(entry.score.toFixed(4)) })),
      size: members.length,
      hosts: [...new Set(members.map(index => items[index].host).filter(Boolean))].slice(0, 4),
    })
  }
  clusters.sort((a, b) => b.size - a.size)
  return { clusters }
}

/** Flat search index over the same extracted documents. */
export function buildSearchIndex(items) {
  const termFrequencies = []
  const lengths = []
  const postings = new Map()
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]
    const frequencies = new Map()
    const add = (text, weight) => {
      if (!text) return
      for (const term of tokenize(text)) frequencies.set(term, (frequencies.get(term) ?? 0) + weight)
    }
    add(item.title, 3)
    add((item.keywords ?? []).join(' '), 2)
    add(item.description, 1)
    add((item.sentences ?? []).join(' '), 1)
    let length = 0
    for (const [term, frequency] of frequencies) {
      length += frequency
      let list = postings.get(term)
      if (!list) {
        list = []
        postings.set(term, list)
      }
      list.push(index)
    }
    termFrequencies.push(frequencies)
    lengths.push(length || 1)
  }
  const averageLength = lengths.reduce((sum, value) => sum + value, 0) / Math.max(1, lengths.length)
  return { items, termFrequencies, lengths, averageLength, postings }
}

function matchSnippet(item, queryTokens, rawQuery) {
  const lowerQuery = rawQuery.toLowerCase()
  const candidates = [
    ...(item.sentences ?? []),
    item.description ?? '',
    item.excerpt ?? '',
    item.textPreview ?? '',
  ].filter(value => typeof value === 'string' && value.length > 0)
  let best = candidates.find(value => value.toLowerCase().includes(lowerQuery))
  if (!best) {
    best = candidates.find((value) => {
      const tokens = new Set(tokenize(value))
      return queryTokens.some(term => tokens.has(term))
    })
  }
  if (!best) best = item.excerpt || item.description || item.title || ''
  const cleaned = best.replace(/\s+/g, ' ').trim()
  // A pending or failed body has no readable excerpt; do not echo the title
  // back as if it were one.
  if (item.status !== 'ok' && cleaned === (item.title || '')) return ''
  return cleaned.length > 200 ? `${cleaned.slice(0, 198)}…` : cleaned
}

/**
 * Rank documents for a natural-language query.
 * @param {object} index result of buildSearchIndex
 * @param {string} query
 * @param {{ limit?: number }} [options]
 */
export function searchIndex(index, query, options = {}) {
  const limit = Math.max(1, Math.min(20, Number(options.limit) || 5))
  const minScore = Number(options.minScore) || 0
  const minScoreRatio = Number(options.minScoreRatio) || 0
  const minTerms = Number(options.minTerms) || 0
  const raw = String(query ?? '').trim()
  if (!raw) return []
  const queryTokens = [...new Set(tokenize(raw))]
  if (minTerms > 0 && queryTokens.length < minTerms) return []
  const scores = new Float64Array(index.items.length)
  const total = index.items.length
  if (queryTokens.length > 0) {
    const k1 = 1.4
    const b = 0.75
    for (const term of queryTokens) {
      const list = index.postings.get(term)
      if (!list || list.length === 0) continue
      const documentFrequency = list.length
      const idf = Math.log(1 + (total - documentFrequency + 0.5) / (documentFrequency + 0.5))
      for (const indexPosition of list) {
        const frequency = index.termFrequencies[indexPosition].get(term) ?? 0
        const denominator = frequency + k1 * (1 - b + b * (index.lengths[indexPosition] / index.averageLength))
        scores[indexPosition] += idf * (frequency * (k1 + 1)) / denominator
      }
    }
  }
  const lower = raw.toLowerCase()
  for (let position = 0; position < total; position += 1) {
    if (scores[position] <= 0) continue
    const item = index.items[position]
    if (typeof item.title === 'string' && item.title.toLowerCase().includes(lower)) scores[position] += 5
  }
  let ranked = []
  for (let position = 0; position < total; position += 1) {
    if (scores[position] <= 0) continue
    let matched = 0
    for (const term of queryTokens) {
      if ((index.termFrequencies[position].get(term) ?? 0) > 0) matched += 1
    }
    ranked.push({ position, score: scores[position], matched })
  }
  if (ranked.length === 0 && raw.length >= 2) {
    // Fallback for single-character Chinese queries and unusual tokenization.
    const needle = lower
    for (let position = 0; position < total; position += 1) {
      const item = index.items[position]
      const haystack = `${item.title ?? ''} ${item.excerpt ?? ''} ${(item.keywords ?? []).join(' ')}`.toLowerCase()
      if (haystack.includes(needle)) ranked.push({ position, score: 0.5, matched: queryTokens.length })
    }
  }
  ranked.sort((a, b) => b.score - a.score || a.position - b.position)
  const topScore = ranked.length > 0 ? ranked[0].score : 0
  return ranked
    .filter(entry => entry.score >= minScore
      && entry.score >= topScore * minScoreRatio
      && entry.matched >= minTerms)
    .slice(0, limit)
    .map(({ position, score }) => {
      const item = index.items[position]
      return {
        item,
        score,
        snippet: matchSnippet(item, queryTokens, raw),
      }
    })
}
