# Changelog

## [1.7] - 2026-12-31
- **侧栏 Quick Search 整行重绘**：
  - 以主题自绘搜索行替换原生 `foo_quicksearch` 工具栏（原生子面板始终隐藏，不再受其 20×16 固定位图限制）：高清扁平放大镜图标 `images/qs_search.png` / `qs_search_h.png`（由 `tools/build_control_icons.py` 4x 超采样生成 128×128，按 DPI 缩放绘制）、圆角白底输入框、占位文字 `Search…`。
  - 悬停放大镜图标：图标切换为主题强调色 + 圆角高亮底 + 手型光标 + `Quick Search Options` 提示；悬停/点击框体：描边变为强调色，点击弹出预填上次查询的输入框（取消不报错）。
  - 点击图标（或在框体上右键）弹出复刻原生工具栏的菜单：`Search...`、`Search in`（Media Library / Current Playlist / All Playlists / Extended）、`Tags`、`Match`（All Keywords / Any Keyword / Exact Phrase / Prefix）、`New Playlist`、`New AutoPlaylist`、`History`、`Favorites`、`Preferences...`。
  - 新增 `scripts/quicksearch.js`：基于 `fb.GetQueryItems()` + `plman` 实现查询构造与执行，复用/新建结果播放列表、新建普通与自动播放列表，历史与收藏（上限 16 条、大小写无关去重），全部状态经 `window.SetProperty("MoonLite.QS.*")` 持久化；搜索 0 结果时搜索行红框红字提示。

## [1.6] - 2026-12-31
- **Biography Parser 模块化动态加载**：
  - `main.js` 改为自动扫描并加载 `scripts/bio_parser/*.js`，无需逐一硬编码文件名。
  - `biography.js` 统一从各 parser 读取名称与解析入口，自动注册来源菜单、缓存标签与请求分发。
- **Library 媒体库视图增强**：
  - 「按文件夹目录」重构为完整的多级文件夹树，自动以 foobar2000 媒体库根目录为顶层节点逐级展开，同级文件夹优先于曲目排序。
  - 重构右键菜单为 `Send to Library Playlist & Play` 与 `Send to Playlist ▸`（含新建列表及自动过滤锁定/自动/搜索/艺人生成列表的普通列表追加），新增 `Expand Subtree`。
  - 双击或回车单曲时发送所在目录/专辑并从该曲起播；发送到播放列表的多首曲目统一按 `专辑 → discnumber → tracknumber` 排序。
  - 筛选框支持按目录路径检索，补齐方向键树导航，并持久化节点展开状态（重启 foobar2000 后自动恢复）。

## [1.5] - 2026-12-30
- **Biography 解析覆盖扩展**：
  - 修复英文维基将游戏/电影配乐家（如 `Yuzo Koshiro`、`Hans Zimmer`）误判为作品条目丢弃的问题，并拦截 `discography` / `filmography` 等作品列表页。
  - 放行维基 Stage 1 官方重定向与繁简异体字匹配；扩大中/日/英三语音乐人关键词（补充 `アイドル`、`声優`、`アイドルユニット`、`コンポーザー`、虚拟歌手、同人音乐、古典声乐与乐器等）。
  - Nicopedia 新增跳过 `関連外部リンク`、含 `関連` 或 `投稿動画一覧` 的章节。
- **仓库整理与文档**：
  - 新增 `screenshots/` 界面截图目录、`CHANGELOG.md` 与 `LICENSE`（MITNC）。
  - 从 Git 仓库移除 `components/` 二进制组件，并在 `README.md` 补充全部依赖与推荐插件的下载链接及官方标注。

## [1.4] - 2026-12-29
- 重构 Biography 缓存为单一 `_meta.json`（移除冗余 `.txt`，旧缓存自动透明迁移）。
- 修复 Discogs 与 MusicBrainz 在合辑 / DJ Mix 专辑（`Album Artist != Artist`）上误返回专辑艺人或 `Various Artists` 的问题。

## [1.3] - 2026-12-29
- Biography 头部艺人名过长时，右侧 `Discogs` / `MusicBrainz` / 来源按钮自动换行靠右显示。
- 扩充 Nicopedia 对 VOCALOID P 主（如 `無力P`）的识别。
- 新增 24 小时会话级负缓存（`min(foobar2000 开启时长, 24h)`），避免切换 parser 时重复搜索无结果艺人，支持手动刷新绕过。

## [1.2] - 2026-12-29
- Tracklist 新增 DPI 自适应悬浮窗：鼠标悬停在被截断的歌曲名（含艺人）或分组头专辑名时显示完整内容。
- Biography 右键 `Mark ... as Incorrect` 支持按点击位置分别标记 MusicBrainz、Discogs 或主来源网址并精准移除对应内容。

## [1.1] - 2026-12-29
- 修复代码审计高/中/低优先级问题：TheAudioDB 基础英文字段与艺人误认、Wikipedia CJK 非艺人标题正则、Nicopedia 正文截断与 meta-refresh 跳转、Discogs 无 Token 跳过、状态残留清理、空 `_meta.json` 保护、原子图片下载与 Wikidata `wbgetclaims` 优化。

## [1.0] - 2026-12-28
- 模块化拆分 `bio_parser/`（Wikipedia 消歧义与三语自动回退、TheAudioDB、bgm.tv、NicoNico Pedia、MusicBrainz / Discogs ID 聚合）。
- 支持剥离 `feat.` 后缀检索主艺人、文件夹封面重载与 `README.md` 更新。

## [0.1] ~ [0.9] - 2026-12
- 完成 MonoLite 4K x64 全面重制（JSplitter + Columns UI）：DPI 自适应缩放、Tracklist 分组折叠持久化与播放次数徽章、滚动条与平滑滚动、Cover 拟物展示、ESLyric 集成与多轮代码审计修复。
