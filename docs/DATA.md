# 数据契约 v1

采集后生成 UTF-8 JSON；根对象包含 `schema_version: 1`、`mode`（live/demo）、`generated_at`、
`sources`（各源状态）和 `events`。所有时间是带时区的 ISO 8601；未知写 null，不以采集时间冒充发生时间。
`generated_at` 表示这份快照生成/检查时间，各源 `last_success_at` 表示真正成功读取的时间。
事件分别记录 `occurred_at`、`published_at`、`updated_at`、`first_seen_at`，源链接独立保留。

事件含 `id`、`title`、`summary`、`category`、`location`、`reports`，
以及地震事件可选的数字 `magnitude`。地点精度 `point` / `country` / `unknown`：
point 必须有可靠坐标或经运营者明确补标；country 只高亮国家形状，不标首都；
unknown 仍在列表，永不添加虚构坐标。标准顺序为经度 lon、纬度 lat。
来源状态 `ok` 或 `error`，陈旧状态由客户端根据最后成功时间推导。
文章源 ID 和 URL 指向信息来源，不表明多份独立证据，不拷贝全稿或配图。

数据源、地名和几何不代表国界或政治立场。仅供公开资讯探索，不用于紧急决策。

## 人审定位与事件合并

默认有坐标的 USGS 可以上图。RSS/Atom 保存标题和链接，**不**把文章提到的地名当成事发地，也**不**自动抄摘要或正文。准确坐标、国家以及跨稿件合并只能在证据充分后明示：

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

## 数据权属与视图

- 演示事件是合成数据，没有外部新闻链接；演示模式使用固定参考时间，不显示为正在发生的新闻。
- 地表影像：Reto Stöckli，NASA/GSFC，[Blue Marble](https://svs.gsfc.nasa.gov/2915/)（[原始 2048 × 1024 PNG](https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a002900/a002915/bluemarble-2048.png)）。包内转为 JPEG，绘制时施加正射投影、模拟光照和大气晕；非实时卫星观测，不表示当下昼夜和天气。NASA 未参与或背书本项目。
- USGS 来源：[GeoJSON Summary Feed](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php)。`tests/fixtures/usgs-significant-capture.json` 是一次公开官方源响应，`site/data/sample.json` 是其规范化静态样本，两者不参与周期更新。记录卡点击可以查看 USGS 原始数据。
- RSS/Atom 由部署者选择、确认许可、配置最终 URL。源码不抓页面内容、不下载正文/图片、不囤来源原始馈送。站点默认未启用示例 RSS。
