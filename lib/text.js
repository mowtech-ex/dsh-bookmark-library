/**
 * Tokenization, sentence splitting, and keyword counting for mixed Chinese /
 * English web pages. Deliberately dependency-free: the Host half of this
 * bundle must run without importing any Harness package.
 */

const CJK_RUN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g
const LATIN_WORD = /[a-z0-9][a-z0-9+#_.'-]*/g

/** Characters that almost never carry topic meaning on their own. */
const LEADING_STOP = new Set(
  '的了和是在就把被从对为与及而且等这那我你他她它其之以于着过又很更最不没'.split(''),
)

/** Bigrams made only of function words, plus a few very common discourse pairs. */
const BIGRAM_STOP = new Set([
  '一个', '一些', '这个', '那个', '我们', '你们', '他们', '以及', '可以', '没有',
  '就是', '还是', '因为', '所以', '但是', '如果', '然后', '已经', '正在', '通过',
  '对于', '关于', '这样', '那样', '什么', '怎么', '时候', '现在', '今天', '今年',
  '其中', '不是', '不能', '不会', '需要', '可能', '应该', '一定', '自己', '大家',
  '这种', '那种', '这么', '那么', '不过', '而且', '或者', '虽然', '然而', '因此',
])

const EN_STOP = new Set((
  'a an the and or but if then else of to in on at by for from with without into over under '
  + 'about after before between during as is are was were be been being it its this that these those '
  + 'there their they them he she his her you your we our us i me my not no yes do does did done have '
  + 'has had can could should would will may might must shall also very just only more most some any '
  + 'such than too so up out off again once here when where why how what which who whom while all both '
  + 'each few other own same s t don now use using used make made get got'
).split(' '))

const LATIN_STOP_PREFIX = new Set(['www', 'http', 'https', 'com', 'org', 'net', 'html', 'htm'])

/** Collapse whitespace and remove invisible characters. */
export function normalizeText(input) {
  return String(input ?? '')
    .replace(/[\u200b-\u200f\ufeff\u2060]/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t\f\v]+/g, ' ')
}

/** Lower-cased latin words plus CJK bigrams, in reading order, duplicates kept. */
export function tokenize(text) {
  const out = []
  if (!text) return out
  const s = normalizeText(text).toLowerCase()
  for (const match of s.matchAll(LATIN_WORD)) {
    const word = match[0].replace(/^[.'_-]+|[.'_-]+$/g, '')
    if (word.length < 2) continue
    if (/^\d+$/.test(word)) continue
    if (EN_STOP.has(word)) continue
    if (LATIN_STOP_PREFIX.has(word)) continue
    out.push(word)
  }
  for (const match of s.matchAll(CJK_RUN)) {
    const run = match[0]
    for (let i = 0; i < run.length - 1; i += 1) {
      const a = run[i]
      const b = run[i + 1]
      if (LEADING_STOP.has(a)) continue
      if (LEADING_STOP.has(b) && LEADING_STOP.has(a)) continue
      const bigram = a + b
      if (BIGRAM_STOP.has(bigram)) continue
      out.push(bigram)
    }
  }
  return out
}

/** Distinct tokens of a text, preserving first-occurrence order. */
export function tokenSet(text) {
  return [...new Set(tokenize(text))]
}

/**
 * Count weighted term occurrences.
 * @param {Array<{ text?: string, weight?: number }>} sources
 * @returns {Array<{ term: string, count: number }>}
 */
export function rankTerms(sources) {
  const counts = new Map()
  for (const source of sources) {
    if (!source || !source.text) continue
    const weight = typeof source.weight === 'number' && source.weight > 0 ? source.weight : 1
    for (const term of tokenize(source.text)) {
      counts.set(term, (counts.get(term) ?? 0) + weight)
    }
  }
  return [...counts.entries()]
    .map(([term, count]) => ({ term, count }))
    .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term))
}

/** Split prose into sentence-sized pieces without breaking decimals or URLs too eagerly. */
export function splitSentences(text) {
  const out = []
  const lines = normalizeText(text).replace(/\r/g, '').split(/\n+/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) continue
    for (const piece of trimmed.split(/(?<=[。！？!?；;])\s*/)) {
      const sentence = piece.replace(/\s+/g, ' ').trim()
      if (!sentence) continue
      if (sentence.length > 260 && /[.!?]\s/.test(sentence)) {
        for (const latin of sentence.split(/(?<=[.!?])\s+(?=["'“‘A-Z0-9])/)) {
          const part = latin.trim()
          if (part) out.push(part)
        }
      } else {
        out.push(sentence)
      }
    }
  }
  return out
}

/** True when a token looks like a URL / file / template artifact rather than a topic. */
export function isNoiseTerm(term) {
  if (!term) return true
  if (/^\d+$/.test(term)) return true
  if (/\.(com|cn|net|org|io|html?|php|js|css)$/.test(term)) return true
  return false
}
