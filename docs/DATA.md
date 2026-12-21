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
