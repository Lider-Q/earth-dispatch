# Verification · Earth Dispatch v1.4.0
## Later worktree verification · portable offline packs (no public release)

- Windows local Chrome and Edge in emulated offline browser contexts: open file preview, open the included Taihu pack at 110×, save the JSON pack, reload the file and import the saved copy. Also created a pack from the licensed local source JPEG. Each of these checks made zero external HTTP(S) requests. Tampering only with the pack's bounding box caused rejection, leaving the previous active imagery unchanged.
- Enabled online detail explicitly, selected Paris, Toronto and Nairobi and used the new 110× shortcut. Both browsers rendered actual EOX responses from each location; QA allowed at most two upstream tile requests per city in each browser. Partial coverage was reported rather than claiming full coverage. Turning off stopped the layer; in a separate denied-response test four consecutive failures triggered the NASA fallback.
- Checked 390px Arabic, attribution and hardware-disabled handling. The approximately 0.95 MB bundled example has 1536 × 1536 output samples, date and Copernicus licence metadata. HTML is approximately 20.13 MB and remains self-contained offline. No cache/export promises beyond manually saved region files, and no physical-phone or global-completeness claim.
- 29 Python and 23 Node tests passed. Preview rebuilt byte-identically. No push, tag change, release or new remote.

## Later worktree verification · 110× satellite detail (no public release)

- Windows Chrome and Edge file previews boot without HTTP(S), support the NASA 11× view, and open Wuxi 110× with zero external requests via the gear. The 110× control image loads all needed 21600 × 10800 NASA tiles; the comparison uses the same GPU raster, DPR, zoom and exact camera (31.52°N, 120.33°E). This is not a claim that the previous UI offered 110×.
- Checked one corresponding Wuxi tile and provider WGS84 capabilities independently. The browser separately switched on the online option, reached 110×, and rendered a real EOX WMTS response. QA capped the network-success run at two passed requests. Forced failures in both browsers fell back to NASA after four consecutive failures; switching off immediately hid online imagery. With WebGL disabled the base mode retained the 3.2× limit and disabled both detail controls.
- Checked 390 × 844 Arabic layout, 14-record Archive, attribution, and antimeridian sampling. No complete global visual coverage, street-level, physical-phone, current-world, or service uptime claim.
- The regional WMS raster uses ~88 × 106 m output sampling near Wuxi instead of ~1.58 × 1.85 km in the NASA source. Online matrix 9 is ~153 m at the equator. Camera magnification and true input sampling were checked independently.

## Later worktree verification · high-zoom offline imagery (no public release)

- Source: same NASA September 2004 global mosaic at 21600 × 10800 instead of 5400 × 2700. Four times the native samples along each map axis, sixteen times the worldwide sample count. Maximum camera scale 11× with hardware WebGL2. Historical regional geography, not street/building imagery.
- Local Windows Chrome and Edge ran the actual `file://` Preview with no HTTP(S) calls. At 1× both had zero decoded detail tiles; at 11× both loaded all needed tiles for the chosen East Asia view. Chrome screenshot A/B at 31°N, 121°E / 11× kept camera, viewport and DPR fixed. Its control used the same renderer and only the base map; it was not the old UI artificially claimed to support 11×.
- Chrome also loaded four tiles at about 2°N / the 180° meridian. A 25-move scripted drag crossed to 176°E and all four needed tiles were ready. All 380 horizontal/vertical tile overlaps were checked against their adjacent decoded WebP tiles, including longitude wrapping. Largest per-channel overlap mean error: 3.561 on a 0–255 scale; compression is lossy, not pixel-identical.
- The detail atlas holds at most 12 resident 1096 × 1096 RGBA layers (~55 MiB GPU) and three pending decodes. Its full allocation is deferred until high zoom, as is all tile decoding. In the sampled current startup Chrome's DOMContentLoaded was ~293 ms and terrain ready by ~466 ms; Edge ~266 ms / ~454 ms. Timing depends on warm caches, browser and machine and is not a universal speed claim. The HTML is ~17.65 MB, largely inert tile markup.
- With WebGL disabled, the same page still worked with software Canvas, base texture and 3.2× limit. Preserved 14-item Archive and Arabic direction in local browser tests. No live collection, phone hardware or street-map quality tested. No public release, push or tag change.

## Later worktree verification · sharper globe (no public release)

- Local Windows Chrome 159.0.8154.110 and Edge 158.0.4370.45 loaded the actual `file://` preview. Comparison used the same 1550 × 950 viewport, DPR 1.5, and 26°N / 104°E at 1× and 3.2×. Terrain canvas grew from 953 × 760 to 1555 × 1241. Effective sphere diameter went from 605 to 980 px at 1× and from 940 to 3136 px at 3.2×, including the off-screen part of the zoomed sphere.
- WebGL2 actually used NVIDIA GeForce RTX 4060 Laptop GPU via ANGLE/D3D11 in both browsers. At default zoom, actual canvas draw submissions over 2.5 s went from 20.7 to 32.8/s in Chrome and 20.4 to 32.8/s in Edge. These are short headless test measurements, not a monitor FPS claim or a guarantee on other devices.
- With WebGL explicitly disabled, Chrome used the 4096 × 2048 Canvas fallback and returned to the high-resolution raster at rest (3158 px effective diameter at maximum zoom); rotation submitted 20.4 draws/s. Both file-mode browsers kept the 14-item Archive, Arabic direction, palette changes, zoom and same geographic center. The pages initiated zero HTTP(S) requests, and the single-file build remained reproducible.
- Matched Windows screenshot crops show visible improvements in the land and coast edges. No physical mobile re-test, live collection, public release, tag change or push.

## v1.4.0 · Appearance settings

- 29 Python and 18 Node tests passed. Appearance cases cover persistence/recovery on invalid storage, reset without removing filters, previously packaged data flows, speed multipliers, independent pan interpolation and reduced-motion precedence. Accent and muted text contrast exceed 4.5:1 on themed surfaces for all presets and 64 extreme custom color pairs. This is not a comprehensive accessibility audit.
- The self-contained HTML was staged in Chrome. Switching to Ember changed computed CSS colors immediately, while the terrain remained loaded. Coordinates changed at 4×; switching Off froze them. Custom accent/background and Off persisted across reload; defaults restored original deep blue and 1×. Archive still showed 14 records.
- The open settings panel fit a 390 × 844 framed view (375 CSS pixels after the scrollbar) in all 11 languages without horizontal overflow, including Arabic right-to-left layout. Tested in desktop Chromium, not on physical mobile devices. No live data recollection or public deployment took place.

## v1.3.0 · Language support

- 29 Python tests and 15 Node tests passed, including language switching, storage fallback, demo content and preservation of original source material.
- Chrome desktop: verified the self-contained preview via local staging, English first visit, switching to Simplified Chinese, saved preference after reload, and Arabic right-to-left layout. Globe orientation stays geographic.
- A 390 × 844 framed viewport (375 CSS pixels after the scrollbar) rendered all 11 locales without horizontal page overflow. This was a desktop browser check, not a physical phone or a test of every browser's file storage permissions.
- No change to the source snapshots or feed selection. No live collection or public deployment was performed for this interface release. Earlier source checks follow.


## V1.2.0 · 新来源

- 2026-12-22 06:33 UTC，单次对 NASA EONET 官方 `?limit=12` 请求 HTTP 200，原件 12 条，11 条火情（含计划烧除）和 1 条印度尼西亚 Karangtang 火山观测。原件 SHA-256 `8ce78031ce9dba9f2f4f212bc7b6aad70d04ec454e95d26690fdf9c5a1680ea7`。另一次取到配置端点的 20 条火情。单次探测不代表持续可用。
- 测试机器上的 `tooling.collect --strict` 采集器直连本轮 USGS、EONET 均超时并正确报告错误；没有把这一结果写进发布包。未验证周期稳定性，未实际部署。
- 历史视图由独立原件复建共 14 条（USGS 2、EONET 12），不含合成演示或实时采集数据。真 Chrome 验证 11 条演示与 14 条历史隔离、自然分类选出 12 条，点 Karangtang 后显示来源链接、只展示观测日期并不冒充发生时间。
- 29 条 Python、12 条 Node 测试通过；EONET 覆盖复建、同记录重读、304、新观测、过旧观测、关闭日期、几何从点转范围、坏数据及断网保留。未运行可选自动化浏览器脚本或目标设备测试。
- Global Voices 直读曾返回 HTTP 200，后续生产读取超时，保留为未启用的可选 RSS 配置，不计作运行源。

## V1.1.0 · 历史记录

- Python 标准库 21 项、Node 11 项。新增正反向球面投影、跨日界线、高纬、正反半球、初始选中事件可见性与第一屏交互检查；离线构建检查 JPEG 内嵌及 CSP 哈希。
- 桌面 Chrome 打开单文件预览的本地副本，初始显示东亚、日本近海亮点、11 条演示快讯。点击新西兰快讯后视线移向南半球、停止自动旋转；实际操作放大、拖动和点新加坡标记，并切换 USGS 静态样本查看两条记录。
- Chrome 390 × 844 内嵌窗口（扣除滚动条后可用宽度约 375）核对整颗地球、操作按钮、首条标题和新闻区纵向排列。不是手机真机测试。
- 本次没有发布站点或联机采集。以下为原版存档，原有采集限制仍适用。

## 1.0.0 历史记录

| 测试 | 结果与边界 |
| --- | --- |
| Python 标准库测试 | **21 项通过**：适配、增量合并、相同 ID 修订、旧版本不覆盖、RSS 实体声明拒绝、一次故障保留上次成功结果、原子快照与离线构建。 |
| Node 测试 | **9 项通过**：地图投影、聚合/筛选、CSV、实际前端模块在 DOM 契约桩中执行，验证切换、搜索、点地图、过期、刷新失败保留与单文件离线启动。DOM 测试不计算实际像素布局。 |
| 独立 Chrome 桌面观测 | V0.12 同一前端在约 1348 px 视口打开：地图与列表双栏、缩放控件、事件卡可见；科技筛选 2/2 且两个地图点；切换 USGS 静态快照后两条记录可见，北海道点打开对应官方来源，重读仍 2/2。 |
| 独立 Chrome 移动宽度观测 | V0.12 使用 390×844 iframe，实际内容宽 clientWidth = scrollWidth = 375 px；地图标题在列表标题之前，证实纵向重排。科技 2/2，点击浮标事件的地图点后可见对应详情。**不等同于 iOS / Android 真机验收。** |
| 冻结实源样本 | 独立云浏览器读 USGS significant_week 官方端点，JSON 含 us7000u7bn、us7000u727 两条记录；把抓取快照经同一适配器转换，核对坐标、发生时间、原始 USGS 链接。Chrome 也打开了这一静态快照。 |
| 干净目录 | 以交付 ZIP 解压，在独立临时目录运行 Python/Node 测试、重建离线预览、从回环服务器读静态资源并核对两份样本；Git bundle 可以离线克隆。 |

实源保存原件 SHA-256：`009389bfd10e64a50d3ca02fc87a449f8439f17b33abcd74b9dec827663c4717`。来源：[USGS significant_week](https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_week.geojson)。包内起到固定样本作用，不代表当前最新消息。

## 未实测或未完成

- 云机命令行对 USGS 的实际 HTTPS 拉取超时；`python -m tooling.collect --strict` 返回 **2** 并写明来源不可用。本次未验证该云环境直接联网的周期采集，也未观察真实新事件自然进入站点。两批增量、网络失败和留存为**合成测试**；已有官方记录是**真实数据的静态快照**。
- 独立真实 Chrome 预览用于双栏/窄屏和数据点击，不是公开部署；后续筛选复位和链接修复由 DOM 测试覆盖。
- 未在目标用户电脑、Safari/iOS 真机或 Android 真机测试。Chromium Playwright 脚本可复用，但执行本地 runner 的云机缺 Chromium 主二进制，未把这条脚本计入已通过测试。
- RSS/Atom 适配已用合成馈送验证；未部署其他实际新闻源。全球完整新闻收录、AI 自动定位、自动跨语言核同一事件不在本版。
- 没有创建/公开 GitHub 仓库，也未实际运行 GitHub Actions 发布模板。

## 复测

```sh
python -m unittest discover -s tests -v
node --test tests/core.test.mjs tests/app.integration.mjs
python -m tooling.offline
python -m tooling.serve
```

浏览器自动回归见 README 与 `tooling/browser-check.cjs`。实时链路请在能访问 USGS 的设备先跑 `python -m tooling.collect --strict`，接着开 `python -m tooling.serve` 切「采集快照」。未找到新记录时不要宣称增量已自然发生。

## v1.5.0：首次滚轮与二维街道图

- Windows 实机 Chrome、Edge 以 `file://` 打开同一份 `Preview.html`，保持默认自转时，未点击/未聚焦地球，首个向上滚轮即暂停自转并从 1× 到约 1.15×。反向恢复，地球外滚轮仍滚动网页。以事件标记位置测，滚轮缩放后锚点偏移分别约 0.114、0.095 CSS px；接近球边或两极无精确可行姿态时取近似。
- Chrome 模拟 390px 双指触控：实际浏览器处理指针序列，3D 与 2D 均可双指缩放，双指松开后退出拖动态；2D 保留键盘平移。此测试不是 iOS/Android 实机。
- 默认 3D 和离线 2D 在双浏览器均无外网请求。切换为 2D 后主动开启街道图，在巴黎 `z≈14.35` 两款浏览器均实取 16/16 条 OpenFreeMap 矢量瓦片并可见真实道路、地名与数据许可署名；演示事件仍明确标注为虚构。滚轮、拖动、切回 3D 保留位置与选中行。Edge 390px RTL 且关闭 WebGL，模拟网络故障后仍保留原取景与 NASA 底图，无横向溢出。
- Chrome 与 Edge 离线重复打开太湖 110× 区域包，保存、重开导入、自建包回归通过，损坏包不会替换现有图层。街道来源最高级为 z14，视觉可继续放大但不宣称增加采样分辨率。当轮只做本地测试，无真实手机的性能结论。
- Node 29 项（手势、投影、本地文件引导、语言和模式、限界瓦片解析等）、Python 29 项（含 CSP 和可重建离线预览）通过。

## v1.5.0：地图优先布局

- 改前 Git 快照 `checkpoint/map-experience-7639280`。Windows Chrome、Edge 从 `file://` 在同一位置（巴黎 2.35°E / 48.85°N）和同一地图缩放（约 z14.352）验收。1550 CSS px 的浏览器中，2D 展开为 1550 CSS px，而不是旧版约 1037 px 的左栏。快讯抽屉初始收起，还能从地图事件点打开；筛选、当前选中项以及切回 3D 的经纬位置仍然保留。两款浏览器主动联机后都取得实际街道矢量瓦片 24/24，无外部脚本/字体、无 CSP 异常。
- 启用街道层前无外网请求。离线可搜「无锡」并用键盘选择，歧义「Suzhou」显示江苏 vs 安徽；1,989 城市来自 Natural Earth 公共领域资料，并非实时地址搜索。切事件会清除旧城市定位，避免输入框与地图显示不一致。
- 两款桌面浏览器实测非中心处双击与滚轮缩放，锚点合计漂移小于 0.7 CSS px；短拖拽松手后有衰减位移。Chrome 390px 触控模拟中，3D/2D 双指和 2D 双点通过；双点仅放大一档。Edge 390px RTL、禁 WebGL 及强制街道图失败时无横向溢出，回退离线底图。没有真机触控屏幕或全球道路完整性结论。
- Node 30 + Python 29，离线 Preview 可逐字节重建。Edge 太湖 110× 离线区域例子、保存、重开导入、无效包拒绝及新建包回归通过；3D 无焦点首滚轮回归通过。

## v1.5.0：切换时延、可见瓦片与静态发布

- Windows Chrome / Edge、1550×950 CSS px、DPR 1.5，以双击的 `file://` 构建实测。转换到 2D 不再在点击处理期间重采样全球纹理，冷点击处理时间从约 64–74 ms 降到约 14–19 ms。以第一个可读渲染帧的 rAF 观测计，冷 3D→2D 从约 73–85 ms 到约 68–78 ms，仍受浏览器合成和纹理上传影响；冷 2D→3D 从约 25–47 ms 到约 5–6 ms。暖缓存的同步切换处理多为约 2–5 ms，帧间隔可波动，不等于显示设备呈现时延。
- 真实在线街道图已浏览后切到 3D 停止请求，再切回 2D 首个有效帧约 5–6 ms、复用 12 块；原先切回首帧街道图是 0 块。首次真正联网加载另算，在两台浏览器实测该次测试约 5 秒，依网速和上游而变。
- 本机 Chrome 的可重复线路回放使用明确标记的合成 MVT 测试响应。一次拖动早启动 7 块，7 块成功；强制一块早启失败时其余 6 块仍显示，之后正常队列补齐。逐请求验证 ID 属于当时实际视窗，没有外圈预测请求；最大总并发 4；切到三维或关掉街道图后未新增请求。默认打开页面无需 OpenFreeMap 网络。
- 公开 Pages 工件剔除 `live.json` 且禁用采集模式（包括直接访问 `?mode=live`）。没有定时采集。公开网页只展示明确标注的虚构示例或历史实源数据。

## 本地未发布：连续放大自动接入二维

- 以地球中心约 3.15 km / CSS px 为触发参考，受视窗和渲染上限约束。达阈时用局部地面尺度与同一个屏幕锚点接入 EPSG:3857；极冠超投影覆盖时保留三维。真正的 110× 高清示例和手动返回三维不会自动跳走；此条记录对应当时的单向实现；新的自动返程见下文。持续滚轮或仍按住的双指可直接继续。
- Windows 的 `file://` Chrome 桌面在谷歌式连续滚轮路径中，过渡到 2D 的第一帧约 20 ms，下一滚轮仍加深缩放。Edge 窄屏 RTL、高纬度、减少动态效果场景约 25 ms；Edge 窄屏禁用 WebGL 测试约 20 ms。用浏览器实际滚轮屏幕坐标计算过渡锚点，三组均远小于 0.01 CSS px；这不声称两种投影在整个视窗处处重合。Chrome 390px 触控仿真中，双指连续一段从三维接入二维且不松手可继续从约 z5.23 到 z6.06。
- 当时的离线套件默认无外网请求。两种投影沿用同源 NASA 高清瓦片；二维只在较高放大层级加载本地可见部分。正常动画交接为 150 ms，减少动态效果时无淡出。截图和测速来自浏览器，没有真实手机实测。

## 本地未发布：100 公里比例尺接入真实街道

- 网页首屏自动准备官方 OpenFreeMap TileJSON，仅一个不含取景坐标的描述请求。首屏三维和远景没有瓦片请求。地图仍以 100 CSS px 为比例尺上限，按 1、2、5 选取最宽可放入的整刻度；以实际显示的 100 公里作为切换点，而不是高度或固定 z。先叠加屏内道路预览，并让区域层瓦片跨越切换点复用；已就绪范围显示街道，未就绪范围仍显示 NASA，深度再增加后补可见细节。高纬投影接入会修正中心比例尺，保留指针锚点，不把放大变成比例尺跳大。
- Windows Chrome 1500px / Edge 390px 阿语高纬（约北纬 65°），用真实滚轮从 3D 连续到 100 公里：标准比例尺均为 1000→500→200→100 公里；第一块官方 PBF 在 200 公里且道路层实际可见时由当前视窗排队，全部请求的 XYZ ID 与该帧可见列表一致。Chrome 达到 100 公里（z≈6.33）时实取并显示 6/6 块，Edge（z≈5.05）4/4；平面滚轮锚点误差均小于 0.01 CSS px。没有称首次瓦片对任何网速都能即时到达。
- 网页在关闭开关或记住关闭后不再访问街道端点；空闲瓦片就绪后没有轮询。模拟连接失败，连续缩放仍显示 NASA 底图和对应状态；文件版 `Preview.html` 在同路径下默认零外网请求。浏览器控制台无 JS 或 CSP 未处理错误；不包括 iOS/Android 真机。

## 本地未发布：可双击联网入口与快滚回归

- `Open-Online.html` 是指向同目录单文件的本地入口，浏览器自动打开 `Preview.html?streets=online`，不用 Python、没有本地服务。直接打开 `Preview.html` 的新标签页不连接街道服务；本地两个入口在同一标签页的开关记忆也分开。网页仍使用原站点级偏好。
- 旧本地代码用网页入口快速滚过 200→100 公里，曾实测到 100 公里后约 0.98 秒首块、1.76 秒填满。当时没有停下来等预览。新版在预览可见时允许第一批最多四块同时读取，并对首次完整街道视图做短淡入（减少动态效果时取消）。同样不停顿，直接从本机 `file://.../Open-Online.html` 验证：Chrome 桌面首块约 0.84 秒、6 块约 1.89 秒；Edge 390px 阿语高纬首块约 0.42 秒、4 块约 1.45 秒。读数为跨过 100 公里后等待的一次实测，网络变化可能使整屏更快或更慢。没有假定数据已在视口外缓存，也没有定期刷新。
- 两次连续滚动均在 200 公里已请求实际可见的 PBF。过 100 公里时鼠标下位置没有可感知漂移，能继续缩放；加载期间显示原卫星画面。模拟 OpenFreeMap 断连仍能连续缩到 100 公里；关闭在线入口开关后刷新不再次请求，直接打开另一离线入口也保持零请求。

## 本地未发布：自动二维沿原边界回到三维

- 从自动接入的二维街道图缩出去时，使用进入 100 公里档的同一地面比例边界，不另设明显返程阈值。离开该档、比例尺进入 200 公里时直接回球；继续滚轮可以缩小，反向拉近时又从同一边界落回 100 公里档。比例尺只是展示 1/2/5 刻度，不把 100 公里当作相机高度。未进入街道缩放范围的短程折返及纯离线使用原有区域级交接。主动点二维时不会强制回球。
- 自动返程保持地图原来的屏幕位置与大小，不因侧栏改变视窗。使用同一个经纬点和滚轮/捏合锚点；新投影先绘制，再淡出旧画面，系统减少动态效果时不淡出。很窄或仅软件渲染的窗口，转场只允许必要的显示放大，不额外下载更高画质。向极区拖动但没有缩小时不触发换图。
- 原 Windows Chrome 桌面快/慢滚轮、离线文件，以及 Edge 390 CSS px 阿语高纬（测试起点约 74°N）、强制街道服务失效及软件渲染，均实测连续切换，双向指针误差小于 0.01 CSS px；明确点二维后保持二维。离线文件无外网请求，开启街道但服务故障仍按原比例回球。Chrome 触控仿真中两指不松开可从二维捏回球形并继续缩小；没有物理移动设备实测。

## 本地未发布：启动、旋转与滚轮性能

改前基线 71c8e9c。Windows 实机 Chrome 159、RTX 4060 Laptop / ANGLE Direct3D 11，桌面输出 2560×1440 / 165 Hz、系统 150%，测试视口 1707×960 CSS px / DPR 1.5；另测 390×844 / DPR 2。通过与双击相同的 file:// HTML 入口跑完整链路，没有接管用户当前的浏览器窗口。先打开看默认自转、拖地球、滚轮跨进二维、实际地图平移/缩放、缩回三维。基线与改后分别用新建浏览器上下文；真实网络另行跑，不把网络等待当绘制时延改善。固定回放使用合成密集矢量和固定响应延时，不抓取或落盘任何第三方瓦片。

桌面固定回放前后各 3 次。单位 ms，表中取每次 P50/P95 后的中位数；“长间隔”是整个三次试验 >50 ms 的相机画面更新间隔合计。画面更新时间以相机变化及浏览器 rAF 观测，不是物理屏幕出光；输入采用实际输入事件到相机更新后的下一次 rAF。空闲/等待网络与手势区分计量。

| 阶段 | 画面间隔 P50/P95 旧 → 新 | 长间隔旧 → 新 | 输入 P95 旧 → 新 |
|---|---|---|---|
| 默认自转（含启动后的纹理完善） | 30.3/30.4 → 18.2/18.4 | 1 → 5 | — |
| 拖动地球 | 30.3/30.5 → 30.3/30.4 | 0 → 0 | 11.5 → 10.6 |
| 连续滚入二维 | 30.3/78.7 → 30.3/60.7 | 8 → 6 | 39.7 → 33.0 |
| 二维街道平移 | 18.2/30.4 → 18.2/30.4 | 0 → 0 | 11.8 → 11.8 |
| 二维街道滚轮 | 30.4/42.5 → 30.3/42.5 | 0 → 0 | 24.2 → 24.1 |
| 连续缩回三维 | 36.4/48.6 → 36.4/48.5 | 3 → 3 | 28.7 → 24.0 |

这个桌面样本中，输入绑定标记约 255→198 ms，第一张可用 NASA 地图约 398→258 ms，第一次页面内容绘制 80→92 ms（未改善）。单次最长主线程任务 438→111 ms，但三轮 >50 ms 的长任务数是 6→8：有些工作被拆到启动后，不能说每一帧或每个阶段都更快。分块上传的试验让自转 P95 从 18.4 回落到 42.5 ms，故没有保留这项；交付使用真实小图先亮、异步等待 shader 编译、手势空闲才做原图完整换载。快滚期间不为临时视口申请约 55 MiB 的区域图集，停稳后仍恢复高清。二维缓存原始矢量路径和字宽，完整不透明街道不再重绘被盖住的卫星层；当前样本的平移和缩放 P95 和旧版接近。

390px 固定回放前后各两轮：第一张地图约 659→361 ms，自转画面 P95 30.5→18.4 ms，滚入二维的输入 P95 **22.1→28.9 ms**，这段没有提高。纯离线前后各两轮：第一张地图约 649→262 ms，滚入二维的输入 P95 55.0→49.9 ms，缩回输入 P95 24.8→29.1 ms；四次均为零外网请求。真实联网前后各一轮，均成功接入实际街道；这一轮跨入二维的输入 P95 为 76.7→83.9 ms，缩回为 31.3→24.0 ms，不能据此宣称实网切换更快。

验证截图以相同本机 GPU、取景和曝光，关闭自转后测完整 5400×2700 阶段，前后 2561×1440 RGB 逐像素相同；另验 4096×2048 软件渲染和离线无锡 110×。此轮未在物理 iOS/Android 或其它 Windows GPU 验速。瓦片仍仅随可见区域请求，不能保证任意互联网延迟。

复测跑 `node tooling/performance-check.cjs`（可选 Playwright Core，不是日常应用依赖）；`--offline` 与 `--narrow` 可组合，只有 `--live` 显式使用真实瓦片。可用 EARTH_BROWSER 选浏览器、EARTH_PLAYWRIGHT 指向现成 Playwright Core、EARTH_REPEATS 设重复次数。原始量测 JSON 与版本对照图存入项目中的 `.release/performance/`。

## 本地未发布：继续修正滚轮与首次全清上传

- 以 0895f7a 为基线，在同一实际 Windows Chrome / RTX 4060 会话内交错先后顺序 A/B（工具的 EARTH_BASELINE 指向一份旧版离线文件夹）。固定响应验证渲染，同一个实际联网浏览路径另测；输入延迟仍是浏览器观测，不等于屏幕出光。
- 实机追踪看到的主要工作是：第一次全清 WebGL 上传堵住调用；切换中先写布局再读边界，强制同步重新布局；二维卫星细节每帧分多条重采样；较大实际街道块在主线程解码。交付改成预读共用 CSS 量尺、与下一帧渲染合并、已加载的本地小块只重投影一次、较大可见街道块交给本地 worker。小瓦片/不支持 worker 的环境仍可解码；原在线授权、坐标、100 公里边界与请求限制未换。接近切换时预分配大型隐藏画布的试验更卡，已移除。
- 原图按非阻塞 GPU 同步点验收：先用独立 ImageBitmap 准备，旧底图保持显示；新的 GPU 纹理确认就绪且没有输入冲突才切换。两轮交错跟踪的 5400×2700 上传调用从 162.7、108.6 ms 降到 39.2、46.1 ms，不是把旧单次上传拆成更多长任务；不支持该路径时仍恢复完整原图。

最终以开启 worker 的版本重跑：同一浏览器先旧后新再新后旧，实网桌面和固定瓦片窄屏各两对。以下数据单位为 ms，P95 是每次浏览器实测的第 95 百分位后取两次中位数；帧间隔仅统计实际地图画面变化。

| 项目 | 桌面实网：旧→新 | 390px 固定街道数据：旧→新 |
|---|---:|---:|
| 第一次浏览器绘制首屏 | 658→140 | 464→142 |
| 首张可见卫星底图 | 425→418 | 581→370 |
| 自转画面间隔 P95 | 127→18 | 19→18 |
| 转入二维画面间隔 P95（大于 50 ms 的间隔总数） | 133→49（4→2） | 61→55（3→5） |
| 转入二维期间由滚轮到观察到地图绘制的 P95 | 71→78 | 36→23 |
| 平面连续平移输入 P95 | 12→12 | 11→12 |
| 平面连续缩放输入 P95 | 25→26 | 25→27 |
| 返回三维画面间隔 P95 | 55→49 | 49→49 |

桌面真实街道放大仍可出现约 78 ms 的尾部输入等待，窄屏也未消除所有长帧。两次实网结果不推广为提速保证；不存在普遍减少网络瓦片等待的结论。两种观测均读到 worker 与 GPU fence 已启用；离线原入口无网络请求。完整上传后同镜头 RGB 截图逐像素相同。原路径 Chrome 离线和 Edge 窄屏高纬/失网/软件渲染维持原可逆边界和光标锚点。实验的 JSON、截图留在本地 .release/performance；A/B 只测脚本流程，无 iOS/Android 实机数据。

## 本地交互候选：绘制、滚轮和真实首屏

以提交 49c0c26 为对照，同一台 RTX 4060 Laptop / Windows / Chrome 159，桌面 1707×960 CSS px、DPR 1.5，窄屏 390×844。先旧后新、下一对反过来，每种浏览路径各三对。不能把部分达标或一次偶然的低尾延迟当作全流程都减半。

- 在 GPU 上按 384 行分段上传完整的 5400×2700 底图，空档之间可处理手势。单轮最慢 WebGL 同步调用在两对客户端观测中从 51–58 ms 降至 13–19 ms。最终分辨率不变；相同朝向中央 125×170 像素区域与旧高清图坐标逐像素一致。外围星点组织、工具背景经调整，不宣称整个截图逐像素相同。
- 首屏尚未启动交互画布时，先显示根据配套 NASA 影像、本初相机朝向生成的真正地球画面；普通照片层不阻挡鼠标。Element Timing 三对中位数：首次看见地球约 434→132 ms；仍能拖拽的活地图就绪约 434→381 ms，控件标记约 287→268 ms。后两项不算 50%。
- 3D 采用实际显示时钟和帧预算，只在球体边界内着色；移动时复用可安全变换的光晕。2D 光栅缓存可覆盖最大可见集；旧的 24 槽小于最多 32 个可见块。需要新样式时的大块绘制也可交给本地 OffscreenCanvas 工作线程。短暂用已显示的真实图层过渡，稳定后恢复对应缩放的样式，不新增瓦片请求。
- 在支持浏览器，滚轮不再同步取消浏览器滚动；仅地图命中的区域用原生滚动边界吸收滚动，页面其他区域及系统浏览器缩放维持原样。实测不点击即可第一次缩放；内侧纵向滚轮页面位置为 0，外侧仍可滚网页；同一新闻点屏幕锚误差约 0.11 CSS px。切换后仍在滚动会较快释放旧画面，但不直接硬切；减少动态效果依然不做淡入。

典型三对的交互测量如下；首帧素材另独立测量。长间隔数是这三对的总数，不含等待公网瓦片的静置阶段。P95 是每次实测第 95 百分位后取三次中位数。

| 指标 | 桌面固定瓦片旧→新 | 390px 固定瓦片旧→新 | 桌面实网旧→新 |
|---|---:|---:|---:|
| 自转画面间隔 P95（ms） | 18.4→6.2 | 18.7→6.2 | 18.4→6.2 |
| 切入二维时大于 50ms 的间隔数 | 7→3 | 8→3 | 5→4 |
| 切入二维滚轮到画面的 P95（ms） | 97.8→80.1 | 19.1→20.8 | 79.5→81.7 |
| 二维连续缩放画面间隔 P95（ms） | 48.6→36.4 | 48.6→48.5 | 48.5→36.6 |
| 回球时大于 50ms 的间隔数 | 3→3 | 4→0 | 1→1 |

Chrome 探针观察到少数慢滚轮约 90–130 ms 是事件进入 JS 监听器前的排队；实际切换有约 1 ms 的 handler 和后续绘制，不把事件排队换算成已消除。纯离线 Chrome 零请求；Windows Edge 模拟 390px、74°N、失网、软件渲染均通过，Chrome 触摸模拟及无 WebGL 4096×2048、无锡 110× 通过。未测移动设备实机，不保证服务响应速度。本地原始数据位于 .release/performance，包括 speed-gate-native*.json、painted-bootstrap.json 和 upload-speed-gate.json。

## v1.6.0：完成首开控件和进二维滚轮的性能门槛

沿用冻结的 49c0c26 文件作基线，不替换为较老发行版。Windows RTX 4060 Laptop、Chrome 159、1707×960 CSS px / DPR 1.5；新的独立浏览器上下文按旧→新、新→旧交错，均使用相同文件入口和输入步骤。实网用 Open-Online.html；离线首开用 Preview.html。首开控件指标仍是浏览器观测地图成为可聚焦、输入监听器已经绑定的时刻，不是高速静态首图，也不是网站所有功能完整加载。滚轮指标仍使用原自动测试的事件时间戳至地图更新后的下一次绘制机会，按单次 P95 后取三次中位数。

| 指标 | 冻结旧版 | 新版 | 降幅 |
|---|---:|---:|---:|
| 离线首开控件（5 对中位数） | 280.5 ms | 46.2 ms | 83.5% |
| 联网入口首开控件（3 对中位数） | 319.4 ms | 51.2 ms | 84.0% |
| 联网进入二维时滚轮到画面的 P95（3 对） | 80.2 ms | 39.7 ms | 50.5% |

实网滚轮原值为 115.6 / 80.2 / 75.5 ms，新值 39.7 / 33.4 / 39.7 ms。真实开场地球仍约 136–140 ms 可见；可拖动的卫星底图及完整新闻列表稍后到达。入二维的画面间隔 P95 在同一轮为 42.5→36.3 ms，不计作 50%。这些数字是这台电脑上指定路径的样本，不承诺所有浏览器、移动真机、每单帧或地图服务响应都减半。

浏览器 Trace 定位到初入二维的首屏有约 27–29 ms 的 WebP/YUV 解码被留到合成提交，另有字体等绘制开销。新版工作线程预转换正射影像，分块并复用对应像素；只在后台预备本地底图和已需显示的像素，不用新增地图请求。首个平面帧优先提交真实投影，下一帧补绘非必需地名及细节。离线内嵌脚本可以在大尺寸图片数据解析完成前为地图绑定真实输入，绑好后才暴露键盘焦点；延迟的区域资源等待自己的内嵌字节到达，不会意外去找外部文件。浏览器 CSS 合成、文件尾解析和公网服务仍各有等待。

原始结果本地保存为 .release/performance/release-gate-v160*.json 和 final-controls-paired.json；诊断 Chrome trace 仅在本地，不包含在发布 ZIP。性能数字与功能回归分开，避免只看帧时间。

逐段复核（同入口、相同输入；保留常速和按固定节拍额外补证）：

- 自转：桌面实网画面间隔 P95 从 18.4 到 6.2 ms（66.3%）；拉窗、驱动调度、首次冷解码仍可能产生个别慢帧。3D 拖拽交互 P95 从 11.9 到 11.3 ms，为接近原基线的普通交互，不用它声称减半。
- 冷 GPU 贴图：单轮最慢 WebGL 同步操作约 51–58 → 13–19 ms，两个交错对照。可见全精度交互图在上述实网三对的中位数约 428→328 ms，不把整段加载称为减半。
- 2D 稳态：补录两对实网工作区，拖动输入到绘制机会 P95 旧 12.3–12.9、新 11.4–11.6 ms；缩放 P95 旧 23.9–29.5、新 23.8–24.1 ms。唯一新版 54.5 ms 拖动画面空档中，新输入在下次更新前 9.6 ms 才分发；两次新版没有已分发输入持续等待 ≥50 ms，也没有浏览器长帧阻塞时间。390px 定节拍补测两对，拖动/缩放均未出现 >50 ms 画面间隔。普通拖动/缩放不宣称提速一半；诊断探针仍可能受到合成和输入注入排程影响。
- 2D 回 3D：桌面实网原手势同轮 P95 29.4→30.3 ms，不宣称更快；额外两个配对检查的新版峰值为 22.6/47.8 ms，超过 50 ms 的唯一画面间隔内，已分发到网页的输入约 30.9 ms 后呈现下一拍。390px 原手势三对的 >50 ms 画面间隔从 3 次降至 0；无再现的 ≥50 ms 已分发输入阻塞。正反都保留同一 100 km 边界，手动 2D 和 110× 例外保持。
- 真实道路联网独立验证：Windows 从 Open-Online.html 打开，首个实际可见街道瓦片在 200 km 过渡视区就发出，不等待按键。一个同入口 100 km 切换后到首个可用 OpenFreeMap 瓦片约 1.1 s，6 个当时可见瓦片就绪约 5.7 s（单次实网，不作普遍承诺）；等待期间可以在 NASA 卫星底图上继续操作。失网回退，纯离线 Preview.html 零外网请求。无后台整图预取，也不按时重复请求静态街道。
- 首次已显示画面上的滚轮另实测三对（提前安装被动监听，用 Chrome CDP 发送一次滚轮，不聚焦、不点击）：事件时间戳到下一绘制机会的中位数约 207→38 ms，包含浏览器分发队列，三次新版的事件分发至下一帧分别约 5.8 / 5.1 / 6.3 ms，保持页面不滚动。脚本发事件所需的准备时间不算在这项里。
- Chrome 正式包版本验证：硬件 WebGL2 的 5400×2700、无 WebGL 的 4096×2048、窄屏模拟双指连续切换、110× 无锡包导出重开／导入及损坏包拒绝均通过；Edge 模拟 390px、74°N、断网、软件渲染时也通过正反切换。模块化页面实际使用工作线程且无 CSP 报错。没有 iOS/Android 实机性能结论。
