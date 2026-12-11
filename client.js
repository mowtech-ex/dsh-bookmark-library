/**
 * Browser half of the bookmark-library bundle.
 *
 * Contributes:
 *  - a right-sidebar tab type whose body is the searchable library panel,
 *  - a guide entry so the panel is reachable from the sidebar's add control,
 *  - an ambient strip above the composer that surfaces related saved links
 *    while the draft changes,
 *  - a compact bookmark button in the composer tool row.
 *
 * All data comes from the Host's `/api/bookmark-library` bridge; nothing is
 * uploaded anywhere.
 */

window.__ModuleLoader__.load({
  id: 'dsh-bookmark-library',
  factory(require) {
    const React = require('react')
    const { useCallback, useEffect, useMemo, useRef, useState } = React
    const h = React.createElement

    const NS = 'bookmarkLibrary'
    const TAB_ID = 'dsh-bookmark-library/library'
    const TAB_KIND = 'bookmark-library'
    const API_PATH = '/api/bookmark-library'
    // Bumped whenever the client contract changes; the Host records it so the
    // agent can tell whether a page is running the current UI generation.
    const CLIENT_VERSION = '1.0.8'

    const zh = {
      'tab.title': '收藏夹',
      'guide.title': '收藏夹',
      'guide.description': '浏览器收藏按主题聚类',
      'dock.open': '打开收藏夹知识库',
      'dock.related': '收藏里可能相关',
      'dock.viewAll': '查看全部',
      'dock.dismiss': '关闭建议',
      'panel.related': '当前草稿相关',
      'search.placeholder': '搜你存过的东西：定价、访谈、排版…',
      'search.clear': '清除搜索',
      'search.count': '找到 {n} 条',
      'search.empty': '没有匹配「{q}」的收藏',
      'search.locating': '在资料库中查看',
      'search.open': '打开原文',
      'stats.links': '条收藏',
      'stats.fetched': '条已读正文',
      'stats.failed': '条未取到正文',
      'stats.pending': '条待抓取',
      'stats.clusters': '个主题',
      'stats.lastSync': '上次扫描 {time}',
      'stats.never': '还没扫描完',
      'action.scan': '继续扫描',
      'action.stop': '停止',
      'action.import': '导入书签',
      'action.retry': '重试',
      'action.reload': '刷新页面',
      'action.retryFailed': '重试失败页',
      'action.rescanAll': '重新扫描全部',
      'action.export': '导出',
      'footer.recall': '写作时自动召回',
      'toast.rescan': '已开始重新扫描',
      'toast.exported': '已导出收藏库 JSON',
      'panel.crashed': '收藏夹面板加载出错',
      'panel.noTabInfo': '这个界面版本没有提供标签页上下文，请刷新页面后再试。',
      'notice.done': '扫描完成：读到正文 {read} 条，分为 {topics} 个主题。',
      'notice.doneFailed': '其中 {failed} 条未取到正文，可打开原文或重试失败页。',
      'notice.stopped': '已停止扫描，本次读到 {read} 条正文。',
      'notice.dismiss': '关闭提示',
      'progress.import': '正在读取书签…',
      'progress.fetch': '正在抓取正文…',
      'progress.cluster': '正在聚类并生成摘要…',
      'progress.ok': '成功 {n}',
      'progress.failed': '失败 {n}',
      'empty.title': '收藏夹还是空的',
      'empty.body': '没有找到浏览器书签文件。导入 Chrome / Firefox 导出的书签 HTML 或 JSON，插件会自动抓取正文、按主题聚类。',
      'empty.import': '导入书签文件',
      'empty.scan': '再找一次',
      'cluster.summaryFallback': '这一堆还没有抓到可读正文；可打开原文，或重试失败页。',
      'cluster.count': '{n} 条',
      'cluster.expand': '展开 {n} 条',
      'cluster.collapse': '收起',
      'cluster.more': '本堆共 {n} 条，这里显示前 {m} 条',
      'link.pending': '未抓取正文',
      'link.failed': '抓取失败',
      'link.read': '已读正文',
      'link.errorPrefix': '原因：{error}',
      'search.noSnippet': '未取到正文，仅标题匹配',
      'link.originalTitle': '收藏时标题：{title}',
      'link.excerpt': '正文摘录',
      'error.load': '读取失败：{message}',
      'toast.imported': '已导入 {n} 条收藏（新增 {added} 条）',
      'toast.tooLarge': '文件超过 30MB',
      'toast.importFailed': '导入失败：{message}',
      'footer.privacy': '只在本机处理；扫描时会直接访问你收藏的网址，不上传其他内容',
      'footer.data': '数据目录：{dir}',
      'source.detected': '来源：{sources}',
      'source.imported': '手动导入',
      'time.justNow': '刚刚',
      'time.minutes': '{n} 分钟前',
      'time.hours': '{n} 小时前',
      'time.days': '{n} 天前',
      'loading': '正在载入…',
    }

    const en = {
      'tab.title': 'Bookmarks',
      'guide.title': 'Bookmark library',
      'guide.description': 'Browser bookmarks clustered by topic',
      'dock.open': 'Open bookmark library',
      'dock.related': 'Related saved links',
      'dock.viewAll': 'View all',
      'dock.dismiss': 'Dismiss suggestions',
      'panel.related': 'Related to your draft',
      'search.placeholder': 'Search what you saved: pricing, interviews, typography…',
      'search.clear': 'Clear search',
      'search.count': '{n} results',
      'search.empty': 'No saved link matches “{q}”',
      'search.locating': 'Show in library',
      'search.open': 'Open page',
      'stats.links': 'saved',
      'stats.fetched': 'pages read',
      'stats.failed': 'pages failed',
      'stats.pending': 'pages pending',
      'stats.clusters': 'topics',
      'stats.lastSync': 'Last scan {time}',
      'stats.never': 'Not scanned yet',
      'action.scan': 'Scan for more',
      'action.stop': 'Stop',
      'action.import': 'Import',
      'action.retry': 'Retry',
      'action.reload': 'Reload page',
      'action.retryFailed': 'Retry failed pages',
      'action.rescanAll': 'Rescan all',
      'action.export': 'Export',
      'footer.recall': 'Recall while writing',
      'toast.rescan': 'Rescan started',
      'toast.exported': 'Bookmark library exported as JSON',
      'panel.crashed': 'The bookmark panel failed to load',
      'panel.noTabInfo': 'This shell does not expose tab context; reload the page and try again.',
      'notice.done': 'Scan finished: read {read} pages, organized into {topics} topics.',
      'notice.doneFailed': '{failed} pages had no readable body; open them or retry failed pages.',
      'notice.stopped': 'Stopped. Read {read} pages this pass.',
      'notice.dismiss': 'Dismiss notice',
      'progress.import': 'Reading bookmarks…',
      'progress.fetch': 'Reading saved pages…',
      'progress.cluster': 'Building topics…',
      'progress.ok': '{n} read',
      'progress.failed': '{n} failed',
      'empty.title': 'Your bookmark library is empty',
      'empty.body': 'No browser bookmark file was found. Import a bookmarks HTML or JSON export and the plugin will fetch pages and cluster them.',
      'empty.import': 'Import bookmarks',
      'empty.scan': 'Scan again',
      'cluster.summaryFallback': 'No readable body yet; open the original or retry failed pages.',
      'cluster.count': '{n} links',
      'cluster.expand': 'Show {n}',
      'cluster.collapse': 'Collapse',
      'cluster.more': '{n} links in this topic; showing the first {m}',
      'link.pending': 'No body yet',
      'link.failed': 'Fetch failed',
      'link.read': 'Body read',
      'link.errorPrefix': 'Reason: {error}',
      'search.noSnippet': 'Title-only match; body not fetched',
      'link.originalTitle': 'Saved as: {title}',
      'link.excerpt': 'Key paragraphs',
      'error.load': 'Could not load: {message}',
      'toast.imported': 'Imported {n} bookmarks ({added} new)',
      'toast.tooLarge': 'File is larger than 30MB',
      'toast.importFailed': 'Import failed: {message}',
      'footer.privacy': 'Processed locally; scans visit your saved URLs and upload nothing else',
      'footer.data': 'Data folder: {dir}',
      'source.detected': 'Source: {sources}',
      'source.imported': 'Manual import',
      'time.justNow': 'just now',
      'time.minutes': '{n}m ago',
      'time.hours': '{n}h ago',
      'time.days': '{n}d ago',
      'loading': 'Loading…',
    }

    function tr(t, key, fallback) {
      try {
        if (typeof t === 'function') {
          const value = t(key)
          if (typeof value === 'string' && value !== key) return value
        }
      } catch {
        // Fall through to the built-in copy.
      }
      return fallback
    }

    function fmt(text, vars) {
      return String(text).replace(/\{(\w+)\}/g, (match, name) => (
        vars && Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
      ))
    }

    function relativeTime(iso, t) {
      if (!iso) return ''
      const time = Date.parse(iso)
      if (!Number.isFinite(time)) return ''
      const delta = Date.now() - time
      if (delta < 60 * 1000) return tr(t, 'time.justNow', '刚刚')
      if (delta < 60 * 60 * 1000) return fmt(tr(t, 'time.minutes', '{n} 分钟前'), { n: Math.floor(delta / 60000) })
      if (delta < 24 * 60 * 60 * 1000) return fmt(tr(t, 'time.hours', '{n} 小时前'), { n: Math.floor(delta / 3600000) })
      return fmt(tr(t, 'time.days', '{n} 天前'), { n: Math.floor(delta / 86400000) })
    }

    const RECALL_KEY = 'bookmark-library:recall'
    const RECALL_EVENT = 'bookmark-library:recall-change'

    function recallPreferred() {
      try {
        return window.localStorage.getItem(RECALL_KEY) !== '0'
      } catch {
        return true
      }
    }

    function setRecallPreferred(value) {
      try {
        window.localStorage.setItem(RECALL_KEY, value ? '1' : '0')
      } catch {
        // A storage-denied shell still honors the switch for this mount.
      }
      try {
        window.dispatchEvent(new CustomEvent(RECALL_EVENT, { detail: Boolean(value) }))
      } catch {
        // Events are an optimization; the caller updates its own state too.
      }
    }

    function useRecallPreference() {
      const [enabled, setEnabled] = useState(recallPreferred)
      useEffect(() => {
        const sync = () => setEnabled(recallPreferred())
        if (typeof window.addEventListener !== 'function' || typeof window.removeEventListener !== 'function') return undefined
        window.addEventListener('storage', sync)
        window.addEventListener(RECALL_EVENT, sync)
        return () => {
          window.removeEventListener('storage', sync)
          window.removeEventListener(RECALL_EVENT, sync)
        }
      }, [])
      return [enabled, (value) => {
        setRecallPreferred(value)
        setEnabled(Boolean(value))
      }]
    }

    function apiUrl(params) {
      const url = new URL(API_PATH, window.location.origin)
      for (const [key, value] of Object.entries(params || {})) {
        if (value === undefined || value === null) continue
        url.searchParams.set(key, String(value))
      }
      return url
    }

    async function apiGet(params, signal) {
      const response = await fetch(apiUrl(params), {
        method: 'GET',
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
        signal,
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return response.json()
    }

    async function apiPost(body, signal) {
      const response = await fetch(apiUrl({ op: body && body.op }), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify(body || {}),
        signal,
      })
      if (!response.ok && response.status !== 202) throw new Error(`HTTP ${response.status}`)
      return response.json()
    }

    function stripDraft(text) {
      return String(text || '')
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/`[^`]*`/g, ' ')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/https?:\/\/\S+/g, ' ')
        .replace(/[#>*_~\-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    }

    function splitHighlight(text, query) {
      const value = String(text || '')
      const needle = String(query || '').trim()
      if (!needle) return [value]
      const lower = value.toLowerCase()
      const target = needle.toLowerCase()
      const pieces = []
      let cursor = 0
      while (cursor < value.length) {
        const index = lower.indexOf(target, cursor)
        if (index < 0) {
          pieces.push(value.slice(cursor))
          break
        }
        if (index > cursor) pieces.push(value.slice(cursor, index))
        pieces.push({ mark: value.slice(index, index + target.length) })
        cursor = index + target.length
      }
      return pieces
    }

    // ---------------------------------------------------------------- icons

    function BookmarkIcon({ size = 18, className }) {
      return h('svg', {
        viewBox: '0 0 36 36', width: size, height: size, className, 'aria-hidden': true,
      },
      h('path', {
        d: 'M11 6.5H25C26.3807 6.5 27.5 7.61929 27.5 9V30.2C27.5 31.0163 26.5866 31.5034 25.9 31.0592L18.6 26.3764C18.2333 26.1411 17.7667 26.1411 17.4 26.3764L10.1 31.0592C9.4134 31.5034 8.5 31.0163 8.5 30.2V9C8.5 7.61929 9.61929 6.5 11 6.5Z',
        fill: 'currentColor',
      }),
      h('path', {
        d: 'M27.8 7.4C27.8 6.51634 28.5163 5.8 29.4 5.8C28.5163 5.8 27.8 5.08366 27.8 4.2C27.8 5.08366 27.0837 5.8 26.2 5.8C27.0837 5.8 27.8 6.51634 27.8 7.4Z',
        fill: 'var(--dsw-alias-state-warn-primary)',
      }),
      )
    }

    function Icon({ name, size = 16 }) {
      const common = {
        viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': true,
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.5,
        strokeLinecap: 'round', strokeLinejoin: 'round',
      }
      if (name === 'search') return h('svg', common, h('circle', { cx: 7, cy: 7, r: 4.6 }), h('path', { d: 'M10.5 10.5 14 14' }))
      if (name === 'refresh') return h('svg', common, h('path', { d: 'M13.2 8a5.2 5.2 0 1 1-1.7-3.8' }), h('path', { d: 'M13.4 2.6v2.8h-2.8' }))
      if (name === 'stop') return h('svg', common, h('rect', { x: 4, y: 4, width: 8, height: 8, rx: 1.4, fill: 'currentColor', stroke: 'none' }))
      if (name === 'upload') return h('svg', common, h('path', { d: 'M8 10.6V2.8' }), h('path', { d: 'M4.9 5.6 8 2.5l3.1 3.1' }), h('path', { d: 'M2.8 10.8v1.5c0 .6.5 1.1 1.1 1.1h8.2c.6 0 1.1-.5 1.1-1.1v-1.5' }))
      if (name === 'close') return h('svg', common, h('path', { d: 'M4.2 4.2 11.8 11.8M11.8 4.2 4.2 11.8' }))
      if (name === 'external') return h('svg', common, h('path', { d: 'M6.2 3.2h6.6v6.6' }), h('path', { d: 'M12.8 3.2 5.6 10.4' }), h('path', { d: 'M9.2 12.8H3.2V6.8' }))
      if (name === 'chevron') return h('svg', common, h('path', { d: 'M6 4.2 10 8l-4 3.8' }))
      if (name === 'spark') return h('svg', common, h('path', { d: 'M8 1.8v3.4M8 10.8v3.4M1.8 8h3.4M10.8 8h3.4M3.6 3.6l2.2 2.2M10.2 10.2l2.2 2.2M12.4 3.6l-2.2 2.2M5.8 10.2l-2.2 2.2' }))
      return h('svg', common, h('circle', { cx: 8, cy: 8, r: 5.2 }))
    }

    function Spinner({ size = 14 }) {
      return h('span', { className: 'bmk-spinner', style: { width: size, height: size }, 'aria-hidden': true })
    }

    function Chip({ children, tone }) {
      return h('span', { className: 'bmk-chip', 'data-tone': tone || 'default' }, children)
    }

    // ---------------------------------------------------------------- styles

    const STYLES = `
      .bmk-panel { height: 100%; min-height: 0; overflow-y: auto; box-sizing: border-box;
        padding: 14px 16px 22px; display: flex; flex-direction: column; gap: 12px;
        scrollbar-gutter: stable; scrollbar-width: thin;
        scrollbar-color: var(--dsw-alias-border-l3) transparent;
        overscroll-behavior: contain;
        font-family: var(--dsw-font-family); color: var(--dsw-alias-label-primary);
        font-size: 13px; line-height: 1.55; }
      .bmk-panel::-webkit-scrollbar { width: 8px; }
      .bmk-panel::-webkit-scrollbar-track { background: transparent; }
      .bmk-panel::-webkit-scrollbar-thumb { background: var(--dsw-alias-border-l3); border-radius: 999px; }
      .bmk-panel * { box-sizing: border-box; }
      /* A flex scroll container shrinks its children before it overflows, which
         clips an expanded topic instead of scrolling. Keep every block at its
         natural height so the panel itself is the scroller. */
      .bmk-panel > * { flex: none; }
      .bmk-panel button { font-family: inherit; }
      .bmk-head { position: sticky; top: 0; z-index: 3; display: flex; align-items: center;
        justify-content: space-between; gap: 10px; padding: 2px 0 8px;
        background: var(--dsw-alias-bg-base); }
      .bmk-head-title { display: flex; align-items: center; gap: 8px; min-width: 0;
        font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); }
      .bmk-head-title svg { color: var(--dsw-alias-state-business-primary); flex: none; }
      .bmk-head-count { font-size: 11px; font-weight: 500; color: var(--dsw-alias-label-tertiary);
        background: var(--dsw-alias-markdown-tag); border-radius: 999px; padding: 1px 8px; }
      .bmk-head-actions { display: flex; align-items: center; gap: 4px; flex: none; }
      .bmk-btn { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 9px;
        border: 1px solid transparent; border-radius: var(--dsw-radius-sm); background: transparent;
        color: var(--dsw-alias-label-secondary); font-size: 12px; cursor: pointer;
        transition: background var(--ds-transition-duration-fast) var(--ds-ease-in-out); }
      .bmk-btn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
      .bmk-btn:focus-visible, .bmk-cluster-head:focus-visible, .bmk-rel-card:focus-visible,
      .bmk-open-btn:focus-visible, .bmk-link-main:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 2px; }
      .bmk-btn[disabled] { opacity: .5; cursor: default; }
      .bmk-btn-primary { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); padding: 0 12px; }
      .bmk-btn-primary:hover { background: var(--dsw-alias-button-primary-hover); color: var(--dsw-alias-label-primary-foreground); }
      .bmk-icon-btn { width: 28px; padding: 0; justify-content: center; }
      .bmk-statline { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px;
        color: var(--dsw-alias-label-tertiary); font-size: 11.5px; }
      .bmk-statline b { color: var(--dsw-alias-label-secondary); font-weight: 600; }
      .bmk-dot-sep { width: 3px; height: 3px; border-radius: 50%; background: var(--dsw-alias-label-dimmed); }
      .bmk-search { position: relative; display: flex; align-items: center; }
      .bmk-search svg { position: absolute; left: 10px; color: var(--dsw-alias-label-tertiary); pointer-events: none; }
      .bmk-search input { width: 100%; height: 34px; padding: 0 32px 0 32px; border-radius: 10px;
        border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-markdown-inline-code);
        color: var(--dsw-alias-label-primary); font-size: 12.5px; font-family: inherit; outline: none;
        transition: border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out); }
      .bmk-search input::placeholder { color: var(--dsw-alias-label-tertiary); }
      .bmk-search input:focus { border-color: var(--dsw-alias-border-selected); background: var(--dsw-alias-bg-layer-2); }
      .bmk-search-clear { position: absolute; right: 4px; width: 26px; height: 26px; border: 0; border-radius: 7px;
        background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer; display: flex; align-items: center; justify-content: center; }
      .bmk-search-clear:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
      .bmk-notice { border-radius: var(--dsw-radius-sm); padding: 8px 10px; font-size: 12px;
        background: var(--dsw-alias-state-warn-tertiary); color: var(--dsw-alias-state-warn-label); }
      .bmk-completion { display: flex; align-items: flex-start; gap: 8px; border-radius: var(--dsw-radius-sm);
        padding: 7px 30px 7px 10px; font-size: 11.5px; line-height: 1.5; color: var(--dsw-alias-label-secondary);
        background: var(--dsw-alias-state-success-tertiary); border: 1px solid var(--dsw-alias-border-l1);
        position: relative; }
      .bmk-completion span { flex: 1; min-width: 0; }
      .bmk-progress { border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-card-fill);
        border-radius: var(--dsw-radius-md); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
      .bmk-progress-head { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .bmk-progress-head .bmk-grow { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bmk-progress-count { font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-tertiary); }
      .bmk-bar { height: 4px; border-radius: 999px; background: var(--dsw-alias-markdown-tag); overflow: hidden; }
      .bmk-bar-fill { height: 100%; border-radius: 999px; background: var(--dsw-alias-state-business-primary);
        transition: width .4s var(--ds-ease-in-out); }
      .bmk-bar-fill[data-indeterminate=true] { width: 30% !important; animation: bmk-slide 1.2s ease-in-out infinite; }
      .bmk-spinner { display: inline-block; border-radius: 50%; flex: none;
        border: 2px solid var(--dsw-alias-border-l3); border-top-color: var(--dsw-alias-state-business-primary);
        animation: bmk-spin .8s linear infinite; }
      @keyframes bmk-spin { to { transform: rotate(360deg); } }
      @keyframes bmk-slide { 0% { margin-left: -30%; } 100% { margin-left: 100%; } }
      .bmk-cluster { border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-card-fill);
        border-radius: var(--dsw-radius-lg); overflow: hidden; }
      .bmk-cluster-head { display: flex; align-items: flex-start; gap: 8px; width: 100%; text-align: left;
        padding: 11px 12px 0; border: 0; background: transparent; color: inherit; cursor: pointer; }
      .bmk-cluster-name { font-size: 13px; font-weight: 600; line-height: 1.45; color: var(--dsw-alias-label-primary);
        overflow-wrap: anywhere; }
      .bmk-cluster-meta { display: flex; align-items: center; gap: 6px; margin-top: 2px;
        color: var(--dsw-alias-label-tertiary); font-size: 11px; }
      .bmk-cluster-chevron { flex: none; color: var(--dsw-alias-label-tertiary); transition: transform .18s var(--ds-ease-in-out); margin-top: 2px; }
      .bmk-cluster[data-open=true] .bmk-cluster-chevron { transform: rotate(90deg); }
      .bmk-summary { margin: 7px 12px 0; font-size: 12.5px; line-height: 1.66; color: var(--dsw-alias-label-secondary); }
      .bmk-chips { display: flex; flex-wrap: wrap; gap: 5px; padding: 9px 12px 0; }
      .bmk-chip { display: inline-flex; align-items: center; max-width: 100%; height: 20px; padding: 0 7px;
        border-radius: 6px; background: var(--dsw-alias-markdown-tag); color: var(--dsw-alias-label-tertiary);
        font-size: 10.5px; line-height: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .bmk-chip[data-tone=accent] { color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-state-business-tertiary); }
      .bmk-preview { padding: 8px 12px 12px; display: flex; flex-direction: column; gap: 5px; }
      .bmk-links { padding: 8px 6px 10px; display: flex; flex-direction: column; gap: 2px; border-top: 1px solid var(--dsw-alias-border-l1); margin-top: 9px; }
      .bmk-linkrow { border-radius: var(--dsw-radius-sm); padding: 7px 8px; display: flex; flex-direction: column; gap: 4px;
        transition: background var(--ds-transition-duration-fast) var(--ds-ease-in-out); scroll-margin: 70px; }
      .bmk-linkrow:hover { background: var(--dsw-alias-interactive-bg-hover); }
      .bmk-linkrow[data-focused=true] { background: var(--dsw-alias-state-business-tertiary); }
      .bmk-link-top { display: flex; align-items: flex-start; gap: 7px; min-width: 0; }
      .bmk-status { margin-top: 5px; width: 6px; height: 6px; border-radius: 50%; flex: none; background: var(--dsw-alias-state-idle-primary); }
      .bmk-status[data-status=ok] { background: var(--dsw-alias-state-success-primary); }
      .bmk-status[data-status=failed] { background: var(--dsw-alias-state-warn-primary); }
      .bmk-link-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; text-decoration: none; color: inherit; }
      .bmk-link-title { font-size: 12.5px; font-weight: 500; color: var(--dsw-alias-label-primary);
        display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
      .bmk-link-main:hover .bmk-link-title { color: var(--dsw-alias-link); }
      .bmk-link-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 7px;
        font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
      .bmk-link-meta .bmk-host { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 150px; }
      .bmk-link-error { font-size: 10.5px; line-height: 1.45; color: var(--dsw-alias-state-warn-label);
        overflow-wrap: anywhere; }
      .bmk-link-actions { display: flex; align-items: center; gap: 2px; flex: none; }
      .bmk-link-expand { border: 0; background: transparent; color: var(--dsw-alias-label-tertiary); cursor: pointer;
        border-radius: 6px; height: 24px; padding: 0 6px; font-size: 11px; }
      .bmk-link-expand:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
      .bmk-excerpt { margin: 5px 0 2px 13px; padding: 7px 10px; border-left: 2px solid var(--dsw-alias-state-business-primary);
        background: var(--dsw-alias-markdown-code-block); border-radius: 0 6px 6px 0;
        font-size: 12px; line-height: 1.68; color: var(--dsw-alias-label-secondary); }
      .bmk-excerpt-label { display: block; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); margin-bottom: 3px; }
      .bmk-original-title { margin: 1px 0 0 13px; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
      .bmk-cluster-foot { padding: 0 12px 11px; }
      .bmk-link-btn { border: 0; background: transparent; color: var(--dsw-alias-link); cursor: pointer;
        font-size: 11.5px; padding: 2px 0; }
      .bmk-empty { display: flex; flex-direction: column; align-items: center; text-align: center;
        gap: 10px; padding: 28px 8px 16px; }
      .bmk-empty-art { width: 58px; height: 58px; border-radius: 18px; display: flex; align-items: center; justify-content: center;
        color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-illustration-background); }
      .bmk-empty h3 { margin: 0; font-size: 14px; font-weight: 600; }
      .bmk-empty p { margin: 0; max-width: 330px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.65; }
      .bmk-empty-actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; margin-top: 2px; }
      .bmk-result-head { display: flex; align-items: center; justify-content: space-between; gap: 8px;
        color: var(--dsw-alias-label-tertiary); font-size: 11.5px; }
      .bmk-result { padding: 9px 11px; border: 1px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md);
        background: var(--dsw-alias-card-fill); display: flex; flex-direction: column; gap: 4px; }
      .bmk-result:hover { background: var(--dsw-alias-card-fill-hover); }
      .bmk-result-title { font-size: 12.5px; font-weight: 500; color: var(--dsw-alias-label-primary); text-decoration: none;
        display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
      .bmk-result-title:hover { color: var(--dsw-alias-link); }
      .bmk-result-snippet { font-size: 11.5px; color: var(--dsw-alias-label-secondary); line-height: 1.6;
        display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
      .bmk-result-snippet mark, .bmk-rel-snippet mark { background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 26%, transparent);
        color: inherit; border-radius: 3px; padding: 0 1px; }
      .bmk-result-actions { display: flex; gap: 10px; margin-top: 2px; }
      .bmk-result-actions a, .bmk-result-actions button { color: var(--dsw-alias-link); font-size: 11px;
        text-decoration: none; border: 0; background: transparent; cursor: pointer; padding: 0; }
      .bmk-result-actions a:hover, .bmk-result-actions button:hover { text-decoration: underline; }
      .bmk-draft-related { border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1);
        border-radius: var(--dsw-radius-md); padding: 8px 10px; display: flex; flex-direction: column; gap: 7px; }
      .bmk-skeleton { display: flex; flex-direction: column; gap: 10px; padding-top: 4px; }
      .bmk-skeleton div { height: 64px; border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-skeleton);
        animation: bmk-pulse 1.4s ease-in-out infinite; }
      @keyframes bmk-pulse { 0%,100% { opacity: .55; } 50% { opacity: 1; } }
      .bmk-footer { margin-top: auto; padding-top: 6px; color: var(--dsw-alias-label-tertiary);
        font-size: 10.5px; display: flex; flex-direction: column; gap: 2px; }
      .bmk-footer span { overflow-wrap: anywhere; }
      .bmk-footer-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
        padding-bottom: 4px; border-bottom: 1px solid var(--dsw-alias-border-l1); margin-bottom: 4px; }
      .bmk-footer-actions .bmk-link-btn:disabled { opacity: .5; cursor: default; }
      .bmk-toggle { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; border: 0;
        background: transparent; padding: 0; color: var(--dsw-alias-label-secondary); font: inherit;
        font-size: 10.5px; user-select: none; margin-right: auto; appearance: none; }
      .bmk-switch { width: 26px; height: 15px; border-radius: 999px; flex: none; position: relative;
        background: var(--dsw-alias-border-l2); transition: background .16s var(--ds-ease-in-out); }
      .bmk-switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 11px; height: 11px;
        border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.25);
        transition: transform .16s var(--ds-ease-in-out); }
      .bmk-switch-on { background: var(--dsw-alias-state-business-primary); }
      .bmk-switch-on::after { transform: translateX(11px); }
      .bmk-toggle:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px;
        border-radius: 5px; }
      .bmk-toast { position: sticky; bottom: 0; align-self: center; margin-top: 4px;
        background: var(--dsw-alias-toast-bg); color: var(--dsw-alias-toast-label);
        border-radius: 999px; padding: 6px 14px; font-size: 11.5px; z-index: 4; }

      .bmk-related { width: 100%; max-width: var(--dsh-composer-card-max-width, 760px); margin: 0 auto;
        border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1);
        border-radius: var(--dsw-radius-md); padding: 5px 9px; display: flex; align-items: center; gap: 7px;
        min-height: 32px; box-shadow: 0 2px 12px var(--dsw-alias-bg-mask-2); font-family: var(--dsw-font-family);
        animation: bmk-rise .18s var(--ds-ease-in-out); box-sizing: border-box; }
      @keyframes bmk-rise { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
      .bmk-related > svg { color: var(--dsw-alias-state-business-primary); flex: none; }
      .bmk-related-grow { flex: 1; min-width: 0; display: flex; align-items: center; gap: 4px;
        color: var(--dsw-alias-label-tertiary); font-size: 11.5px; overflow: hidden; }
      .bmk-related-grow b { color: var(--dsw-alias-label-secondary); font-weight: 600; flex: none; }
      .bmk-related-title { border: 0; background: transparent; color: var(--dsw-alias-label-primary);
        font-family: inherit; font-size: 11.5px; cursor: pointer; padding: 0; min-width: 0;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bmk-related-title:hover { color: var(--dsw-alias-link); text-decoration: underline; }
      .bmk-related > button { border: 0; background: transparent; color: var(--dsw-alias-link);
        font-size: 11px; cursor: pointer; padding: 2px 4px; border-radius: 5px; flex: none; }
      .bmk-related > button:hover { background: var(--dsw-alias-interactive-bg-hover); }
      .bmk-related-head { display: flex; align-items: center; gap: 7px; min-width: 0;
        color: var(--dsw-alias-label-tertiary); font-size: 11px; }
      .bmk-related-head b { color: var(--dsw-alias-label-secondary); font-weight: 600; }
      .bmk-related-head svg { color: var(--dsw-alias-state-business-primary); flex: none; }
      .bmk-related-grow { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bmk-related-head button { border: 0; background: transparent; color: var(--dsw-alias-link);
        font-size: 11px; cursor: pointer; padding: 2px 4px; border-radius: 5px; flex: none; }
      .bmk-related-head button:hover { background: var(--dsw-alias-interactive-bg-hover); }
      .bmk-related-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 7px; }
      .bmk-rel-card { text-align: left; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-card-fill);
        border-radius: var(--dsw-radius-md); padding: 8px 9px; display: flex; flex-direction: column; gap: 3px;
        cursor: pointer; color: inherit; font-family: inherit;
        transition: background var(--ds-transition-duration-fast) var(--ds-ease-in-out),
          border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out); }
      .bmk-rel-card:hover { background: var(--dsw-alias-card-fill-hover); border-color: var(--dsw-alias-border-l3); }
      .bmk-rel-cluster { font-size: 9.5px; color: var(--dsw-alias-state-business-primary);
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .bmk-rel-title { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-primary);
        display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.45; }
      .bmk-rel-snippet { font-size: 10.5px; color: var(--dsw-alias-label-tertiary); line-height: 1.5;
        display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }

      .bmk-open-btn { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px;
        border: 0; border-radius: var(--dsw-radius-sm); background: transparent; color: var(--dsw-alias-label-secondary);
        cursor: pointer; flex: none; }
      .bmk-open-btn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
      .bmk-open-btn:focus-visible { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: 1px; }
    `

    function StyleTag() {
      return h('style', { 'data-dsh-plugin': NS, dangerouslySetInnerHTML: { __html: STYLES } })
    }

    // ---------------------------------------------------------------- panel

    function ClusterCard({ cluster, t, expanded, onToggle, onOpenLink, focusId, registerRef }) {
      const shown = expanded ? cluster.links : cluster.links.slice(0, 2)
      const hosts = Array.isArray(cluster.hosts) ? cluster.hosts : []
      return h('section', { className: 'bmk-cluster', 'data-open': expanded ? 'true' : 'false' },
        h('button', {
          type: 'button',
          className: 'bmk-cluster-head',
          'aria-expanded': expanded,
          onClick: onToggle,
        },
        h('span', { className: 'bmk-cluster-chevron' }, h(Icon, { name: 'chevron', size: 12 })),
        h('span', { style: { flex: 1, minWidth: 0 } },
          h('span', { className: 'bmk-cluster-name' }, cluster.label),
          h('span', { className: 'bmk-cluster-meta' },
            fmt(tr(t, 'cluster.count', '{n} 条'), { n: cluster.size }),
            hosts.length > 0 ? h('span', null, hosts.slice(0, 2).join(' · ')) : null),
        ),
        ),
        h('p', { className: 'bmk-summary' }, cluster.summary || tr(t, 'cluster.summaryFallback', '这一堆还没有抓到可读正文；可打开原文，或重试失败页。')),
        cluster.keywords.length > 0
          ? h('div', { className: 'bmk-chips' }, cluster.keywords.slice(0, 4).map(term => h(Chip, { key: term }, term)))
          : null,
        expanded
          ? h('div', { className: 'bmk-links' }, shown.map(link => h(LinkRow, {
            key: link.id, link, t, focus: focusId === link.id,
            registerRef,
            onOpenLink: () => onOpenLink(link.id),
          })))
          : h('div', { className: 'bmk-preview' }, shown.map(link => h(LinkRow, {
            key: link.id, link, t, compact: true, focus: focusId === link.id,
            registerRef,
            onOpenLink: () => onOpenLink(link.id),
          }))),
        cluster.size > cluster.links.length
          ? h('div', { className: 'bmk-cluster-foot' },
            h('span', { style: { fontSize: 10.5, color: 'var(--dsw-alias-label-tertiary)' } },
              fmt(tr(t, 'cluster.more', '本堆共 {n} 条，这里显示前 {m} 条'), { n: cluster.size, m: cluster.links.length })))
          : null,
      )
    }

    function LinkRow({ link, t, compact, focus, onOpenLink, registerRef }) {
      const [open, setOpen] = useState(Boolean(focus))
      useEffect(() => {
        if (focus) setOpen(true)
      }, [focus])
      const statusLabel = link.status === 'ok'
        ? tr(t, 'link.read', '已读正文')
        : link.status === 'failed' ? tr(t, 'link.failed', '抓取失败') : tr(t, 'link.pending', '未抓取正文')
      return h('div', {
        className: 'bmk-linkrow',
        'data-focused': focus ? 'true' : 'false',
        ref: typeof registerRef === 'function' ? element => registerRef(link.id, element) : undefined,
      },
      h('div', { className: 'bmk-link-top' },
        h('span', { className: 'bmk-status', 'data-status': link.status, title: statusLabel }),
        h('a', {
          className: 'bmk-link-main',
          href: link.url,
          target: '_blank',
          rel: 'noreferrer noopener',
          title: link.title,
        },
        h('span', { className: 'bmk-link-title' }, link.title || link.url),
        h('span', { className: 'bmk-link-meta' },
          h('span', { className: 'bmk-host' }, link.host || ''),
          link.status === 'ok' && link.keywords.length > 0
            ? h('span', null, link.keywords.slice(0, 3).join(' · '))
            : h('span', null, statusLabel),
        ),
        link.status === 'failed' && link.error
          ? h('span', { className: 'bmk-link-error' },
            fmt(tr(t, 'link.errorPrefix', '原因：{error}'), { error: link.error }))
          : null,
        ),
        h('span', { className: 'bmk-link-actions' },
          compact
            ? null
            : h('button', {
              type: 'button',
              className: 'bmk-link-expand',
              onClick: (event) => {
                event.preventDefault()
                event.stopPropagation()
                setOpen(value => !value)
                if (onOpenLink) onOpenLink()
              },
            }, open ? tr(t, 'cluster.collapse', '收起') : tr(t, 'link.excerpt', '摘录')),
          h('a', {
            className: 'bmk-link-expand',
            href: link.url,
            target: '_blank',
            rel: 'noreferrer noopener',
            title: tr(t, 'search.open', '打开原文'),
            onClick: event => event.stopPropagation(),
          }, h(Icon, { name: 'external', size: 13 })),
        ),
      ),
      open && link.excerpt
        ? h('div', { className: 'bmk-excerpt' },
          h('span', { className: 'bmk-excerpt-label' }, tr(t, 'link.excerpt', '正文摘录')),
          link.excerpt)
        : null,
      open && link.bookmarkTitle && link.bookmarkTitle !== link.title
        ? h('div', { className: 'bmk-original-title' },
          fmt(tr(t, 'link.originalTitle', '收藏时标题：{title}'), { title: link.bookmarkTitle }))
        : null,
      )
    }

    function ResultCard({ match, query, t, onLocate }) {
      const parts = splitHighlight(match.snippet, query)
      return h('div', { className: 'bmk-result' },
        h('a', {
          className: 'bmk-result-title',
          href: match.url,
          target: '_blank',
          rel: 'noreferrer noopener',
        }, match.title),
        h('div', { className: 'bmk-result-snippet' },
          match.snippet
            ? parts.map((part, index) => (typeof part === 'string'
              ? h('span', { key: index }, part)
              : h('mark', { key: index }, part.mark)))
            : h('span', { style: { color: 'var(--dsw-alias-state-warn-label)' } },
              match.error
                ? fmt(tr(t, 'link.errorPrefix', '原因：{error}'), { error: match.error })
                : tr(t, 'search.noSnippet', '未取到正文，仅标题匹配'))),
        h('div', { className: 'bmk-result-actions' },
          h('button', { type: 'button', onClick: () => onLocate(match) }, tr(t, 'search.locating', '在资料库中查看')),
          h('a', { href: match.url, target: '_blank', rel: 'noreferrer noopener' }, tr(t, 'search.open', '打开原文')),
        ),
      )
    }

    function DraftRelated(props) {
      // The standard `useInput` hook is present on session-scoped tab bodies;
      // never let a reduced shell turn its absence into a blank pane.
      if (typeof props.useInput !== 'function') return null
      return h(DraftRelatedBody, props)
    }

    function DraftRelatedBody({ useInput, t, onLocate, enabled = true }) {
      const draft = useInput(state => state.draft)
      const text = useMemo(() => stripDraft(draft), [draft])
      const [matches, setMatches] = useState([])
      useEffect(() => {
        if (text.length < 6) {
          setMatches([])
          return undefined
        }
        const controller = new AbortController()
        const timer = setTimeout(async () => {
          try {
            const data = await apiGet({
              op: 'search', q: text.slice(-240), limit: 3, suggest: 1,
            }, controller.signal)
            if (!controller.signal.aborted) setMatches(Array.isArray(data.matches) ? data.matches : [])
          } catch {
            // Suggestions are optional and must not surface a load error.
          }
        }, 700)
        return () => {
          clearTimeout(timer)
          controller.abort()
        }
      }, [text])
      if (!enabled || matches.length === 0) return null
      return h('div', { className: 'bmk-draft-related' },
        h('div', { className: 'bmk-related-head' },
          h(Icon, { name: 'spark', size: 13 }),
          h('span', { className: 'bmk-related-grow' }, h('b', null, tr(t, 'panel.related', '当前草稿相关'))),
          h('span', null, matches.length),
        ),
        h('div', { className: 'bmk-related-list' },
          matches.map(match => h('button', {
            key: match.id,
            type: 'button',
            className: 'bmk-rel-card',
            title: match.title,
            onClick: () => onLocate(match),
          },
          h('span', { className: 'bmk-rel-cluster' }, match.clusterLabel || tr(t, 'dock.related', '收藏')),
          h('span', { className: 'bmk-rel-title' }, match.title),
          match.snippet ? h('span', { className: 'bmk-rel-snippet' }, match.snippet) : null,
          )),
        ),
      )
    }

    function LibraryPanelBody(props) {
      const t = props.t
      const tabInfo = props.useTabInfo()
      const navigation = tabInfo && tabInfo.tab ? tabInfo.tab.navigation : null
      const revision = navigation ? navigation.revision : 0
      const params = navigation ? navigation.params : null
      const visible = !tabInfo || !tabInfo.tab || tabInfo.tab.visible !== false

      const [status, setStatus] = useState(null)
      const [library, setLibrary] = useState(null)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [query, setQuery] = useState('')
      const [results, setResults] = useState(null)
      const [searching, setSearching] = useState(false)
      const [expanded, setExpanded] = useState(() => new Set())
      const [focusId, setFocusId] = useState('')
      const [focusNonce, setFocusNonce] = useState(0)
      const [toast, setToast] = useState('')
      const [recallOn, setRecallOn] = useRecallPreference()
      const loadedRev = useRef(-1)
      const lastFinishedAt = useRef('')
      const linkRefs = useRef(new Map())
      const scrollTarget = useRef('')
      const fileInput = useRef(null)

      const loadLibrary = useCallback(async (signal) => {
        const view = await apiGet({ op: 'state' }, signal)
        loadedRev.current = view.rev
        setLibrary(view)
        setError('')
        return view
      }, [])

      useEffect(() => {
        if (!visible) return undefined
        let alive = true
        let timer = null
        let controller = new AbortController()
        const tick = async () => {
          let running = false
          try {
            const next = await apiGet({ op: 'status' }, controller.signal)
            if (!alive) return
            setStatus(next)
            running = Boolean(next.running)
            if (next.ready && next.rev !== loadedRev.current) await loadLibrary(controller.signal)
          } catch (caught) {
            if (alive && caught && caught.name !== 'AbortError') {
              setError(fmt(tr(t, 'error.load', '读取失败：{message}'), { message: String(caught.message || caught) }))
            }
          }
          if (alive) {
            controller = new AbortController()
            timer = setTimeout(tick, running ? 1500 : 4000)
          }
        }
        void tick()
        return () => {
          alive = false
          clearTimeout(timer)
          controller.abort()
        }
      }, [visible, loadLibrary, t])

      // A navigation from the composer or from a search card can focus one link.
      const requestedQuery = params && typeof params.query === 'string' ? params.query : ''
      const requestedLink = params && typeof params.linkId === 'string' ? params.linkId : ''
      useEffect(() => {
        if (requestedQuery) setQuery(requestedQuery)
        if (requestedLink) {
          setQuery('')
          setFocusId(requestedLink)
          scrollTarget.current = requestedLink
          setFocusNonce(value => value + 1)
        }
      }, [revision, requestedQuery, requestedLink])

      useEffect(() => {
        if (!focusId || !library) return
        const cluster = library.clusters.find(item => item.links.some(link => link.id === focusId))
        if (cluster) {
          setExpanded(current => (current.has(cluster.id) ? current : new Set(current).add(cluster.id)))
        }
        if (scrollTarget.current !== focusId) return
        scrollTarget.current = ''
        const start = setTimeout(() => {
          const element = linkRefs.current.get(focusId)
          if (element && typeof element.scrollIntoView === 'function') {
            element.scrollIntoView({ block: 'center', behavior: 'smooth' })
          }
        }, 140)
        return () => clearTimeout(start)
      }, [focusId, focusNonce, library])

      useEffect(() => {
        const value = query.trim()
        if (!value) {
          setResults(null)
          setSearching(false)
          return undefined
        }
        const controller = new AbortController()
        setSearching(true)
        const timer = setTimeout(async () => {
          try {
            const data = await apiGet({ op: 'search', q: value, limit: 20 }, controller.signal)
            if (!controller.signal.aborted) {
              setResults(Array.isArray(data.matches) ? data.matches : [])
              setSearching(false)
            }
          } catch (caught) {
            if (!controller.signal.aborted && caught && caught.name !== 'AbortError') {
              setSearching(false)
              setError(fmt(tr(t, 'error.load', '读取失败：{message}'), { message: String(caught.message || caught) }))
            }
          }
        }, 280)
        return () => {
          clearTimeout(timer)
          controller.abort()
        }
      }, [query, t])

      useEffect(() => {
        if (!toast) return undefined
        const timer = setTimeout(() => setToast(''), 4000)
        return () => clearTimeout(timer)
      }, [toast])

      // A finished pass leaves a dismissible one-line notice so completion and
      // stop are not silent once the progress block disappears.
      useEffect(() => {
        if (!status || status.running || !status.finishedAt) return
        if (lastFinishedAt.current === status.finishedAt) return
        const finishedAt = Date.parse(status.finishedAt)
        if (Number.isFinite(finishedAt) && Date.now() - finishedAt > 10 * 60 * 1000) return
        lastFinishedAt.current = status.finishedAt
        const current = status.stats || {}
        if (!current.links) return
        if (status.outcome === 'stopped') {
          setNotice(fmt(tr(t, 'notice.stopped', '已停止扫描，本次读到 {read} 条正文。'), { read: current.fetched }))
        } else if (status.outcome === 'done') {
          const base = fmt(tr(t, 'notice.done', '扫描完成：读到正文 {read} 条，分为 {topics} 个主题。'), {
            read: current.fetched, topics: current.clusters,
          })
          const failed = current.failed > 0
            ? ` ${fmt(tr(t, 'notice.doneFailed', '其中 {failed} 条未取到正文，可打开原文或重试失败页。'), { failed: current.failed })}`
            : ''
          setNotice(`${base}${failed}`)
        }
      }, [status, t])

      const stats = (library && library.stats) || (status && status.stats) || { links: 0, fetched: 0, failed: 0, pending: 0, clusters: 0 }
      const running = Boolean(status && status.running)
      const sourceLabel = library && library.source && library.source.kind && library.source.kind !== 'none'
        ? fmt(tr(t, 'source.detected', '来源：{sources}'), { sources: library.source.kind })
        : ''
      const lastSync = status && status.lastSyncAt ? fmt(tr(t, 'stats.lastSync', '上次扫描 {time}'), { time: relativeTime(status.lastSyncAt, t) }) : tr(t, 'stats.never', '还没扫描完')

      const startScan = useCallback(async () => {
        try {
          const next = await apiPost({ op: 'refresh' })
          setStatus(next)
        } catch (caught) {
          setError(fmt(tr(t, 'error.load', '读取失败：{message}'), { message: String(caught.message || caught) }))
        }
      }, [t])

      const retryFailedScan = useCallback(async () => {
        try {
          const next = await apiPost({ op: 'refresh', retryFailed: true })
          setStatus(next)
        } catch (caught) {
          setError(fmt(tr(t, 'error.load', '读取失败：{message}'), { message: String(caught.message || caught) }))
        }
      }, [t])

      const rescanAll = useCallback(async () => {
        try {
          const next = await apiPost({ op: 'refresh', force: true })
          setStatus(next)
          setToast(tr(t, 'toast.rescan', '已开始重新扫描'))
        } catch (caught) {
          setError(fmt(tr(t, 'error.load', '读取失败：{message}'), { message: String(caught.message || caught) }))
        }
      }, [t])

      const exportLibrary = useCallback(async () => {
        try {
          const view = await apiGet({ op: 'state' })
          const blob = new Blob([JSON.stringify(view, null, 2)], { type: 'application/json' })
          const url = URL.createObjectURL(blob)
          const anchor = document.createElement('a')
          anchor.href = url
          anchor.download = `bookmark-library-${new Date().toISOString().slice(0, 10)}.json`
          document.body.appendChild(anchor)
          anchor.click()
          anchor.remove()
          setTimeout(() => URL.revokeObjectURL(url), 1000)
          setToast(tr(t, 'toast.exported', '已导出收藏库 JSON'))
        } catch (caught) {
          setError(fmt(tr(t, 'error.load', '读取失败：{message}'), { message: String(caught.message || caught) }))
        }
      }, [t])

      const stopScan = useCallback(async () => {
        try {
          const next = await apiPost({ op: 'stop' })
          setStatus(next)
        } catch {
          // The next status poll reflects the stop anyway.
        }
      }, [])

      const importFile = useCallback(async (file) => {
        if (!file) return
        try {
          if (file.size > 30 * 1024 * 1024) throw new Error(tr(t, 'toast.tooLarge', '文件超过 30MB'))
          const content = await file.text()
          const format = /\.html?$/i.test(file.name) || /^\s*<!doctype\s+netscape/i.test(content) ? 'html' : 'json'
          const result = await apiPost({ op: 'import', content, format })
          if (result.status) setStatus(result.status)
          setToast(fmt(tr(t, 'toast.imported', '已导入 {n} 条收藏（新增 {added} 条）'), {
            n: result.records ?? 0,
            added: result.added ?? 0,
          }))
          await loadLibrary()
        } catch (caught) {
          setToast(fmt(tr(t, 'toast.importFailed', '导入失败：{message}'), { message: String(caught.message || caught) }))
        }
      }, [loadLibrary, t])

      const locate = useCallback((match) => {
        setQuery('')
        setFocusId(match.id)
        scrollTarget.current = match.id
        setFocusNonce(value => value + 1)
      }, [])

      const toggleCluster = useCallback((id) => {
        setExpanded((current) => {
          const next = new Set(current)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }, [])

      const registerLinkRef = useCallback((id, element) => {
        if (!id) return
        if (element) linkRefs.current.set(id, element)
        else linkRefs.current.delete(id)
      }, [])

      const percent = status && status.total > 0
        ? Math.max(3, Math.min(100, Math.round((status.done / status.total) * 100)))
        : 0
      const phaseText = running
        ? (status.phase === 'import'
          ? tr(t, 'progress.import', '正在读取书签…')
          : status.phase === 'cluster'
            ? tr(t, 'progress.cluster', '正在聚类并生成摘要…')
            : tr(t, 'progress.fetch', '正在抓取正文…'))
        : ''

      return h('div', { className: 'bmk-panel' },
        h(StyleTag),
        h('div', { className: 'bmk-head' },
          h('div', { className: 'bmk-head-title' },
            h(BookmarkIcon, { size: 19 }),
            h('span', null, tr(t, 'tab.title', '收藏夹')),
            stats.links > 0 ? h('span', { className: 'bmk-head-count' }, stats.links) : null,
          ),
          h('div', { className: 'bmk-head-actions' },
            h('button', {
              type: 'button',
              className: 'bmk-btn',
              onClick: running ? stopScan : startScan,
              title: running ? tr(t, 'action.stop', '停止') : tr(t, 'action.scan', '继续扫描'),
            }, running ? h(Spinner, { size: 12 }) : h(Icon, { name: 'refresh' }),
            h('span', { className: 'bmk-btn-label' }, running ? tr(t, 'action.stop', '停止') : tr(t, 'action.scan', '继续扫描')),
            ),
            h('input', {
              ref: fileInput,
              type: 'file',
              accept: '.html,.htm,.json,application/json,text/html',
              style: { display: 'none' },
              onChange: (event) => {
                const file = event.target.files && event.target.files[0]
                event.target.value = ''
                void importFile(file)
              },
            }),
            h('button', {
              type: 'button',
              className: 'bmk-btn',
              onClick: () => { if (fileInput.current) fileInput.current.click() },
              title: tr(t, 'action.import', '导入书签'),
            }, h(Icon, { name: 'upload' }), h('span', { className: 'bmk-btn-label' }, tr(t, 'action.import', '导入书签'))),
          ),
        ),

        running
          ? h('div', { className: 'bmk-progress' },
            h('div', { className: 'bmk-progress-head' },
              h(Spinner, { size: 12 }),
              h('span', { className: 'bmk-grow' }, phaseText),
              status.total > 0
                ? h('span', { className: 'bmk-progress-count' }, `${status.done}/${status.total}`)
                : h('span', { className: 'bmk-progress-count' }, tr(t, 'progress.import', '正在读取书签…')),
            ),
            h('div', { className: 'bmk-bar' },
              h('div', {
                className: 'bmk-bar-fill',
                'data-indeterminate': status.total > 0 ? 'false' : 'true',
                style: { width: `${percent}%` },
              })),
            status.total > 0
              ? h('div', { className: 'bmk-statline' },
                fmt(tr(t, 'progress.ok', '成功 {n}'), { n: status.ok }), h('span', { className: 'bmk-dot-sep' }),
                fmt(tr(t, 'progress.failed', '失败 {n}'), { n: status.failed }),
                status.current ? h('span', { className: 'bmk-grow', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, status.current) : null)
              : null,
          )
          : null,

        error ? h('div', { className: 'bmk-notice' }, error) : null,

        notice
          ? h('div', { className: 'bmk-completion' },
            h('span', null, notice),
            h('button', {
              type: 'button',
              className: 'bmk-search-clear',
              title: tr(t, 'notice.dismiss', '关闭提示'),
              onClick: () => setNotice(''),
            }, h(Icon, { name: 'close', size: 12 })),
          )
          : null,

        h('div', { className: 'bmk-statline' },
          h('span', null, h('b', null, stats.links), ` ${tr(t, 'stats.links', '条收藏')}`),
          h('span', { className: 'bmk-dot-sep' }),
          h('span', null, h('b', null, stats.fetched), ` ${tr(t, 'stats.fetched', '条已读正文')}`),
          stats.pending > 0 ? h('span', { className: 'bmk-dot-sep' }) : null,
          stats.pending > 0 ? h('span', null, h('b', null, stats.pending), ` ${tr(t, 'stats.pending', '条待抓取')}`) : null,
          stats.failed > 0 ? h('span', { className: 'bmk-dot-sep' }) : null,
          stats.failed > 0
            ? h('span', { style: { color: 'var(--dsw-alias-state-warn-label)' } }, h('b', { style: { color: 'inherit' } }, stats.failed), ` ${tr(t, 'stats.failed', '条未取到正文')}`)
            : null,
          h('span', { className: 'bmk-dot-sep' }),
          h('span', null, h('b', null, stats.clusters), ` ${tr(t, 'stats.clusters', '个主题')}`),
          sourceLabel ? h('span', { className: 'bmk-dot-sep' }) : null,
          sourceLabel ? h('span', null, sourceLabel) : null,
          h('span', { className: 'bmk-dot-sep' }),
          h('span', null, lastSync),
          stats.failed > 0 && !running
            ? h('button', { type: 'button', className: 'bmk-link-btn', onClick: retryFailedScan },
              tr(t, 'action.retryFailed', '重试失败页'))
            : null,
        ),

        h('div', { className: 'bmk-search' },
          h(Icon, { name: 'search', size: 15 }),
          h('input', {
            type: 'search',
            value: query,
            placeholder: tr(t, 'search.placeholder', '搜你存过的东西：定价、访谈、排版…'),
            'aria-label': tr(t, 'search.placeholder', '搜索收藏'),
            onChange: (event) => setQuery(event.target.value),
          }),
          query
            ? h('button', {
              type: 'button',
              className: 'bmk-search-clear',
              title: tr(t, 'search.clear', '清除搜索'),
              onClick: () => setQuery(''),
            }, h(Icon, { name: 'close', size: 13 }))
            : null,
        ),

        visible && library && stats.links > 0
          ? h(DraftRelated, { useInput: props.useInput, t, onLocate: locate, enabled: recallOn })
          : null,

        !library && !error
          ? h('div', { className: 'bmk-skeleton' }, h('div'), h('div'), h('div'))
          : null,

        library && query.trim()
          ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
            h('div', { className: 'bmk-result-head' },
              h('span', null, searching
                ? tr(t, 'loading', '正在载入…')
                : fmt(tr(t, 'search.count', '找到 {n} 条'), { n: results ? results.length : 0 })),
              h('button', {
                type: 'button', className: 'bmk-link-btn',
                onClick: () => setQuery(''),
              }, tr(t, 'search.clear', '清除搜索')),
            ),
            results && results.length === 0 && !searching
              ? h('div', { className: 'bmk-notice' }, fmt(tr(t, 'search.empty', '没有匹配「{q}」的收藏'), { q: query.trim() }))
              : null,
            results
              ? results.map(match => h(ResultCard, { key: match.id, match, query: query.trim(), t, onLocate: locate }))
              : null,
          )
          : null,

        library && !query.trim() && stats.links === 0
          ? h('div', { className: 'bmk-empty' },
            h('div', { className: 'bmk-empty-art' }, h(BookmarkIcon, { size: 30 })),
            h('h3', null, tr(t, 'empty.title', '收藏夹还是空的')),
            h('p', null, tr(t, 'empty.body', '没有找到浏览器书签文件。导入 Chrome / Firefox 导出的书签 HTML 或 JSON，插件会自动抓取正文、按主题聚类。')),
            library.source && Array.isArray(library.source.errors) && library.source.errors.length > 0
              ? h('p', { style: { color: 'var(--dsw-alias-state-warn-label)' } },
                library.source.errors.map(item => `${item.browser}: ${item.error}`).join('；'))
              : null,
            h('div', { className: 'bmk-empty-actions' },
              h('button', {
                type: 'button', className: 'bmk-btn bmk-btn-primary',
                onClick: () => { if (fileInput.current) fileInput.current.click() },
              }, tr(t, 'empty.import', '导入书签文件')),
              h('button', { type: 'button', className: 'bmk-btn', onClick: startScan },
                tr(t, 'empty.scan', '再找一次')),
            ),
          )
          : null,

        library && !query.trim() && stats.links > 0
          ? library.clusters.map(cluster => h(ClusterCard, {
            key: cluster.id,
            cluster,
            t,
            expanded: expanded.has(cluster.id),
            onToggle: () => toggleCluster(cluster.id),
            focusId,
            registerRef: registerLinkRef,
            onOpenLink: (id) => {
              setFocusId(id)
              scrollTarget.current = id
              setFocusNonce(value => value + 1)
            },
          }))
          : null,

        toast ? h('div', { className: 'bmk-toast' }, toast) : null,

        h('div', { className: 'bmk-footer' },
          h('div', { className: 'bmk-footer-actions' },
            h('button', {
              type: 'button',
              className: 'bmk-toggle',
              role: 'switch',
              'aria-checked': recallOn ? 'true' : 'false',
              title: tr(t, 'footer.recall', '写作时自动召回'),
              onClick: () => setRecallOn(!recallOn),
            },
              h('span', { className: recallOn ? 'bmk-switch bmk-switch-on' : 'bmk-switch' }),
              h('span', null, tr(t, 'footer.recall', '写作时自动召回')),
            ),
            h('button', {
              type: 'button',
              className: 'bmk-link-btn',
              disabled: running,
              onClick: rescanAll,
            }, tr(t, 'action.rescanAll', '重新扫描全部')),
            h('button', {
              type: 'button',
              className: 'bmk-link-btn',
              onClick: exportLibrary,
            }, tr(t, 'action.export', '导出')),
          ),
          h('span', null, tr(t, 'footer.privacy', '只在本机处理，不上传收藏内容')),
          status && status.dataDirectory
            ? h('span', null, fmt(tr(t, 'footer.data', '数据目录：{dir}'), { dir: status.dataDirectory }))
            : null,
        ),
      )
    }

    // A tab body that throws must show the reason instead of a blank pane; the
    // report also lands in the Host status so the agent can diagnose it.
    class PanelBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
        this.retry = () => this.setState({ error: null })
        this.reload = () => {
          try { window.location.reload() } catch { /* ignore */ }
        }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      componentDidCatch(error) {
        try {
          void apiPost({
            op: 'client-error',
            version: CLIENT_VERSION,
            message: String((error && error.message) || error).slice(0, 400),
            stack: String((error && error.stack) || '').slice(0, 1600),
          }).catch(() => {})
        } catch {
          // Reporting must never replace the visible failure.
        }
      }

      render() {
        if (!this.state.error) return this.props.children
        const t = this.props.t
        const message = String((this.state.error && this.state.error.message) || this.state.error)
        return h('div', { className: 'bmk-panel' },
          h(StyleTag),
          h('div', { className: 'bmk-empty' },
            h('div', { className: 'bmk-empty-art' }, h(BookmarkIcon, { size: 28 })),
            h('h3', null, tr(t, 'panel.crashed', '收藏夹面板加载出错')),
            h('p', null, message),
            h('div', { className: 'bmk-empty-actions' },
              h('button', { type: 'button', className: 'bmk-primary', onClick: this.retry },
                tr(t, 'action.retry', '重试')),
              h('button', { type: 'button', onClick: this.reload },
                tr(t, 'action.reload', '刷新页面')),
            ),
          ),
        )
      }
    }

    function LibraryPanel(props) {
      const t = props.t
      if (typeof props.useTabInfo !== 'function') {
        return h('div', { className: 'bmk-panel' },
          h(StyleTag),
          h('div', { className: 'bmk-notice' },
            tr(t, 'panel.noTabInfo', '这个界面版本没有提供标签页上下文，请刷新页面后再试。')),
        )
      }
      return h(PanelBoundary, { t }, h(LibraryPanelBody, props))
    }

    // ------------------------------------------------------- related strip

    function RelatedStrip(props) {
      const t = props.t
      const input = props.input
      const openLink = props.openLink
      const openSearch = props.openSearch
      const [recallOn] = useRecallPreference()
      const draft = input && typeof input.draft === 'string' ? input.draft : ''
      const text = useMemo(() => stripDraft(draft), [draft])
      const [matches, setMatches] = useState([])
      const [dismissed, setDismissed] = useState('')

      useEffect(() => {
        if (text.length < 6) {
          setMatches([])
          setDismissed('')
          return undefined
        }
        const controller = new AbortController()
        const timer = setTimeout(async () => {
          try {
            const data = await apiGet({
              op: 'search', q: text.slice(-240), limit: 4, suggest: 1,
            }, controller.signal)
            if (!controller.signal.aborted) setMatches(Array.isArray(data.matches) ? data.matches : [])
          } catch {
            // A failed suggestion must never disturb typing.
          }
        }, 650)
        return () => {
          clearTimeout(timer)
          controller.abort()
        }
      }, [text])

      // Dismissal lasts for this draft: continued typing keeps it hidden, and
      // clearing the composer arms suggestions again.
      const dismissedForDraft = dismissed !== '' && (text.startsWith(dismissed) || dismissed.startsWith(text))
      const visible = recallOn && text.length >= 6 && !dismissedForDraft && matches.length > 0
      const first = visible ? matches[0] : null

      // Keep the dock entry mounted even when hidden: unmounting/remounting a
      // composer dock slot while the right sidebar is open can collapse the
      // conversation layout in some shells.
      return h('div', {
        className: 'bmk-related',
        style: visible ? undefined : { display: 'none' },
      },
        visible ? h(StyleTag) : null,
        visible ? h(Icon, { name: 'spark', size: 13 }) : null,
        visible
          ? h('span', { className: 'bmk-related-grow' },
            h('b', null, `${tr(t, 'dock.related', '收藏里可能相关')} · ${matches.length}`),
            first
              ? h('button', {
                type: 'button',
                className: 'bmk-related-title',
                title: first.title,
                onClick: () => openLink(first.id),
              }, ` ${first.title}`)
              : null,
          )
          : null,
        visible ? h('button', { type: 'button', onClick: () => openSearch(text.slice(-60)) }, tr(t, 'dock.viewAll', '查看全部')) : null,
        visible
          ? h('button', {
            type: 'button',
            title: tr(t, 'dock.dismiss', '关闭建议'),
            onClick: () => setDismissed(text),
          }, h(Icon, { name: 'close', size: 12 }))
          : null,
      )
    }

    function OpenButton(props) {
      const t = props.t
      const onOpen = props.onOpen
      return h(React.Fragment, null,
        h(StyleTag),
        h('button', {
          type: 'button',
          className: 'bmk-open-btn',
          title: tr(t, 'dock.open', '打开收藏夹知识库'),
          'aria-label': tr(t, 'dock.open', '打开收藏夹知识库'),
          onClick: onOpen,
        }, h(BookmarkIcon, { size: 16 })),
      )
    }

    // ---------------------------------------------------------------- plugin

    return {
      inject: ['slots', 'locale', 'sidebarRight', 'sidebarRightTabs'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)

        // Liveness beacon: the Host status reports the last client generation
        // this page executed, which distinguishes "stale bundle" from "crash".
        try {
          void apiPost({
            op: 'client-hello',
            version: CLIENT_VERSION,
            href: window.location.href,
          }).catch(() => {})
        } catch {
          // A failed beacon must never stop the UI from mounting.
        }

        const definition = {
          id: TAB_ID,
          kind: TAB_KIND,
          keepMounted: true,
          title: () => tr(t, 'tab.title', '收藏夹'),
          guide: [{
            id: 'library',
            order: 20,
            title: () => tr(t, 'guide.title', '收藏夹'),
            description: () => tr(t, 'guide.description', '浏览器收藏按主题聚类'),
            icon: BookmarkIcon,
          }],
        }

        const openLibrary = (params) => {
          try {
            ctx.sidebarRight.openTab(TAB_KIND, params ? { params } : undefined)
          } catch {
            // The right sidebar may be unavailable in a reduced shell.
          }
        }

        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'bookmark-library: dictionaries')
        ctx.effect(() => ctx.sidebarRightTabs.register(definition), 'bookmark-library: tab type')

        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: TAB_ID,
          locale: NS,
        }, LibraryPanel)), 'bookmark-library: library body')

        const RelatedWithActions = props => {
          return h(RelatedStrip, {
            ...props,
            openLink: id => openLibrary({ linkId: id }),
            openSearch: query => openLibrary({ query }),
          })
        }

        ctx.effect(() => ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: 'bookmark-library-related',
          order: 30,
          locale: NS,
        }, RelatedWithActions)), 'bookmark-library: related strip')

        const BoundOpenButton = props => h(OpenButton, {
          ...props,
          onOpen: () => openLibrary(),
        })

        ctx.effect(() => ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'bookmark-library-open',
          order: 30,
          locale: NS,
        }, BoundOpenButton)), 'bookmark-library: composer button')
      },
    }
  },
})
