# MonoLite HD (4K / foobar2000 2.x x64 Edition)

基于经典 **MonoLite**（原作者 Fanco86 / Sparanoid）重制的高清 4K 64 位现代版皮肤，专为 **foobar2000 v2.x (`x64`) + Columns UI + JSplitter (`x64`)** 架构构建。

- 顶栏 5 个标签页（`tracklist` / `library` / `bio` / `lyrics` / `cover`）+ 侧栏开关 + 设置菜单 + 折叠/展开按钮
- 底栏播放控制、音量、进度、播放顺序、偏好设置
- 专辑分组 Tracklist（多 Disc 聚合、`%discsubtitle%` 分隔线、折叠、星级/播放指示）
- 响应式 CD 盒大封面、内置歌手传记（Wikipedia / Last.fm）、内置四模式媒体库目录树
- 全矢量/4x 超分贴图、动态 DPI 缩放（Auto / 100% ~ 250%）
- 仅使用 foobar2000 2.x 原生 64 位 API 与 JSplitter 面板接口，兼容 **foobar2000 v2.25.9 x64**（实测环境：Windows 4K @ 200%，Columns UI 预设 `MonoLite HD`）

---

## 一、目录结构

```text
mono_lite_HD/
├── README.md                                    # 本说明
├── components/
│   └── foo_uie_jsplitter_4.4.8.fb2k-component   # JSplitter v4.4.8 (x64) 官方安装包（随主题附带）
├── scripts/
│   ├── main.js        # 根容器入口：顶栏 5 标签 / 设置菜单(+foobar 原生根菜单) / 底栏 / 子面板调度 / 全局回调
│   ├── common.js      # 配色表 COL、DPI 缩放引擎 S()/S1()、字体缓存、SkinImages 贴图与缩放缓存、fillGradV、异步封面缓存
│   ├── tracklist.js   # 专辑分组播放列表：多 Disc 聚合、%discsubtitle% 分割线、单曲 Artist 后缀、折叠、滚动、右键菜单
│   ├── cover.js       # 响应式 4K 居中 CD 盒大封面视图（预缩放层缓存，消除切页黑屏）
│   ├── biography.js   # 内置歌手传记与照片视图（来源可配置：auto / zh / ja / en / lastfm / local）
│   ├── library.js     # 内置四模式媒体库目录树视图（按艺人/专辑、按专辑、按流派、按文件夹）
│   └── window.js      # WindowGuard：恢复原生标题栏/可缩放、最小窗口尺寸 260dp、窗口状态读回校验
├── images/            # 4x AI 超分 / 矢量重绘的高清贴图集（*.png / *.bmp + cd_cover/）
├── tools/             # 可复现的贴图构建脚本（Python + Pillow + numpy）
│   ├── build_hd_assets.py      # 4x AI 超分（RGBA 双通道防黑边）
│   ├── build_tab_buttons.py    # 顶栏 5 个标签按钮矢量重绘（256×96，三态）
│   └── build_control_icons.py  # 底栏 / 侧栏 / 菜单等 20 张矢量图标重绘
└── cache/             # 运行时生成：biography/（Wikipedia / Last.fm 缓存），不属于工程文件
```

---

## 二、依赖插件清单

> 所有组件必须为 **64 位 (x64)** 版本；旧版 MonoLite 的 32 位组件（Panel Stack Splitter、ELPlaylist、WSH Panel Mod 等）在 64 位 foobar2000 2.x 下**无法加载**，本主题已用 JSplitter + JS 视图 1:1 替代。

### 2.1 必需组件

| 组件 | 文件名 / 安装包 | 实测版本 | 作用 | 缺失时表现 |
| --- | --- | --- | --- | --- |
| **foobar2000 2.x x64** | `foobar2000.exe` | v2.25.9 | 宿主程序 | — |
| **Columns UI** | `foo_ui_columns`（`user-components-x64`） | x64 | 承载布局预设与 JSplitter 容器；同时提供侧栏的 **Playlist switcher** 面板 | 无 Columns UI 无法加载本主题布局预设 |
| **JSplitter** | `foo_uie_jsplitter`（随附 `components/foo_uie_jsplitter_4.4.8.fb2k-component`） | 4.4.8 | 根容器 + JS 脚本引擎（`window` / `gdi` / `fb` / `plman` / `http` 等） | 主题脚本完全无法运行 |

### 2.2 推荐组件（提供完整界面体验）

| 组件 | 文件名 | 实测版本 | 作用 | 未安装时的回退 |
| --- | --- | --- | --- | --- |
| **Quick Search Toolbar** | `foo_quicksearch` | x64 | 侧栏顶部嵌入式实时搜索框（子面板 `Quick Search Toolbar`） | 侧栏显示可点击的「搜索曲库」占位按钮，点击弹出输入框搜索并生成 `Quick Search` 播放列表 |
| **ESLyric** | `foo_uie_eslyric` | 1.0.6 x64 | `lyrics` 标签页的原生歌词面板（子面板 `ESLyric`） | `lyrics` 页显示「ESLyric (x64) 面板待挂载」安装提示页 |

### 2.3 可选组件

| 组件 | 文件名 | 作用 | 说明 |
| --- | --- | --- | --- |
| **UI Wizard** | `foo_ui_wizard` | `window.js` 的 `WindowGuard` 通过 `ActiveXObject("UIWizard")` 控制窗口边框/最小尺寸；`common.js` 在 JSplitter 未提供 `window.DPI` 时也用它读取显示 DPI | 未安装时自动回退到 JSplitter 的 `fb.Window` 与 `window.DPI`。若已安装且之前被 Georgia-ReBORN 保存过无边框设置，`WindowGuard` 会在启动后 0.2s~12s 内反复修正（见「常见问题」） |
| **Run services (`foo_run`)** | `foo_run` | 在 Tracklist 右键菜单中注入自定义外部程序/网址服务（右键 → `Run service`） | 本主题 Tracklist 右键菜单通过 `fb.CreateContextMenuManager()` 转发 foobar 原生右键菜单，安装并配置 `foo_run` 后即可直接使用。`foo_run.dll.cfg` 带校验，**只能通过 Preferences → Tools → Run services 界面编辑**，手改会被判 `Corrupted configuration file` |
| **播放统计 / Last.fm 上传** | `foo_playcount`、`foo_enhanced_playcount`、`foo_scrobble` | 为 `%rating%` 星级、播放次数与 Last.fm 记录提供数据；`biography.js` 的内置 Last.fm 公共 Key 取自 `foo_enhanced_playcount` | 非界面必需；Tracklist 的星级显示读取 `%rating%`（可由播放统计组件维护或来自文件标签），在线 Last.fm 功能依赖相应组件 |
| **Biography 本地缓存（WilB）** | Georgia-ReBORN 自带 `cache\biography\biography-cache\` | `biography.js` 只读复用已有本地传记/照片缓存 | 不存在时自动跳过，改用主题自己的 `mono_lite_HD\cache\biography\` |

### 2.4 不推荐 / 无需安装

- `foo_spider_monkey_panel`（SMP）：本主题不使用它；本机历史上有 `mozjs-91.dll` 崩溃记录，请统一使用 JSplitter。
- `foo_uie_lyrics3`：本主题歌词页使用 ESLyric，无需 Lyrics3。

---

## 三、安装步骤

> 以下以默认 profile 路径 `%APPDATA%\foobar2000-v2\` 为例（本机为 `C:\Users\chillicez\AppData\Roaming\foobar2000-v2\`）。若使用便携版，profile 位于 foobar2000.exe 同级的 `profile\` 目录，请自行替换。

### 3.1 确认宿主版本

`Help → About` 确认是 **foobar2000 v2.x (x64)**。

### 3.2 安装 JSplitter（必需）

任选其一：

1. 双击 `components\foo_uie_jsplitter_4.4.8.fb2k-component`，按提示安装并重启 foobar2000；
2. 或 `File → Preferences → Components → Install...` 选择该 `.fb2k-component` 文件，点击 `Apply` 后重启。

安装成功后 `user-components-x64\foo_uie_jsplitter\` 下会出现 `foo_uie_jsplitter.dll` 与 `docs\`。

### 3.3 安装其余组件

通过 `Preferences → Components → Install...` 安装（或把组件目录放到 `%APPDATA%\foobar2000-v2\user-components-x64\`）：

- **必需**：Columns UI（`foo_ui_columns`）
- **推荐**：Quick Search Toolbar（`foo_quicksearch`）、ESLyric（`foo_uie_eslyric`）
- **可选**：`foo_ui_wizard`、`foo_run`、`foo_playcount`、`foo_enhanced_playcount`、`foo_scrobble`

安装完成后重启 foobar2000。

### 3.4 部署主题目录

把整个 `mono_lite_HD` 文件夹复制到 foobar2000 的用户配置目录，使最终路径为：

```text
%APPDATA%\foobar2000-v2\mono_lite_HD\
```

`main.js` 内置多路径自动探测，按以下顺序查找包含 `scripts\common.js` 与 `images\play.png` 的根目录，找到即用：

1. 面板属性 `MonoLite.RootPath`（若手动指定，优先级最高）
2. `fb.ProfilePath + "mono_lite_HD\\"`
3. `fb.ProfilePath + "skin\\mono_lite_HD\\"`
4. `fb.FoobarPath + "mono_lite_HD\\"`
5. `fb.FoobarPath + "skin\\mono_lite_HD\\"`
6. `e:\AI\gemini\fubar_moon-lite\mono_lite_HD\`（仅为本机开发路径兜底）

因此即使不复制、直接从 `e:\AI\gemini\fubar_moon-lite\mono_lite_HD\` 原地加载也能显示贴图；正式使用建议放到 `fb.ProfilePath\mono_lite_HD\`。

### 3.5 在 Columns UI 中新建布局预设（保留原主题）

1. 打开 `File → Preferences → Display → Columns UI → Layout`。
2. 在 `Active preset` 下拉 / `Presets` 管理中点 **`New`**，命名为 `MonoLite HD`（原有预设如 `Georgia-ReBORN (64-Bit)` 保持不变，可随时切回）。
3. 把预设的根面板替换为 **`Splitter`**，并在其下添加 **`JSplitter`** 面板。
4. 后续步骤（子面板、脚本）都在该 JSplitter 面板上完成，最后点 `Apply` / `OK`。

### 3.6 向 JSplitter 容器添加原生子面板

JSplitter 作为容器可以挂载原生 x64 子面板；本主题按**面板名称**自动识别并接管它们的显示/隐藏/位置（添加后脚本会自动 `ShowCaption = false`、`Locked = true`，并移动到对应区域，无需手动摆位）。

在 JSplitter 面板的配置窗口（`Configure` → `JSplitter Configuration` → `Panels` 页 → `Add New UI Element...`）中添加：

| 顺序 | 要添加的面板（名称） | 用途 | 脚本识别别名（`childAliases`） |
| --- | --- | --- | --- |
| 1 | **Quick Search Toolbar**（`foo_quicksearch`） | 侧栏顶部实时搜索框（高度 `qsH = S(26)`） | `quick search toolbar` / `quick search` / `quicksearch` |
| 2 | **Playlist switcher**（Columns UI 面板，子面板名通常显示为 `Playlists`） | 侧栏播放列表切换 | `playlist switcher` / `playlists` / `playlist manager` |
| 3 | **ESLyric**（`foo_uie_eslyric`） | `lyrics` 标签页歌词面板 | `eslyric` / `lyric show 3` / `lyrics` |

可选（若希望用外部原生面板替代内置视图，仅当你确实安装了对应组件时才添加）：

| 面板 | 用途 | 识别别名 |
| --- | --- | --- |
| Library Tree / Album List / SQL Tree 等 | 替代内置 `library` 视图 | `library tree` / `album list` / `sql tree` |
| Biography / Biography view | 替代内置 `bio` 视图 | `biography` / `biography view` |

> 未添加任何子面板时主题仍可运行：侧栏会显示内置回退搜索按钮与内置播放列表列表，`lyrics` 页显示安装提示，`bio` / `library` 使用内置 JS 视图。

### 3.7 加载主脚本

打开 JSplitter 面板的脚本配置（右键面板 → `Configure panel...` / `Edit panel script...`，或在 JSplitter Configuration 的 `Script` 页），在脚本编辑框中写入：

```javascript
include(fb.ProfilePath + "mono_lite_HD\\scripts\\main.js");
```

若未把主题复制到 profile 而是原地加载，可改为：

```javascript
include("e:\\AI\\gemini\\fubar_moon-lite\\mono_lite_HD\\scripts\\main.js");
```

也可以不写死路径：保持上面的 `include(fb.ProfilePath + ...)`，在 JSplitter 的 `Panel properties...` 中把 `MonoLite.RootPath` 设为实际目录（例如 `e:\AI\gemini\fubar_moon-lite\mono_lite_HD\`），脚本会优先使用它。

`main.js` 会自动 `include` 同目录下的 `common.js`、`window.js`、`cover.js`、`tracklist.js`、`biography.js`、`library.js`，**不要**在脚本里重复 `include` 这些子文件。

点击 `OK` / `Apply` 后界面立即加载：顶栏出现 5 个标签、底栏出现播放控制，子面板被自动隐藏标题栏并锁定到对应区域。

### 3.8 首次启动与保存

- 首次加载后，建议**正常关闭 foobar2000**（`File → Exit` 或点窗口关闭按钮）一次，让 foobar 把所有面板属性与布局写回配置。
- 面板属性与 JSplitter 面板脚本保存在 Columns UI 的配置 `configuration\foo_ui_columns.dll.cfg`（内嵌 JSON，带校验）中。**不要手工编辑该文件**，否则启动时会报 `Error reading configuration file (Corrupted configuration file)`；所有修改请通过界面菜单完成。

---

## 四、界面与操作说明

### 4.1 顶栏（高 `S(30)`，200% 下 60px）

从左到右：

| 控件 | 说明 |
| --- | --- |
| 侧栏开关（左上角列表图标） | 显示/隐藏左侧边栏（Quick Search Toolbar + Playlist switcher） |
| `tracklist` / `library` / `bio` / `lyrics` / `cover` 五个标签 | 切换主视图；选中标签有橄榄绿底部光晕，悬停高亮；按钮随窗口宽度自适应缩放 |
| 菜单按钮（右侧 `≡` 图标） | 打开设置菜单（见 4.6） |
| 折叠/展开按钮（最右 `^`/`v` 图标） | 一键折叠/展开 Tracklist 全部专辑组（图标与提示随状态切换；不在 tracklist 页时会先切回 tracklist） |

在顶栏或底栏的空白处**右键**同样会打开设置菜单。

### 4.2 底栏（高 `S(36)`，200% 下 72px）

| 控件 | 操作 |
| --- | --- |
| `⏮` / `▶`/`⏸` / `⏭` | 上一曲 / 播放暂停 / 下一曲 |
| 音量滑块 | 点击或拖动设置音量（对数曲线 `pos2vol/vol2pos`，-100 dB ~ 0 dB）；底栏滚轮也可调音量 |
| 进度条 | 拖动跳转播放位置；悬停显示时间；鼠标在进度条上滚轮前后跳 5 秒 |
| 播放顺序图标（右侧带下拉箭头） | 点击弹出顺序菜单：Default / Repeat (Playlist) / Repeat (Track) / Random / Shuffle (tracks) / Shuffle (albums) / Shuffle (folders) |
| 偏好设置图标（右下角） | 打开 foobar2000 `Preferences` |

### 4.3 侧栏

- 宽度 `sideW = clamp(150, 窗口宽×30%, 280)`（dp 单位，随缩放换算），位于顶栏与底栏之间左侧。
- 顶部为 **Quick Search Toolbar**（高度 `S(26)`，与 Tracklist 行高一致）；下方为 **Playlist switcher**。
- 未挂载对应子面板时：顶部显示「搜索曲库」占位按钮（点击输入关键词/foobar 查询语法搜索媒体库并生成 `Quick Search` 播放列表）；下方显示内置播放列表列表（单击切换活动播放列表，滚轮滚动，`▶` 标记正在播放的列表）。

### 4.4 Tracklist（`tracklist` 标签）

- **分组**：按 `%album artist%` / `%album%` / 目录聚合专辑；多 Disc 专辑合并为一个组头，组内按 `%discnumber%` 插入碟头（支持 `%discsubtitle%` / `%setsubtitle%` 作为碟名与分隔线）；单曲 `%artist%` 与专辑艺人不同时在歌名后显示 `· Artist` 后缀。
- **鼠标**：
  - 单击组头主体：选中整张专辑；单击组头右侧折叠徽标或双击组头：折叠/展开该组；
  - 单击碟头：选中该碟全部曲目；双击碟头：播放该碟第一首；
  - 单击曲目：单选；`Ctrl+单击` 加选/减选；`Shift+单击` 范围选择；双击曲目：播放；
  - 滚轮：平滑滚动；拖动右侧滚动条滑块或点击轨道跳转；正在播放的曲目若在折叠组内会自动展开并滚动可见。
- **键盘**：`Ctrl+A` 全选、`Delete` 从播放列表移除、`Enter` 播放焦点曲目、`↑/↓/Home/End/PgUp/PgDn` 移动焦点并滚动。
- **右键菜单**：
  - `Play (播放选中项)`：播放选中项；
  - `Remove from Playlist (从列表移除)`：从播放列表移除选中项（可撤销）；
  - 分割线下方为 foobar2000 原生右键菜单（由 `fb.CreateContextMenuManager()` 构建，`InitContext(selItems)` + `BuildMenu(menu, 100, -1)`，执行 `ExecuteByID(id - 100)`），包含 Properties、发送到播放列表、**Run service**（需安装 `foo_run`）等全部原生项。

### 4.5 Cover（`cover` 标签）

- 居中显示 CD 盒拟物大封面与 4 行元数据（歌名/艺人、流派·年份·编码信息、专辑名#音轨号、专辑艺人）。
- 单击 CD 盒：循环切换 正面封面 → 背面封底 → 碟面图 → 艺人照；右键弹出菜单直接选择四种视图。
- 内部对背景、阴影、CD 盒、封面做**按几何键预缩放缓存**（`_geometry()` / `prepare()`），切页时 1:1 blit，不会出现黑屏；启动 1.5 秒后会自动预热。

### 4.6 设置菜单（顶栏右侧菜单按钮，或顶/底栏空白处右键）

| 菜单项 | 说明 |
| --- | --- |
| `4K UI Scaling (界面缩放)` ▸ | 子菜单：`Auto (System DPI: N%)`、`100%`、`125%`、`150%`、`175%`、`200%`、`225%`、`250%`。选择后立即生效并写入 `MonoLite.ZoomPercent` |
| `Restore Native Title Bar && Resizing (强制恢复原生标题栏/可缩放)` | 立即重新应用原生标题栏/可缩放/最小尺寸，并弹窗显示 `WindowGuard` 诊断信息 |
| `Toggle Native Menu Bar / Toolbars (显示/隐藏原生菜单栏)` | 执行 `View/Show toolbars`，切换 Columns UI 原生菜单栏/工具栏显示 |
| `Window Diagnostics (窗口诊断信息)` | 弹窗显示当前窗口后端、FrameStyle、最小尺寸、尝试/校验次数与日志 |
| `Re-sync JSplitter Child Panels (刷新子面板布局)` | 重新执行 `layout()` / `syncChildPanels()`，用于子面板新增后立即归位 |
| `Configure JSplitter Panel...` | 打开 JSplitter 面板配置（脚本、子面板、属性） |
| `File` / `Edit` / `View` / `Playback` / `Library` / `Help` ▸ | 内嵌的 foobar2000 原生根菜单（由 `fb.CreateMainMenuManager()` 构建；即使原生菜单栏隐藏也可访问全部命令） |

### 4.7 4K UI 缩放规则

- 所有尺寸通过 `S(px) = round(px * DPI.scale)`、`S1(px) = max(1, round(px * DPI.scale))` 计算，`DPI.scale` 来自 `MonoLite.ZoomPercent / 100`；`ZoomPercent = 0`（Auto）时按 `window.DPI / 96`（无 `window.DPI` 时回退 `UIWizard.DisplayDPI`，再回退 96）。
- 推荐 **200%**（4K 屏）。225% / 250% 已可用（滚动条圆角半径已按宽高钳制，修复了此前 GDI+ `Arc argument has invalid value` 崩溃）。
- 高倍率下窗口最小宽度约束可能把窗口撑宽若干像素并被保存，属正常现象，可手动拖回。
- 字体优先 `Microsoft YaHei UI`，其次 `Microsoft YaHei`，最后 `Segoe UI`。

### 4.8 窗口控制（WindowGuard，`window.js`）

- 目标：恢复**原生 Windows 标题栏 + 可缩放边框**，最小窗口 `260dp × 240dp`（200% 下 520×480 px）。
- 后端优先级：`UIWizard` COM（`foo_ui_wizard`）→ JSplitter `fb.Window` → 无（此时可在顶栏空白处按住拖动窗口）。
- 原因：Georgia-ReBORN 使用的 `foo_ui_wizard` 会把「无边框 / 禁止缩放 / 大最小宽度」持久化并在启动后重新套用，所以 `WindowGuard` 会在 0.2/0.6/1.5/3/6/12 秒反复读回校验并修正。
- 若诊断显示未生效：手动到 `Preferences → UI Wizard` 页把 Frame style 设为 `Default`、取消 Minimum size / Maximum size、Move style 设为 `Default`。

### 4.9 Biography（`bio` 标签）

- 未挂载外部 Biography 子面板时使用内置视图：左侧/上方显示歌手照片，下方为可滚动的传记正文。
- 右键菜单：
  - `Refresh Biography Online (重新在线抓取歌手简介)`：跳过缓存重新在线抓取；
  - `信息来源 (Biography Source)` ▸：`自动 (Auto: 中文 → 日文 → 英文 Wikipedia)` / `Wikipedia 中文 (ZH)` / `Wikipedia 日本語 (JA)` / `Wikipedia English (EN)` / `Last.fm` / `仅本地缓存 (Local Cache Only)`，写入 `MonoLite.BioSource`；
  - `Copy Artist Name (...)`：复制当前艺人名；
  - `设置 Last.fm API Key...`：输入 32 位十六进制 Key，写入 `MonoLite.LastFmApiKey`（留空则使用内置公共 Key）。
- 缓存目录：`mono_lite_HD\cache\biography\` 下的 `wikipedia_zh\`、`wikipedia_ja\`、`wikipedia_en\`、`lastfm\`（各存 `<艺人>.txt` 与 `<艺人>.jpg`）；同时只读复用 `profile\cache\biography\biography-cache\` 中已有的 WilB/Georgia-ReBORN 缓存。
- 在线请求通过 JSplitter 原生 `http.RequestAsync` / `http.DownloadAsync` 完成（Wikipedia REST summary + action API 搜索回退；Last.fm `artist.getInfo`）。
- 说明：Last.fm 目前要求 API Key 持有者拥有 Pro 订阅才能调用 `artist.getInfo`，否则会提示 `error 33`；此时可改用 Wikipedia 来源或使用本地缓存。

### 4.10 Library（`library` 标签）

- 内置四模式目录树（点击顶部工具条的按钮切换，写入 `MonoLite.LibraryMode`）：
  1. `按艺人 / 专辑`
  2. `按专辑`
  3. `按流派 / 艺人`
  4. `按文件夹目录`
- 右侧筛选按钮：弹出输入框，输入关键词或 foobar2000 查询语法筛选（留空清除）。
- 交互：单击箭头展开/折叠，双击叶子节点发送到当前播放列表并播放，`Enter` 同双击；滚轮滚动。
- 右键菜单：`Send to Tracklist & Play (发送到列表并播放)`、`Send to New Playlist (新建播放列表)`、`Add to Active Playlist (追加到当前列表)`、原生上下文菜单项（`CreateContextMenuManager` 转发）、`Collapse All Nodes (全部收起)`、`Reload Media Library (重新加载媒体库)`。
- 若挂载了外部 Library Tree / Album List / SQL Tree 子面板，则 `library` 标签改为显示该原生子面板。

### 4.11 Lyrics（`lyrics` 标签）

- 直接嵌入 ESLyric 原生子面板并铺满内容区；切换标签时自动 `Show` / `Hide` 与 `Move`。
- 未安装或未添加 ESLyric 子面板时显示安装提示页。

---

## 五、子面板推荐设置

### 5.1 Quick Search Toolbar（`foo_quicksearch`）

- 搜索字段建议：`%artist% %album% %title% %album artist%`（本机当前配置值）。
- 搜索方式为实时过滤并生成/使用 `#Quicksearch` 播放列表；可在其首选项（`Preferences → Tools → Quick Search` 或面板设置）中调整匹配字段与行为。
- 主题已将其高度固定为 `S(26)` 并自动贴放在侧栏顶部；不需要额外设置位置。

### 5.2 Playlist switcher（Columns UI 面板）

- 推荐外观（与 Tracklist 对齐）：字体 `Microsoft YaHei UI`、`10.3pt`；`Vertical item padding` = `11px`。
- 位置由主题自动管理（侧栏 Quick Search 下方，剩余高度铺满）。

### 5.3 ESLyric（`foo_uie_eslyric`）

在 ESLyric 面板设置（`Panel Options...` / `Preferences → Tools → ESLyric`）中推荐：

- **Display / Font**：`Microsoft YaHei UI`，`15pt`；
- **颜色**：Highlight `#2D3E0C`、Normal `#5B6472`、Played `#7C8694`、Background `#F4F5F0`；
- **行距**：Line spacing `10`、Sentence spacing `34`；勾选 `Bold for highlighted lyric`；
- **背景**：Lyric background 选 `Image`（不要用 Dynamic blur），Image 页勾选 `Blend background`（Blend alpha ≈ 85%）与 `Blur`（Blur radius ≈ 70%）→ 浅色磨砂封面底；
- **歌词源**：ESLyric 自带搜索脚本位于 `profile\eslyric-data\scripts\searcher\`（netease、qqmusic、kugou、lrclib 等），在 ESLyric 首选项中启用/排序即可。

---

## 六、面板属性一览

属性通过 JSplitter `Panel properties...` 查看/修改，实际保存在 `configuration\foo_ui_columns.dll.cfg` 的内嵌 JSON 中：

| 属性名 | 默认值 | 说明 |
| --- | --- | --- |
| `MonoLite.RootPath` | `""` | 主题根目录（留空则按 3.4 的顺序自动探测） |
| `MonoLite.ActiveTab` | `"tracklist"` | 当前标签：`tracklist` / `library` / `bio` / `lyrics` / `cover` |
| `MonoLite.SidebarOpen` | `false` | 左侧边栏是否展开 |
| `MonoLite.ZoomPercent` | `0` | `0` = Auto（按系统 DPI）；`100` ~ `250` 为手动百分比（代码接受 100–400） |
| `MonoLite.LibraryMode` | `0` | 媒体库视图模式 0–3（按艺人/专辑、按专辑、按流派、按文件夹） |
| `MonoLite.BioSource` | `"auto"` | Biography 来源：`auto` / `zh` / `ja` / `en` / `lastfm` / `local`（本机当前为 `lastfm`） |
| `MonoLite.LastFmApiKey` | `""` | Last.fm API Key（留空用内置公共 Key） |
| `MonoLite.FrameStyle` | `0` | 保留字段（窗口边框由 `WindowGuard` 通过 UI Wizard / `fb.Window` 直接驱动） |

---

## 七、常见问题排查

| 现象 | 原因与处理 |
| --- | --- |
| 贴图空白 / 图标缺失 | 主题目录不完整或路径不对。确认 `<根目录>\scripts\common.js` 与 `<根目录>\images\play.png` 存在；可用 `MonoLite.RootPath` 显式指定根目录；查看 `resolveMonoLiteRoot()` 的候选顺序（3.4 节）。 |
| `lyrics` 页只显示「ESLyric (x64) 面板待挂载」 | 未安装 `foo_uie_eslyric` 或未在 JSplitter 中添加名为 `ESLyric` 的子面板（3.6 节）。 |
| 侧栏只有占位按钮/简易列表 | 未添加 `Quick Search Toolbar` / `Playlist switcher` 子面板，属正常回退；按 3.6 节添加即可。 |
| 子面板位置错乱/不显示 | 确认面板名称在 `childAliases` 别名表内（3.6 节）；然后点设置菜单 `Re-sync JSplitter Child Panels`，或切一次标签触发 `syncChildPanels()`。 |
| 窗口没有标题栏 / 不能缩放 / 太小 | `foo_ui_wizard` 持久化了无边框设置。点设置菜单 `Restore Native Title Bar && Resizing` 或 `Window Diagnostics` 查看状态；或手动在 `Preferences → UI Wizard` 把 Frame style 设为 Default、取消 Minimum/Maximum size。 |
| 启动报 `Error reading configuration file (Corrupted configuration file)` | 手工改过 `foo_ui_columns.dll.cfg` / `foo_run.dll.cfg` 等带校验的配置文件。请还原备份；之后只通过界面修改，并正常退出 foobar 让其写回。 |
| Biography 显示 `error 33` / 无内容 | Last.fm 要求 Pro API Key；改用 Wikipedia 来源、填入自己的 Key，或切换为「仅本地缓存」。 |
| 修改缩放后界面异常/崩溃 | 使用顶栏设置菜单切换缩放，不要手改配置；若某版本出现异常，可切回 `Auto` 或 `200%` 并重启。当前版本已修复 225%/250% 滚动条圆角崩溃。 |
| 切换到 cover 出现黑屏 | 已通过预缩放层缓存 + 切换前 `CoverView.prepare()` + 启动预热消除；若仍出现，检查 `images\cd_cover\` 资源是否完整、封面图是否过大。 |
| Tracklist 右键没有 `Run service` | 未安装 `foo_run` 或未在 `Preferences → Tools → Run services` 配置服务；该项由 foobar 原生上下文菜单提供，主题只做转发。 |

---

## 八、构建与开发（tools）

贴图可完全由脚本重建（Python + Pillow + numpy，固定随机种子可复现）：

```powershell
python tools/build_hd_assets.py        # 4x AI 超分基础贴图（RGBA 双通道）
python tools/build_tab_buttons.py      # 顶栏 5 个标签按钮（15 张 256×96，三态）
python tools/build_control_icons.py    # 底栏/侧栏/菜单 20 张矢量图标
```

输出直接覆盖 `images/`。

修改脚本后的部署流程建议：

1. `node --check scripts/<file>.js` 做语法检查；
2. 备份 profile 的 `mono_lite_HD\scripts\`；
3. 正常关闭 foobar2000（确保配置写回）；
4. 将工作区 `scripts\` 复制到 `%APPDATA%\foobar2000-v2\mono_lite_HD\scripts\` 并 `diff` 核对一致；
5. 启动 foobar2000 验证界面无报错弹窗、各标签功能正常。
