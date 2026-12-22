# 部署与更新

## 不联网看样例

ZIP 解压后直接打开 `Preview.html` 就能离线使用；想自动准备街道图，打开同目录 `Open-Online.html`。这两个入口都不需要 Python，也不启动本地服务器。要用本地 HTTP 预览或采集模式，Windows 双击 `Start-Earth.cmd`（预览，不启动新闻采集），或用 Python 3.10+ 在项目根目录运行：

```sh
python -m tooling.serve
```

打开命令行显示的回环地址。浏览器只请求本地文件。预览服务器只监听 `127.0.0.1`，不会自动对外开放。若不需采集，还可以用任意静态 Web 服务托管 `site/`。由于浏览器文件模式限制，不能双击 `site/index.html` 来载入 JS 模块。

## 本地/自托管采集

```sh
python -m tooling.collect --strict
python -m tooling.serve
```

等当前采集完成后，在网页切「采集快照」。带 `--strict` 时退出码 2 表明至少一个来源获取失败；只要配置本身有效，仍写入当前状态，并保留缓存窗口内上次有效的来源记录。退出码 1 表示程序无法安全产出快照。预览同时开启自动采集可用 `python -m tooling.serve --live --minutes 15`；关闭进程就停止。长期运行请用自己的定时器，确保同一目录不并发采集。

`site/data/live.json` 是部署端读取的产物；`.state/sources.json` 是上次成功请求和滚动窗口的本地状态。两者默认不入 Git。页面一分钟重读文件，不等于每分钟请求上游。源读取状态走「数据来源和更新状态」，检查时间、最后获取成功、上游数据时间分开显示。

在 `sources.json` 中启用或增加允许再发布所需标题/链接元数据的 RSS/Atom。只支持运营者配置的 HTTPS 最终地址，不跟随跳转；如果看到 HTTP 301/302，请查清发布者的规范地址再改配置。源码没有运行时 AI Key，也没有对公众开放的任意网址抓取服务。确有坐标证据、确需合并报道时，再显式写 `reviews`，详见 [DATA.md](DATA.md)。

## GitHub Pages（仅静态演示）

公开站点只提供「演示」和「实源静态档案」。启用 GitHub Actions 作为 Pages 来源后，按需运行 **Publish Earth Dispatch static site**（`.github/workflows/pages.yml`），不会执行采集或创建定时任务。`tooling.pages` 只打包 `site/`，部署工件排除本地 `live.json` 并隐藏运行时采集选项。开源项目若自行维护实时数据，可另选禁用的 `pages.example.yml.disabled` 模板；这与本公开静态站无关。

- [GitHub Pages 官方发布设置](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
- [GitHub Actions 调度说明](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)：调度可能延迟；公开仓库无活动 60 天后，计划任务可能自动停止。缓存是尽力恢复，不是可靠数据库。若要持续更新并保留完整位置历史，选择有持久存储的服务器。
- 免费公开使用前先了解所接入的源与底图许可。测试用 USGS 记录带来源；不要把来源网页图片、原文或不允许再发布的聚合数据打进仓。
