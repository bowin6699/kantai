import "server-only";

/**
 * 翻译服务配置（仅服务端读取）。
 *
 * 密钥只放 `.env.local`（600 权限、已在 .gitignore 里），
 * 严禁写进源码、README、示例环境文件或提交到 Git，也不得进入客户端 bundle。
 *
 * 环境变量
 *  - `ZHIPU_API_KEY`        智谱开放平台 Key（主力通道，缺省则只用 B 站小模型）
 *  - `ZHIPU_MODEL`          默认 `glm-4-flash-250414`
 *  - `TRANSLATE_TIMEOUT_MS` 单次请求超时（默认 20000，夹在 5s–60s）
 */

export interface ZhipuConfig {
  /** 是否配置了可用的 Key（未配置时翻译自动回落到 B 站通道）。 */
  enabled: boolean;
  apiKey: string;
  model: string;
  timeoutMs: number;
}

export const ZHIPU_ENDPOINT = "https://open.bigmodel.cn/api/paas/v4/chat/completions";
export const DEFAULT_ZHIPU_MODEL = "glm-4-flash-250414";
export const DEFAULT_TRANSLATE_TIMEOUT_MS = 45_000;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/** 单次翻译请求超时（毫秒）。 */
export function translateTimeoutMs(): number {
  const raw = Number(process.env.TRANSLATE_TIMEOUT_MS);
  return clamp(
    Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TRANSLATE_TIMEOUT_MS,
    5_000,
    60_000,
  );
}

/** 读取智谱通道配置；没配 Key 时 `enabled=false`，调用方应直接走备用通道。 */
export function zhipuConfig(): ZhipuConfig {
  const apiKey = (process.env.ZHIPU_API_KEY ?? "").trim();
  const model = (process.env.ZHIPU_MODEL ?? "").trim() || DEFAULT_ZHIPU_MODEL;
  return {
    enabled: apiKey.length > 0,
    apiKey,
    model,
    timeoutMs: translateTimeoutMs(),
  };
}

/**
 * 日志用的脱敏 Key：保留首尾各 4 位，中间省略。
 * 任何日志/错误信息都必须经过这里，禁止直接打印明文。
 */
export function redactKey(key: string): string {
  const value = (key ?? "").trim();
  if (!value) return "";
  if (value.length <= 10) return `${value.slice(0, 2)}…`;
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
}
