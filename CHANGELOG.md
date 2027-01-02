# Changelog

## [1.7.3] - 2027-01-02
- **Cover 视图底部低侵入式波形进度条**：
  - 新增 `scripts/waveform.js`，基于 JSplitter 原生 `utils.GetWaveformAsync`（零外部依赖），在 Cover 视图底部渲染高对比波形进度条，支持点击/拖拽寻址、LRU 内存缓存及右键切换样式（`Sparse Ticks` 稀疏竖条 / `Bottom Seam Ripple` 底部波纹 / 关闭）。
  - 更新 `screenshots/foo_cover.jpg` 界面截图。
- **Biography 艺人画像轮播与解析质量优化**：
  - 支持点击艺人画像在各来源本地缓存图片间切换，悬停渐显来源徽章，并支持针对单张画像独立移除/拉黑。
  - `wikipedia.js` 新增占位图与非头像图标过滤，拦截 Wikimedia `Replace_this_image*`（“画像がありません”/“暂无图片”）、`No_image*`、国旗及系统图标，避免误下载占位图。
  - `musicbrainz.js` 改用官方 `genres` 字段（过滤嘈杂社区 tags，并在搜索命中后补拉 `?inc=genres` 完整艺人信息）。
  - 强化 Windows 缓存文件名安全过滤（剔除末尾点号/空格、规避保留设备名与超长截断）。
- **Tracklist & Library 同名专辑修复与性能/稳定性优化**：
  - 修复同一艺人不同时期发行同名专辑（不同目录）在 Tracklist 中被合并为一组、以及从 Library 发送到播放列表时曲目交错的问题：将归一化专辑目录 `normDir`（保留 `\CD1`/`\Disc 2` 多碟聚合）纳入 Tracklist 分组键与 Library 排序键。
  - `ArtCache` 增加并发上限与 LIFO 队列（滚动期间暂缓新拉取），`TracklistView` 引入 `_plToVRow` `Map` 实现 O(1) 播放行定位；`QuickSearch` 修复 CUE/多轨文件去重（加入 `SubSong`）并复用排序 `TitleFormat`；`main.js` 补齐定时器与视图释放清理。

## [1.7.2] - 2027-01-02
- **Tracklist 分组头流派点击检索**：
  - 分组头 `genre` 字段支持鼠标悬停手型光标与深色下划线，点击后自动检索媒体库生成并切换到 `Genre: <genre>` 播放列表（已存在时直接切换，曲目按专辑/碟号/音轨号排序）。
  - `library.js` 的 `Send to Playlist ▸` 菜单同步排除 `Genre: ...` 自动生成列表。
- **项目与脚本命名统一更正**：
  - 仓库正式更名为 `Monolite_HD`，并将 `README.md` 及全部 JS 脚本中的 `moon_lite` / `moonlite` 统一更正为 `mono_lite` / `monolite`。

## [1.7.1] - 2027-01-01
- **Quick Search & Library 内嵌输入框与快捷键冲突修复**：
  - 接入 JSplitter `window.SetShortcutFilter(true, false, false)`，在 Quick Search 与 Library 筛选框聚焦输入期间屏蔽播放器快捷键，彻底解决输入空格误触发播放/暂停的问题（失焦或脚本重载时自动恢复）。
  - Library 视图右上角筛选框改造为原位内嵌输入（移除 `InputBox` 弹窗），完整支持 Google 日文 / 搜狗中文等 IME 组合态预览（深黑色字体 + 下划线）与候选窗锚定，并支持 `×` 一键清空与常规文本编辑快捷键。
- **清理未使用贴图与旧构建脚本**：
  - 删除不再被主题引用的 5 张贴图：`images/album_list.png`（旧 PSS 底栏遗留）、`images/prev_rew.png`、`images/prev_rew_h.png`、`images/next_ff.png`、`images/next_ff_h.png`（2026-12-29 换用标准上一曲/下一曲图标后保留的旧双三角图）。
  - 从仓库移除 `tools/build_hd_assets.py`（旧版 waifu2x 4x AI 超分构建脚本，其负责的标签与按钮图标已由矢量重绘脚本取代；保留在用的 `disc.png`、`sb_knob.png`、`splitter.png`、`sb_bg.*`、`cd_cover/*` 贴图不再需要该脚本重建）。
  - `tools/build_control_icons.py` 同步移除 `prev_rew` / `next_ff` 生成分支，重新生成 24 张图标与现有 `images/` 逐字节一致。

## [1.7] - 2026-12-31
- **侧栏 Quick Search 整行重绘与框内直输**：
  - 以主题自绘搜索行替换原生 `foo_quicksearch` 工具栏（原生子面板始终隐藏）：高清扁平放大镜图标 `images/qs_search.png` / `qs_search_h.png`（4x 超采样生成、按 DPI 缩放）、圆角白底输入框、占位文字 `Search…` 与右侧 `×` 清空按钮。
  - **框内直接输入**：取消弹窗 `InputBox`，点击搜索框直接原位编辑（支持中英文输入法、`Enter` 搜索、`Esc` 取消、闪烁光标、选区高亮、水平滚动、`Ctrl+A/C/X/V` 与方向键）。
  - **IME 组合输入支持**：接入 JSplitter 的 `on_ime_start / on_ime_update / on_ime_end` 与 `window.SetImePosition`，框内实时显示假名/拼音等临时组合文本（强调色 + 下划线）并把候选窗锚定到光标处；修复 Google 日文输入法下按键被吞、无假名预览与候选窗的问题（搜狗、手心等直接提交 `on_char` 的输入法保持兼容）。
  - 复刻原生工具栏菜单（`Search in` / `Tags` / `Match` / `New Playlist` / `New AutoPlaylist` / `History` / `Favorites` / `Preferences...`），全部状态持久化；未安装 `foo_quicksearch` 插件时自动降级为直接检索媒体库且放大镜图标无点击反馈。
  - 统一播放列表命名与复用规则：默认原地清空并重命名为 `#QuickSearch [keyword]`；勾选 `New Playlist` 新建 `QuickSearch: keyword`；勾选 `New AutoPlaylist` 新建 `Auto: keyword`。
- **侧栏 Playlist Switcher 主题自绘接管**：
  - 新增 `scripts/playlists.js` 替换原生 CUI `Playlist switcher`，全面跟随 `4K UI Scaling` 缩放，行距、悬停高亮与 `TracklistView` 完全统一。
  - 正在播放列表采用与 `TracklistView` 一致的深灰炭色渐变底 + 白色高亮字体 + 橄榄绿 `▶` 符号（选中时亦保持不变）；Autoplaylist 采用浅灰气泡 + 主题深色 `A` 标识。
  - 支持单击切列表、双击起播、拖拽排序、外部拖放曲目到指定列表、主题细滚动条及完整右键管理菜单。
- **Biography & Library 细节修正**：
  - 从 Biography 右键 `Biography Source` 菜单中移除仅用于聚合信息的 `MusicBrainz`。
  - Library `Send to Playlist ▸` 同步排除 `#QuickSearch [...]` 与 `QuickSearch: ...`，Autoplaylist 严格按 `IsAutoPlaylist` 属性判断。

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
