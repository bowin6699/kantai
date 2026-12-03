# 站内播放链路抽检报告

- 生成时间：2026-11-25T08:19:41.685Z（本地 Wed Nov 25 2026 16:19:41 GMT+0800 (China Standard Time)）
- stream base：`https://onefootball.bwin369.fun`
- match base：`https://onefootball.bwin369.fun`
- 候选日期：20261122, 20261124
- 抽检：10 场（目标 10，扫描比赛页 14 个；ok 10，失败 0）
- 缓存：首次命中 9 场，二次命中 10 场（30 天 SQLite）
- Worker 401/403：0 场（白名单拒绝，见明细）

| matchId | 对阵 | 联赛 | pageUrl 尾段 | 首次(ms) | 二次(ms) | cached | ok | reason | preferred | Worker 状态 |
| --- | --- | --- | --- | ---: | ---: | :---: | :---: | --- | --- | --- |
| 6106307 | Feyenoord vs FC Porto | Champions League | feyenoord-rotterdam-vs-fc-porto-highlights-november… | 35 | 106 | yes | true | — | EXT b8n3nfucv03k | 206/206/206 |
| 6106243 | Real Madrid vs PSV Eindhoven | Champions League | real-madrid-vs-psv-eindhoven-highlights-november-24… | 32 | 106 | yes | true | — | EXT 1xwd7v7q0tzo | 206/206/206/206 |
| 6106256 | Manchester City vs Napoli | Champions League | manchester-city-vs-napoli-highlights-november-24-20… | 33 | 34 | yes | true | — | EXT qb6fxpwv72tc | 206/206 |
| 6106259 | Arsenal vs Borussia Dortmund | Champions League | arsenal-vs-borussia-dortmund-highlights-november-24… | 34 | 37 | yes | true | — | EXT hv8x2r7lcpnz | 206/206/206/206 |
| 6106317 | Bodø/Glimt vs LASK | Champions League | bodo-glimt-vs-lask-linz-highlights-november-24-2026 | 36 | 36 | yes | true | — | EXT ooi6zfmzgnzj | 206/206/206 |
| 6106325 | RB Leipzig vs Lens | Champions League | rb-leipzig-vs-lens-highlights-november-24-2026 | 33 | 34 | yes | true | — | EXT 899a5oku7f6u | 206/206/206 |
| 6106339 | Galatasaray vs Aston Villa | Champions League | galatasaray-vs-aston-villa-highlights-november-24-2… | 35 | 34 | yes | true | — | EXT 77sd4v8ubels | 206/206/206 |
| 6106394 | Slovan Bratislava vs Real Betis | Champions League | slovan-bratislava-vs-real-betis-highlights-november… | 34 | 33 | yes | true | — | EXT zzilvh5nses8 | 206/206/206 |
| 6106412 | Como vs AEK Athens | Champions League | como-vs-aek-athens-highlights-november-24-2026 | 125 | 47 | yes | true | — | EXT jl485zxrwkjj | 206/206/206 |
| 5795520 | Hull City vs Brighton & Hove Albion | Premier League | hull-city-vs-brighton-hove-albion-highlights-novemb… | 8360 | 34 | yes | true | — | EXT h9ts7lrmu7rn | 206/206/206 |

> 强制包含场次 6106307：首次 35ms / 二次 106ms；ok=true；pageUrl=https://hoofoot.net/full-matches/champions-league/feyenoord-rotterdam-vs-fc-porto-highlights-november-24-2026/
