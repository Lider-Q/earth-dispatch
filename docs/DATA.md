# 数据契约 v1

采集后生成 UTF-8 JSON；根对象包含 `schema_version: 1`、`mode`（live/demo/sample）、`generated_at`、
`sources`（各源状态）和 `events`。所有时间是带时区的 ISO 8601；未知写 null，不以采集时间冒充发生时间。
`generated_at` 表示这份快照生成/检查时间，各源 `last_success_at` 表示真正成功读取的时间。
事件分别记录 `occurred_at`、`published_at`、`updated_at`、`first_seen_at`，源链接独立保留。

事件含 `id`、`title`、`summary`、`category`、`location`、`reports`，
以及地震事件可选的数字 `magnitude`。地点精度 `point` / `area` / `country` / `unknown`：
point 表示来源提供的点坐标或经运营者明确补标；area 不把范围和轨迹转成点；country 不标首都；
unknown 仍在列表，永不添加虚构坐标。标准顺序为经度 lon、纬度 lat。
来源状态 `ok` 或 `error`，陈旧状态由客户端根据最后成功时间推导。
文章源 ID 和 URL 指向信息来源，不表明多份独立证据，不拷贝全稿或配图。

数据源、地名和几何不代表国界或政治立场。仅供公开资讯探索，不用于紧急决策。

## 人审定位与事件合并

默认有坐标的 USGS 及有唯一原始观测点的 EONET 记录可以上图。RSS/Atom 保存标题和链接，**不**把文章提到的地名当成事发地，也**不**自动抄摘要或正文。准确坐标、国家以及跨稿件合并只能在证据充分后明示：

```json
{
  "reviews": {
    "https://news.example.org/a": {
      "group": "sample-event-2026-12-19",
      "occurred_at": "2026-12-19T11:00:00Z",
      "summary": "编辑者核对的描述",
      "location": {"precision": "country", "country": "NZ", "label": "新西兰"}
    },
    "https://news.example.org/b": {
      "group": "sample-event-2026-12-19"
    }
  }
}
```

reviews 的 key 是规范化 URL；采集时会删 `utm_*`、`gclid`、`fbclid`。地点需人审，`point` 另提供合法 `lon`、`lat`；不同稿件若对同一精度的坐标或国家冲突，聚合时降为「待复核」。默认基础底图**不**画行政边界，国家级记录只在列表显示。分组名称由站点运营者维护，不将转载当作独立确认。

`group` 必须是非空字符串。合并时会去掉首尾空白并合并连续空白，使用完整名称区分事件。此前超过 100 个字符的名称会被截断，升级后这些分组的事件链接会变更。取消分组时请移除该字段。

`country` 使用两个英文字母，大小写均可。点位可省略国家代码。若同组稿件明确给出了不同的国家代码，即使一条是点位、另一条只有国家，也只在列表显示并标记为待复核。

## NASA EONET 观测口径

- 使用 [EONET v3 官方端点](https://eonet.gsfc.nasa.gov/docs/v3)。NASA 指出事件时空范围往往是估算，见[服务定位](https://eonet.gsfc.nasa.gov/what-is-eonet)。本项目不承诺事件全量或预警延迟。
- 以 `eonet:<原始ID>` 保持一事件一卡；保留 NASA 记录链接及提供的上游链接。最近观测属性 `observed_at` 用于排序，界面只显示 UTC 日期；`occurred_at` 与 `published_at` 无可靠证据仍为空。`closed_at` 是来源标记关闭的日期，不等同事件结束。
- 每条新记录或检测到数据变化会写 `last_changed_at`（本站时间，不是来源修订时间）；相同记录或 304 不会刷新事件更新日期。来源面板另显示抓取结果与最近成功时间。
- 最新观测若是多点、范围或轨迹，只列事件和来源，不计算中心点。源数据中计划烧除与自然野火不混称。记录不含来源正文、媒体素材或许可证不明确的派生材料。

## 数据权属与视图

- 演示事件是合成数据，没有外部新闻链接；演示模式使用固定参考时间，不显示为正在发生的新闻。
- 地表影像：NASA Earth Observatory / NASA Goddard Space Flight Center，[Blue Marble: Next Generation with Topography](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/)，2004 年 9 月全球 [5400 × 2700 JPEG](https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography/september/world.topo.200409.3x5400x2700.jpg)。素材原封保留；启动小图是对应的 1152 × 576 WebP 缩略图（可用 Pillow 和 `python -m tooling.globe_overview` 从同一个文件重建），仅用于第一帧，随后仍换回完整原图。原图 SHA-256：`5f5d16b1c12c7e2e5efc236ed02ce2212c7f9c90d2cbdaafd9d470dd875b6d09`。绘制时施加正射投影、模拟光照和大气晕；非实时卫星观测，不表示当下昼夜和天气。按 [NASA 影像使用说明](https://www.nasa.gov/nasa-brand-center/images-and-media/)署名，不使用 NASA 标识，不表示 NASA 背书；底图不适用代码的 MIT 许可。
- 高倍底图同源同月：[NASA 21600 × 10800 全球 JPEG](https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography/september/world.topo.200409.3x21600x10800.jpg)，SHA-256 `d38f6099976e9ce91d45cfc3a48a24a78ef2a8deb4c0242b75a0b884b76d45fa`。保留原经纬网格和分辨率，不用人工锐化/AI；`python -m tooling.split_globe <原图>` 将其裁为 20 × 10 的 WebP 格网（原图不打包，每片有效区 1080 × 1080，四边含源图周围 8 像素；经度循环、纬度钳位）。PNG/WebP/JPEG 转码均不能补出更小的真实观测尺度。可以用同一个许可证与署名口径再分发。
- 超高倍 Sentinel-2，仅使用 [EOX 的 2016–17 Sentinel-2 cloudless，CC BY 4.0](https://eox.at/2017/08/sentinel-2-global-cloudless-mosaic/)，不接 2018 以后的非商业图层。署名： [Sentinel-2 cloudless](https://s2maps.eu/) by [EOX IT Services GmbH](https://eox.at/) (Contains modified Copernicus Sentinel data 2016 & 2017)。影像许可独立于项目 MIT。
  - 无锡离线样例是 EOX WMS 的一个区域渲染画面（WMS 1.1.1 / EPSG:4326 / LAYERS=s2cloudless / 西南东北 bbox 119.5,30.7,121.4,32.4 / WIDTH=2048, HEIGHT=1792）。保存在 site/assets/regional/wuxi-s2-2016.jpg、随 HTML 内置，不是全球数据库。原响应 SHA-256 073fda23a058dc08cb98723a651e226a2e3fe924df24268b52d52a2d14ef5408。球面渲染再投影、调光及边缘渐变，仅为浏览。
  - 可选在线层用 EOX 公布的 s2cloudless/default/WGS84/9/{row}/{col}.jpg（每片 256×256；1024 列、512 行；经度循环、纬度钳位）。赤道约 153 m/像素，不等于卫星传感器标称分辨率。停稳再加载，最多同时 2 请求，间隔至少 340 毫秒，每次打开上限 75 次；连续 4 个失败后停发，切走/取消可中止正在加载的瓦片，遇 429 或 503 退避。不批量下载在线瓦片、不作永久在线影像缓存；遥感服务为历史拼图、有缺图风险，不提供 SLA。详见 EOX [流量与署名 FAQ](https://cloudless.eox.at/documentation/faq)。
- 可分发的独立太湖区域样例（没有用 EOX 在线图层）：Contains modified Copernicus Sentinel data 2025。2025-09-16 Sentinel‑2A L2A，Earth Search 场景 S2A_51RTQ_20250916_0_L2A 场景云量 0.0428%。使用 [公开原始 TCI Cloud-Optimized GeoTIFF](https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/51/R/TQ/2025/9/S2A_51RTQ_20250916_0_L2A/TCI.tif)，[AWS 数据登记](https://registry.opendata.aws/sentinel-2-l2a-cogs/)及 [Copernicus Sentinel Data Licence](https://cds.climate.copernicus.eu/licences/ec-sentinel)（允许再现、分发和改编，改编保留署名）。原 TCI UTM 51N 10m，使用 GDAL/Rasterio 平均重采样至 WGS84；边界为东经 120.02–120.80°、北纬 30.74–31.46°，1536 × 1536、JPEG quality=86（约 48 × 52m 输出采样，不是传感器原始像素）。实际裁幅非空 100%，未逐像素做云质检。应用格式区域包位于 site/assets/regional/taihu-sentinel.earth-region.json，含来源日期、许可、署名、边界及影像和元数据摘要。代码采用 MIT，影像依上游许可。
- 用户自制的离线包仅取浏览器里手动选择的有权使用的本地等经纬 JPEG，不会向任何服务上传影像；不会从免费的 EOX 端点抓取或批量打包。在线瓦片继续按原规则仅供小量按需浏览。导入不是联网验证地理或法律声明，影像许可由来源决定。
- USGS 来源：[GeoJSON Summary Feed](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php)。`tests/fixtures/usgs-significant-capture.json` 是一次公开官方源响应，`site/data/sample.json` 是其规范化静态样本，两者不参与周期更新。记录卡点击可以查看 USGS 原始数据。
- RSS/Atom 由部署者选择、确认许可、配置最终 URL。源码不抓页面内容、不下载正文/图片、不囤来源原始馈送。站点默认未启用示例 RSS。

- EONET 历史原件和抓取信息分别在 `tests/fixtures/eonet-capture.json` 与配套 provenance 文件。重建命令：`python -m tooling.real_sample`。
- Atom 作者只取姓名，依次查找条目、条目来源和订阅源的作者。RSS 优先使用 `dc:creator`。署名含 `@` 或 `://` 时省略该署名，避免把邮箱或个人主页当作姓名。下一次采集会同时清理本地缓存中这类旧署名，即使来源未更新或暂时离线。已经分发的旧快照不会自动改写。
- Global Voices 可选 RSS 默认关闭。若部署者启用，仅索引标题、作者、时间和原文链接，不自动定位、转载、翻译或保存媒体。其授权条款见[官方转载指南](https://globalvoices.org/about/global-voices-attribution-policy/)，第三方权利另计。

## 二维街道底图（OpenFreeMap，主动开关）

- [OpenFreeMap 快速入门](https://openfreemap.org/quick_start/) 与 [服务条款](https://openfreemap.org/tos/) 允许把公共实例嵌入网站和应用，无需账号和密钥。服务不保证可用性。地图内可见署名：OpenFreeMap、© OpenMapTiles、© OpenStreetMap contributors；[OpenStreetMap 数据使用与 ODbL](https://www.openstreetmap.org/copyright)。新闻与地理底图是不同数据。
- 普通网页启动时向 `https://tiles.openfreemap.org` 读取地图描述 TileJSON（不含地图取景坐标）；双击离线文件默认不请求。比例尺接近 100 公里时，当前可见范围的 MVT 瓦片开始作为半透明的道路预览显示；比例尺变为 100 公里后，已取回的真实街道取代对应范围的卫星图。无网络或未加载的范围继续绘制 NASA 底图。开关可完全停止该服务。只渲染实际在视窗中的瓦片，不扫描视窗外区域、不轮询、不采集离线街道包。XYZ / Web Mercator 原生层级最高 14，视觉可放大到 18；不会凭空产生更细的原始数据。采用本地 Canvas 2D；支持时在同一应用的工作线程解析较大的瓦片并预绘制可见的矢量底图。线程只接收已读取的瓦片字节或可见块的几何与绘制参数，不接收网址、取景坐标或凭据。缓存被限制在内存，纯离线入口不加载街道。不联网加载第三方 JS、字体或翻译。平面地图约 85° 有极区限制。比例尺为中心附近地面距离估算，不用于测绘。
- 对方看到 IP 与所请求地图范围，不发送新闻内容、账号、Cookie 或 Referrer。拖动已进入画面的瓦片可提前低优先加载，并发为 1、启动间隔至少 160 ms、每次开启最多 18 次，受总 112 次预算约束。停止后剩余可见瓦片最多 4 个并行。不请求屏幕以外的区域、不做推测性预下载或批量下载。切回三维暂停且中止未完成请求；当前页回到二维可复用内存，关闭图层即清空，不落盘，也不导出离线包。失败后保留原来的取景和事件，回退 NASA 离线卫星底图；道路/建筑覆盖取决于 OpenStreetMap。

### 离线城市搜索

[**Natural Earth 1:10m Populated Places 5.1.2**](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-populated-places/) 根据 [公开领域使用条款](https://www.naturalearthdata.com/about/terms-of-use/) 派生本索引。在 7,342 条源记录中选择 scalerank ≤ 5 或源数据 POP_MAX ≥ 275,000 的点（**1,989 个**）；仅保存源城市中心坐标、消歧用地区标签和源中现成名称。它不是全面的地址库，也不声明行政边界。页面输入整程本地处理；开启街道图后地图定位会照常请求对应视窗的瓦片，但搜索文本本身仍不发送给第三方。

维护：`python -m tooling.place_index <公开数据 ZIP>` 生成 `site/place-data.mjs`，源地址及 ZIP SHA-256 记录在文件开头。没有把源 ZIP、街道数据或 Google 地图资源打包进项目。

二维首帧可直接从已解码 NASA 原图采样；小型 2048×2048 Web Mercator WebP 会低优先级并行解码，之后复用。该图来自同一 Blue Marble JPEG，并非新的卫星影像。维护时可用 `python -m tooling.flat_texture`（需 Pillow）重新生成。
