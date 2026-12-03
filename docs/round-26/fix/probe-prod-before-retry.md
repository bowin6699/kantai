# 站内播放链路抽检报告

- 生成时间：2026-11-25T08:11:19.455Z（本地 Wed Nov 25 2026 16:11:19 GMT+0800 (China Standard Time)）
- stream base：`https://onefootball.bwin369.fun`
- match base：`https://onefootball.bwin369.fun`
- 候选日期：20261124, 20261123
- 抽检：12 场（目标 12，扫描比赛页 22 个；ok 11，失败 1）
- 缓存：首次命中 10 场，二次命中 11 场（30 天 SQLite）
- Worker 401/403：0 场（白名单拒绝，见明细）

| matchId | 对阵 | 联赛 | pageUrl 尾段 | 首次(ms) | 二次(ms) | cached | ok | reason | preferred | Worker 状态 |
| --- | --- | --- | --- | ---: | ---: | :---: | :---: | --- | --- | --- |
| 6106307 | Feyenoord vs FC Porto | Champions League | feyenoord-rotterdam-vs-fc-porto-highlights-november… | 42 | 42 | yes | true | — | EXT b8n3nfucv03k | 206/206/206 |
| 6106243 | Real Madrid vs PSV Eindhoven | Champions League | real-madrid-vs-psv-eindhoven-highlights-november-24… | 41 | 41 | yes | true | — | EXT 1xwd7v7q0tzo | 206/206/206/206 |
| 6106256 | Manchester City vs Napoli | Champions League | manchester-city-vs-napoli-highlights-november-24-20… | 11126 | 10506 | no | false | fetch_failed | — | — |
| 6106259 | Arsenal vs Borussia Dortmund | Champions League | arsenal-vs-borussia-dortmund-highlights-november-24… | 43 | 44 | yes | true | — | EXT hv8x2r7lcpnz | 206/206/206/206 |
| 6106317 | Bodø/Glimt vs LASK | Champions League | bodo-glimt-vs-lask-linz-highlights-november-24-2026 | 47 | 43 | yes | true | — | EXT ooi6zfmzgnzj | 206/206/206 |
| 6106325 | RB Leipzig vs Lens | Champions League | rb-leipzig-vs-lens-highlights-november-24-2026 | 43 | 42 | yes | true | — | EXT 899a5oku7f6u | 206/206/206 |
| 6106339 | Galatasaray vs Aston Villa | Champions League | galatasaray-vs-aston-villa-highlights-november-24-2… | 42 | 41 | yes | true | — | EXT 77sd4v8ubels | 206/206/206 |
| 6106394 | Slovan Bratislava vs Real Betis | Champions League | slovan-bratislava-vs-real-betis-highlights-november… | 52 | 45 | yes | true | — | EXT zzilvh5nses8 | 206/206/206 |
| 6106412 | Como vs AEK Athens | Champions League | como-vs-aek-athens-highlights-november-24-2026 | 43 | 42 | yes | true | — | EXT jl485zxrwkjj | 206/206/206 |
| 5795517 | Brentford vs Everton | Premier League | brentford-vs-everton-highlights-november-23-2026 | 6868 | 40 | yes | true | — | EXT aj0kl0eg5vqb | 206/206/206 |
| 5749756 | Monza vs Fiorentina | Serie A | monza-vs-fiorentina-highlights-november-23-2026 | 42 | 42 | yes | true | — | EXT ojxm9uubo0qz | 206/206 |
| 5868135 | Levante vs Elche | LaLiga | levante-vs-elche-highlights-november-23-2026 | 41 | 42 | yes | true | — | EXT gcid18reca8e | 206/206/206 |

> 强制包含场次 6106307：首次 42ms / 二次 42ms；ok=true；pageUrl=https://hoofoot.net/full-matches/champions-league/feyenoord-rotterdam-vs-fc-porto-highlights-november-24-2026/

## 失败 / 不可播明细

- **6106256** Manchester City vs Napoli（Champions League）— reason=`fetch_failed`，pageUrl=https://hoofoot.net/full-matches/champions-league/manchester-city-vs-napoli-highlights-november-24-2026/
  - 接口未返回 variants（无响应体）
