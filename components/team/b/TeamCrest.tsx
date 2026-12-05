"use client";

import { useState } from "react";
import { teamLogo } from "@/lib/fotmob";

/**
 * 球队队徽（B 频道头用）：方形底板 + 原色矩形，不裁切、不加滤镜。
 * 上游队徽可能缺失/403：失败时回退到队码字母（与 PlayerAvatar 的首字母回退同一思路）。
 */
export function TeamCrest({ id, code }: { id: number; code: string }) {
  const [failed, setFailed] = useState(false);

  return (
    <div className="tmb-crest" aria-hidden>
      {failed ? (
        <span className="tmb-crest-code">{code}</span>
      ) : (
        <img
          src={teamLogo(id, "big")}
          alt=""
          width={60}
          height={60}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}
