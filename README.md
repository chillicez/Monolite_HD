# MonoLite HD (4K / foobar2000 2.x x64)

基于经典 **MonoLite**（原作者 Fanco86 / Sparanoid）重制的高清 4K 64 位现代版主题，专为 **foobar2000 v2.x (`x64`) + Columns UI + JSplitter (`x64`)** 构建。

---

## 一、支持的功能

- **4K 高分屏适配**：全套 4x 超分与矢量重绘贴图，支持自动系统 DPI 及 `100% ~ 250%` 手动缩放（顶栏设置菜单一键切换）。
- **顶栏与底栏控制**：
  - 顶栏：包括边栏开关、`tracklist` / `library` / `bio` / `lyrics` / `cover` 五大视图切换、设置菜单（内嵌 foobar2000 原生 `File / Edit / View / Playback / Library / Help` 根菜单）、折叠/展开专辑组。
  - 底栏：播放控制、对数音量滑块、进度条、播放顺序切换、首选项入口。
- **Tracklist（播放列表）**：
  - 按专辑分组，支持多 Disc 聚合、  支持显示分碟标题（对应metadata `discsubtitle`）。点击分组艺人名称直接生成该艺人的播放列表。
  - 单行歌曲信息支持显示星级和播放次数统计（播放次数统计按 `%recorded_play_count% → %lastfm_play_count% → %play_count%` 回退）
  - 超长歌名/艺人自动渐隐截断（支持悬浮显示全信息，播放时自动慢速左右滚动防遮挡）
  - 支持折叠和展开显示专辑曲目（右键支持开启 `Auto Expand/Collapse Playing Group`， 在折叠模式下跨专辑切歌时自动折叠上一组并展开新组）
  - 键盘导航（`Ctrl+A` / `Delete` / `Enter` / 方向键 / `PgUp` / `PgDn`）及完整的 foobar2000 原生右键菜单。
- **Biography（歌手简介）**：
  - 内置脚本支持解析 Wikipedia（中文 / 日文 / 英文，支持音乐艺人校验与消歧义页匹配）、**TheAudioDB**（支持多语言切换按钮）、**bgm.tv**、**NicoNico Pedia（ニコニコ大百科）**、Last.fm（需自备 API Key）以及仅读取本地缓存。若不想联网检索可以关闭网络解析功能。
  - 统一聚合 **MusicBrainz**（优先通过 `MUSICBRAINZ_ARTISTID` / `ALBUMID` / `RELEASEGROUPID` 解析）与 **Discogs**（优先通过 `DISCOGS_ARTIST_ID` / `RELEASE_ID`解析，需自备个人 Access Token）结构化信息作为简介头，并在右上角提供可点击的来源与 `MusicBrainz` / `Discogs` 按钮。
  - 右键菜单支持清除图片，清除艺人简介，错误页面标记等功能。
- **Library（媒体库）**：内置四模式目录树（按艺人/专辑、按专辑、按流派/艺人、按文件夹），支持关键词/查询语法筛选与双击播放。
- **Lyrics（歌词）**：无缝嵌入 **ESLyric** 歌词面板。
- **Cover（大封面）**： CD 盒拟物展示与曲目信息，单击或右键切换正面封面 / 封底 / 碟面 / 艺人照。
- **可折叠侧栏**：主题自绘 **Quick Search** 搜索行（高清扁平放大镜图标，随 DPI 缩放；悬停图标高亮、框体强调色描边；点击图标弹出复刻工具栏的菜单：`Search...` / `Search in` / `Tags` / `Match` / `New Playlist` / `New AutoPlaylist` / `History` / `Favorites` / `Preferences...`；点击框体输入查询，结果写入 `Quick Search` 播放列表或新建列表/自动播放列表，无结果时红框提示；选项、历史与收藏自动持久化）与 **Playlist switcher** 列表切换器（未安装对应组件时自动启用内置回退视图），支持autoplaylist。

---

## 界面截图

| ![播放列表展开](screenshots/foo_tracklist_expand.jpg) | ![播放列表折叠](screenshots/foo_tracklist_collapse.jpg) |
| :---: | :---: |
|![艺术家简介](screenshots/foo_bio.jpg)|![Cover](screenshots/foo_cover.jpg)|
|![歌词面板](screenshots/foo_lyric.jpg)|![quick search和playlist切换](screenshots/foo_sidebar.jpg)|

---

## 二、依赖组件（均需 64 位 x64 版本）

| 插件 | 文件名 | 级别 | 获取地址 / 来源 | 说明 |
| --- | --- | --- | --- | --- |
| **foobar2000 2.x (x64)** | `foobar2000.exe` | **必需** | [官网下载](https://www.foobar2000.org/download)（官方主程序） | 64 位主程序（实测 v2.25.9 x64） |
| **Columns UI** | `foo_ui_columns` | **必需** | [GitHub Releases](https://github.com/reupen/columns_ui/releases) | 承载布局预设，并提供侧栏 `Playlist switcher` 面板 |
| **JSplitter** | `foo_uie_jsplitter` | **必需** | [GitHub](https://github.com/dima-lur/jsplitter)（实测 v4.4.8） | 根容器与脚本引擎 |
| **ESLyric** | `foo_uie_eslyric` | **推荐** | [GitHub Releases](https://github.com/ESLyric/release) | 提供 `lyrics` 标签页原生歌词显示；未装时显示提示页 |
| **Quick Search Toolbar** | `foo_quicksearch` | **可选** | [foobar2000 组件库](https://www.foobar2000.org/components/view/foo_quicksearch) | 侧栏搜索行已由主题自绘（内置同等菜单与搜索功能）；若已挂载该原生面板会被自动隐藏，无需安装 |
| **Playback Statistics** | `foo_playcount` | **推荐** | [foobar2000 官方](https://www.foobar2000.org/components/view/foo_playcount) | 提供 `%rating%` 星级评分与 `%play_count%` 基础播放次数 |
| **Enhanced Playback Statistics** | `foo_enhanced_playcount` | **推荐** | [foobar2000 组件库](https://www.foobar2000.org/components/view/foo_enhanced_playcount) | 提供 `%recorded_play_count%`（需最新 beta 版）与 `%lastfm_play_count%`，聚合 Last.fm / ListenBrainz 在线与本地播放次数 |

> 本主题不依赖旧版 32 位插件（PSS / ELPlaylist / WSH），也无需安装 Spider Monkey Panel 或 Lyrics3。

---

## 三、快速安装与配置

**重要：安装前请先备份用户配置目录，防止配置UI失败时无法唤出菜单切换回原界面。**

> 以下 `%APPDATA%\foobar2000-v2\` 为默认用户配置目录（便携版请替换为 `foobar2000.exe` 同级的 `profile\` 目录）。

### 第 1 步：安装组件
1. 确认已安装 **foobar2000 v2.x (x64)**。
2. 从上表链接下载 **Columns UI**、**JSplitter** 及需要的推荐组件（ESLyric、Quick Search 等），通过 `File → Preferences → Components → Install...`（或双击 `.fb2k-component` 文件）安装并重启 foobar2000。

### 第 2 步：放置主题文件
将整个 `mono_lite_HD` 文件夹复制到用户配置目录：
```text
%APPDATA%\foobar2000-v2\mono_lite_HD\
```

### 第 3 步：创建 Columns UI 布局并加载主脚本
1. 打开 `File → Preferences → Display → Columns UI → Layout`。
2. 点击 `New` 新建一个预设（例如命名为 `MonoLite HD`，不影响原有主题）。
3. 右键选中下方的Layout设置框中的根节点‘Playlist view’，选择Remove删除。右键：Add panel→Contianers→**JSplitter**，点击Layout设置框下方的`Apply`（不是最右下角整个设置页面的`Apply`）。
4. 选中**JSplitter**，点击右边下方的`Configure panel...`，在弹出对话框中点击右下的`Edit script...`，在弹出文本编辑器中清空默认内容并填入以下一行代码，保存并关闭：
```javascript
include(fb.ProfilePath + "mono_lite_HD\\scripts\\main.js");
```

### 第 4 步：挂载子面板（可选但推荐）
右键刚添加的 JSplitter 面板 → `Add Child`，依次添加以下子面板（脚本会自动按名称识别并自动排版，无需手动调整位置），点击`Apply`：
- Toolbars→**Quick Search Toolbar**（可选；侧栏搜索行已由主题自绘，已挂载的原生面板会自动隐藏）
- Panels→**Playlist switcher**（侧栏播放列表）
- Panels→**ESLyric**（歌词页）

### 第 5 步：启用Columns UI
选择Preferences左侧Display，User interface module选择Columns UI，`Apply`生效。

> 首次加载成功后，建议正常退出一次 foobar2000（`File → Exit`）以保存配置。**请勿手工编辑** `foo_ui_columns.dll.cfg`，所有设置均通过界面菜单调整。

---

## 四、常用设置与排查

- **4K 缩放调整**：点击顶栏右侧菜单按钮 `≡` → `4K UI Scaling`，选择 `Auto` 或 `200%` 等倍率。
- **Biography 切换来源/强制刷新**：在 `bio` 页面右键 → `Biography Source` 选择 Wikipedia (ZH/JA/EN) / TheAudioDB / bgm.tv / NicoNico Pedia / Last.fm / Local Cache Only；若需更新旧缓存或重新聚合 MusicBrainz / Discogs，点右键 → `Refresh Biography Online`。
- **ESLyric 浅色协调推荐**：在 ESLyric `Panel Options` 中将字体设为 `Microsoft YaHei UI 15pt`，高亮色 `#2D3E0C`、普通色 `#5B6472`、背景设为 `Image` 并开启 `Blend (85%)` + `Blur (70%)`。
- **贴图显示空白**：确认 `%APPDATA%\foobar2000-v2\mono_lite_HD\scripts\common.js` 与 `images\play.png` 路径完整；如需从其他路径加载，可在 JSplitter `Panel properties...` 中设置 `MonoLite.RootPath`。
- **窗口无标题栏或无法缩放**：点击顶栏菜单 `≡` → `Restore Native Title Bar & Resizing`；若曾用过无边框主题，可在 `Preferences → UI Wizard` 将 Frame style 设为 `Default`。

---

## 五、开源协议（License）

本项目采用 **MITNC (MIT Non-Commercial)** 协议发布，详见 [LICENSE](LICENSE)（协议原文：<https://github.com/the-shop/mitnc>）。

---

## 五、参考与致谢

- **MonoLite Plus**：本主题的整体视觉风格与基本架构均源自 MonoLite Plus，感谢原作者的经典设计。主页：[https://sparanoid.com/work/monolite-plus/](https://sparanoid.com/work/monolite-plus/)
- **Georgia-ReBORN**：本主题在 Tracklist 配置思路与 foobar2000 2.x 现代插件调用方式上参考了 Georgia-ReBORN。GitHub 主页：[https://github.com/TT-ReBORN/Georgia-ReBORN](https://github.com/TT-ReBORN/Georgia-ReBORN)

