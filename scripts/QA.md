# 截图验收工具说明

## 用了哪个方案

**复用本机已有 Electron 应用的内核**，不下载任何浏览器。

- 本机 `/Applications` 下没有 Chrome / Chromium / Edge；`npx playwright install chromium`、`puppeteer browsers install chrome`、以及 npmmirror 各镜像在此网络下均无字节增长（ms-playwright 缓存目录卡在 4KB 的 `__dirlock`）。
- 因此改为克隆 `/Applications` 里已有 Electron 应用的运行时：`TRAE SOLO CN.app` 提供 **Electron 39.2.7 / Chromium 142**（微信开发者工具 36.6.0、WorkBuddy 37.10.3、Claude 等也可用）。
- 用 `cp -cR`（APFS clonefile，秒级、不额外占盘）复制出独立 bundle `~/.cache/qa-shot/Shot.app`，补一个最小 `Info.plist` 和 3 行主进程 shim，再 `codesign --force --deep --sign -` 做 ad-hoc 重签（改过 bundle 结构后原签名会让 arm64 直接 SIGKILL）。**原应用未被修改**。
- 截图由 Electron 主进程通过 CDP `Page.captureScreenshot { captureBeyondViewport: true }` 完成，等价于 puppeteer 的 `fullPage: true`，不受窗口尺寸限制，也不会因拉伸窗口导致重排。

## 怎么跑

```bash
cd fotmob-clone

# 一次性安装内核（可重复执行，会自动挑版本最高的可用 Electron 宿主）
bash scripts/setup-browser.sh

# 单张截图：默认 1280x900 / deviceScaleFactor 2 / 全页
node scripts/shot.mjs http://localhost:3000/ /tmp/qa-shots/home.png

# 指定视口
node scripts/shot.mjs /leagues/47/table /tmp/qa-shots/table.png 1440 1000

# 移动版（390x844 + iPhone UA）
node scripts/shot.mjs / /tmp/qa-shots/m/home.png --mobile
```

- URL 可省略 host，缺省补 `http://localhost:3000`。
- 其它参数：`--settle=2500`（网络空闲后额外等待毫秒数）、`--dsf=2`（像素比）。
- stdout 会打印三行诊断，便于批量核对：
  - `METRICS`：dpr / innerWidth / scrollWidth / scrollHeight
  - `DIAG`：图片总数、加载失败数、失败样例 URL、是否横向溢出、横向溢出的元素
  - `OK <path>`：成功写出
- 退出码：0 成功，1 截图失败，2 参数错误，3 未安装内核。

## 已知限制

1. **依赖宿主应用**：内核来自 `/Applications` 里的 Electron 应用（当前是 TRAE SOLO CN）。宿主被卸载/升级后需重跑 `setup-browser.sh`；`~/.cache/qa-shot` 约占 231MB。
2. **本机全局设置了 `ELECTRON_RUN_AS_NODE=1`**（会让 Electron 退化成纯 Node、拿不到 BrowserWindow）。`shot.mjs` 已在 spawn 时剔除该变量；若手工直接跑内核，需要 `env -u ELECTRON_RUN_AS_NODE`。
3. **固定定位元素是全页截图的伪影**：移动端底部 tab bar 是 `position: fixed`，在 `captureBeyondViewport` 下只会出现在首屏视口位置（例如页面中段），不是应用 bug。
4. **`--mobile` 只是 UA + 390px 视口**，没有开 CDP 的 `Emulation.setDeviceMetricsOverride`，所以触屏/hover 媒体查询不生效；布局断点仍然正常触发。
5. 全页高度上限 16000 CSS px（超出部分不截）。
6. 页面图片多数指向 `images.fotmob.com`，中国大陆网络下大量加载失败（首页 60 张里 22 张失败）。截图里显示为破图占位，属网络环境问题而非应用缺陷；`DIAG` 行会给出失败数量。
7. 这是一次性 CLI，不是 puppeteer/playwright 的 API 兼容层；需要脚本化交互（点击、填表）时不适合。
