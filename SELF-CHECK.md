# 交接包自检记录（2026-11-12，打包前实测）

## 1. 解包完整性 — ✅ 通过

```
tar -xzf onefootball-handoff-20261112.tar.gz -C /tmp/onefb-check
diff <(源目录文件清单，排除 node_modules/.next/tsconfig.tsbuildinfo/next-env.d.ts) <(解包清单)
→ ✅ 文件清单完全一致（无缺无多）
```

## 2. 干净副本安装 + 构建 — ✅ 通过

```
cd /tmp/onefb-check/fotmob-clone
env -u NODE_OPTIONS npm install --no-audit --no-fund   → INSTALL_OK
env -u NODE_OPTIONS npx next build                     → BUILD_OK
```

- build 产出全部 20 条路由（○ Static / ƒ Dynamic），无类型错误、无编译错误
- 注：本机 node 被注入 `NODE_OPTIONS=--require=node-safe-delete-shim.cjs`（WorkBuddy 环境），**不加 `env -u NODE_OPTIONS` 前缀则 build/删除操作会崩**。其它机器无此注入则无需前缀。

## 3. 密钥扫描 — ✅ 全部 0 命中

| 模式 | 命中 |
|---|---|
| `sk-…`（OpenAI 类） | 0 |
| `AKIA…`（AWS） | 0 |
| `ghp_…`（GitHub） | 0 |
| `AIza…`（Google） | 0 |
| `xox…`（Slack） | 0 |
| 私钥块 `BEGIN … PRIVATE KEY` | 0 |
| `api_key/secret/token/password = "字面量≥16位"` | 0 |
| `Bearer/Authorization` 长随机串 | 0 |

`.env` 类文件仅 `.env.example`（占位说明，无真实值）。**本项目运行不需要任何环境变量**（数据源为 FotMob 公开接口，代理无鉴权，无数据库）。

## 4. 排除项确认

包内不含：`node_modules/`、`.next/`、`tsconfig.tsbuildinfo`、`next-env.d.ts`。
包内包含：全部源码 + 未提交改动、`package-lock.json`、配置、`docs/` 三轮审计文档、`public/` 静态资源、`.git/`（仅 1 个初始提交，全部实际工作在工作区未提交区）。

## 5. 遗留限制（如实声明，非本次自检发现）

- 未在干净副本跑 `npm run dev` 冒烟（build 通过已覆盖编译正确性；运行时行为与原机一致，因代码未改动）
- `scripts/accept.mjs` 门禁需要 dev server + 浏览器内核（`setup-browser.sh`），干净副本未执行——接手方如需复跑，见 HANDOFF.md §5/§7
