/**
 * pm2 配置（服务器上用）。
 *
 *   pm2 startOrReload ecosystem.config.cjs --update-env
 *   pm2 save
 *
 * 为什么放进仓库：以前用 `pm2 start next ...` 手敲，`max_memory_restart` 和
 * 环境变量都只存在 pm2 的 dump 里，换机器/重建进程时会丢；放进仓库后部署脚本
 * 每次都用同一份配置，1.8G 内存的机器不会被 Node 吃爆。
 *
 * 发信配置不写在这里：放到 `.data/mail.json`（不进仓库、rsync 不会覆盖），
 * 改完 pm2 restart 即可生效，不必重新构建。
 */
module.exports = {
  apps: [
    {
      name: "onefootball",
      cwd: __dirname,
      script: "node_modules/next/dist/bin/next",
      args: "start -p 3100 -H 127.0.0.1",
      instances: 1,
      exec_mode: "fork",
      max_memory_restart: "900M",
      autorestart: true,
      max_restarts: 20,
      restart_delay: 2000,
      env: {
        NODE_ENV: "production",
        // console: 验证码打进 pm2 日志；smtp: 走 .data/mail.json 里的凭据
        MAIL_PROVIDER: "aliyun-dm",
        // 夜间镜像任务（seed-leaders）的上游请求间隔，见 app/api/db/seed-leaders/route.ts
        SEED_LEADERS_GAP_MS: "3500",
      },
      out_file: ".data/pm2-out.log",
      error_file: ".data/pm2-err.log",
      merge_logs: true,
      time: true,
    },
  ],
};
