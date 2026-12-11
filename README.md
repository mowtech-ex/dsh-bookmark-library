# 收藏夹知识库 / Bookmark Library

> Turn browser bookmarks into a searchable, clustered knowledge library inside DSH — and let old links come back while you write.

把浏览器收藏夹变成能检索、能自己冒出来的资料库。导入历史收藏，抓正文而不只抓标题，按主题自动聚类；写东西时敲几个关键词，旧链接自己浮出来；Agent 也能通过 `bookmarks` 工具主动查你的资料。

## 功能

- **自动导入历史收藏**：插件启动后读取本机 Chrome / Edge / Brave / Vivaldi / Chromium 的书签文件；Firefox 和 Safari 请在面板里导入浏览器导出的 HTML（Chrome 也可导入 JSON）。书签本体不移动、不删除。
- **抓正文，而不只是标题**：逐条访问收藏的网址，提取标题、正文关键词和关键段落。标题会骗人，正文不会。
- **本地聚类与摘要**：用 TF-IDF + k-means 把收藏分成 4–9 个主题堆，每堆给出关键词、几句自动摘要和成员列表；不需要建文件夹或打标签。
- **写作时反向召回**：打开「写作时自动召回」后，在任意输入框里打下几个关键词，输入框附近会浮出收藏夹里相关的旧链接，点击即可跳到右侧栏对应条目。
- **Agent 工具**：Agent 获得一个 `bookmarks` 工具，支持 `search` / `list` / `get` / `sync` / `status`，写稿前可主动检索你存过的资料。
- **全程本地**：抓取、索引、聚类都在本机完成；不需要 API key，不上传书签或正文。

## 安装

要求 DSH 0.2.2 或更新版本。

**从 GitHub 安装（当前方式）**：

```bash
dsh plugin add github:mowtech-ex/dsh-bookmark-library#v1.0.0
```

也可以在 DSH 的 **插件 → 添加插件** 里粘贴仓库地址 `https://github.com/mowtech-ex/dsh-bookmark-library`。

**从插件市场安装（上架后）**：在 DSH 的插件市场（dshmarket）里搜索 `Bookmark Library` 或「收藏夹知识库」，安装后在插件管理中启用。

> npm 包暂未发布；本插件目前只通过 GitHub 安装。等 npm 包发布后，也可以 `dsh plugin add dsh-bookmark-library`。

启用后：

1. 首次启动会自动扫描本机书签，耗时取决于收藏数量和网络，通常几分钟。
2. 打开会话右侧栏顶部的 **＋** → 「收藏夹」；也可以点输入框左下角的书签图标。
3. 面板里可以搜索、展开主题、打开原文、导入书签文件、重新扫描和导出。

如果你之前装过本地开发版的 `@local/bookmark-library`，请先在 profile 的 `cordis.patch.yml` 里移除那条 `insert` 再安装，避免两个插件同时注册同一个右侧栏标签。

## 它怎么工作

1. 读取浏览器书签文件（或你导入的 HTML / JSON），去重后写入本地状态。
2. 对还没抓过的链接发起受限的 `GET` 请求，提取 `<title>`、正文关键词和 2–4 个关键段落；失败条目保留标题和原链接。
3. 用本地 TF-IDF 向量 + k-means 聚类，再为每堆挑代表句生成摘要。
4. 右侧栏面板通过 DSH 的本地 HTTP bridge 读取同一份状态；写作召回只在浏览器内匹配，不额外请求网络。

## 数据与隐私

- 数据保存在本机 DSH 数据目录，默认 `$DSH_HOME/bookmark-library/state.json`（没有设置 `DSH_HOME` 时为 `~/.dsh/bookmark-library/state.json`）。
- 扫描时只从本机直接请求你收藏过的网页，不上传书签、标题、正文或摘要。
- 每轮默认最多抓取 300 条，剩余条目后续继续，避免一次性请求过多。
- 停用或移除插件即停止扫描；已抓取的数据留在本地，可自行删除该目录。

## 配置

在 profile 的 `cordis.patch.yml` 插件行里加 `config`：

```yaml
- id: bookmark-library
  name: dsh-bookmark-library
  config:
    importOnStart: true      # 启动后导入本机书签
    autoSync: true           # 后台自动补抓未完成的链接
    maxFetchesPerRun: 300    # 每轮最多抓取条数
    concurrency: 5           # 并发请求数
    timeoutMs: 12000         # 单页超时
    staleDays: 60            # 超过多少天重新抓取
    source: auto             # auto | chrome | edge | brave | vivaldi | chromium | file
    bookmarksPath: ''        # 指定书签文件时 source 用 file
    dataDir: ''              # 自定义数据目录
```

## 已知限制

- 只解析普通 HTML 正文；需要登录、纯 JS 渲染、强反爬或是 PDF / 视频的页面会抓取失败。失败条目仍保留标题，可在面板里打开原文。
- 聚类是本地词频算法，不是语义模型，分错几堆属于正常；摘要直接取自正文句子，不改写事实。
- Firefox / Safari 请先用「导出书签」得到 HTML，再在面板里导入。
- 首次扫描会访问你收藏的网址；如果某些站点不希望被请求，可先停用插件或设置 `importOnStart: false`。

## 开发

仓库没有构建步骤，源码即产物：

```
index.js              Host 入口：注册 bookmarks 工具与本地 HTTP bridge
lib/library.js        状态、导入、抓取、聚类、HTTP 处理
lib/tool.js           Agent 工具
client.js             Web 客户端（右侧栏面板、写作召回、按钮）
locale/               中英文案
cordis.patch.yml      插件插入声明
assets/icon.svg       DSH 内图标
assets/icon-180.png   市场卡片图标
```

本地开发时把仓库链接到 profile 的 `node_modules`，并在 `cordis.patch.yml` 用 `name: dsh-bookmark-library` 插入；改完 `client.js` 后在 DSH 中刷新页面。

## License

MIT
