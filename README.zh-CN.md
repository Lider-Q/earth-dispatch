# 地球快讯 · Earth Dispatch

[English](README.md) · 首次默认英文。在顶部点 **English → 简体中文**。另支持繁體中文、西班牙语、法语、德语、葡萄牙语、阿拉伯语、日语、韩语、印地语。切换不清空搜索、筛选、排序、选中事件或缩放。浏览器允许时会保存偏好；部分浏览器限制本地文件存储。演示内容和界面都有 11 种语言，真实来源标题、作者、网址保留原文，不联网翻译。

**看见世界各地发生的事，再点回原始来源。** 一个可 fork 的轻量事件地图：静态前端 + 无第三方依赖的 Python 采集器，不用账号、付费地图或 AI API。由部署者决定接哪些公开来源。它不是全球新闻供应商或紧急预警系统。

## 在地球上读快讯

拖动地球看另一面，用 ＋／－ 放大缩小，或选中地球后按方向键。点右侧一条快讯，地球会停下并转向事发地；点亮点也能反查列表。带数字的亮点会展开相邻事件。手机首屏先显示地球，点「查看详情」看时间、精度与原文。国家、范围和未知位置只出现在列表；NASA EONET 点表示来源提供的近似观测位置，不是精确事发点。

地球使用离线的 5400 × 2700 NASA 底图，支持时自动使用 WebGL2 硬件加速；没有硬件加速时，移动期间降低采样开销，停下恢复高清。

## 调转速和配色

点击地球旁边的齿轮：可以关闭自动旋转，或选 0.4×、1×、2×、4×；1× 就是原来的速度。系统若启用「减少动态效果」，地球不会自动转。档位不会改变拖动和定位快讯的速度。

有八套预设，还可以分别选点缀色和背景色。程序会自动控制对比度，不改真实地表和分类色。浏览器允许时会记住设置；「恢复默认」回到深海蓝和 1×，不重置语言、事件和筛选。

## 先打开看看

解压后直接双击 **`Preview.html`**，不需要 Python 或网络即可看演示和实源静态快照。想用完整的采集视图，Windows 双击 `Start-Earth.cmd`，或用 **Python 3.10+** 在项目根目录运行：

```sh
python -m tooling.serve
```

在浏览器打开终端显示的地址。默认不访问外网。三个视图始终分开：

| 视图 | 数据是什么 |
| --- | --- |
| 演示地图 | 虚构事件，用于试用缩放、筛选、搜索和信息卡 |
| 实源静态快照 | 已保存的 USGS 地震与 NASA EONET 自然事件记录，不再更新 |
| 采集快照 | 你运行采集器后生成的滚动数据；没有文件就提示，不用假数据补 |

## 接真实来源

```sh
python -m tooling.collect --strict
python -m tooling.serve
```

切换到「采集快照」。默认源是 USGS 地震目录和 NASA EONET（火情、风暴、火山分类的限定窗口）。`sources.json` 有关闭的 Global Voices 英文 RSS 和自定义 RSS/Atom 示例，部署者验证联网、有相应使用权后再启用。带 `--live` 启动预览服务可由本机后台定时采集；也可用 [GitHub Pages 与可选工作流](docs/DEPLOY.md) 部署，无需把电脑一直开着。

- **地图位置有依据。** USGS 采用震中坐标，EONET 标来源观测位置且标注近似；普通新闻不拿提到的地名当事件地点。国家级、范围和未确认事件留在列表。
- **报道不是事件。** 官方事件 ID 和相同文章链接去重；跨来源同一事件可显式合并，每条原始链接仍可查。
- **失败不清空。** 一次抓取失败就显示异常，保留上次结果到窗口期结束。抓取时间与发生时间分开。
- **好带走。** 支持分享某条事件的地址、导出当前筛选的 CSV、离线示例和移动端查看。分享链接用同一份可访问的站点及数据才能打开；本地地址没法分享给别人。

数据和筛选口径见 [DATA.md](docs/DATA.md)，验证与开发历史见 [VERIFICATION.md](docs/VERIFICATION.md) 和 [CHANGELOG.md](CHANGELOG.md)。

## 开发

```sh
python -m unittest discover -s tests -v
node --test tests/core.test.mjs tests/app.integration.mjs
python -m tooling.real_sample      # 从随包真实原件重建历史快照
python -m tooling.offline          # 可复建 Preview.html
```

基础测试不联网。浏览器检查可选：装 Playwright 和 Chromium 后运行 `node tooling/browser-check.cjs`，也可设置 `PW_BROWSER_PATH` 指定已有 Chromium。运行截图和导出写到 `.release/`；不提交个人数据、运行缓存或安装包。

| 目录 | 用途 |
| --- | --- |
| `site/` | 可静态托管的 HTML/CSS/JS 与标明口径的样本 |
| `tooling/` | 采集、整理、轻量预览和浏览器验证 |
| `tests/` | 离线合成用例、官方捕获样本及验证 |
| `docs/` | 数据说明、部署和验证记录 |

原创源码采用 [MIT](LICENSE)。地表影像来自 [NASA Blue Marble](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/)，非 MIT 代码，完整署名及变更说明见 [DATA.md](docs/DATA.md)。USGS 与日后接入的来源按各自权属和使用条款署名。没有新闻正文和配图入仓；没有部署、公开仓库或账号连接。
