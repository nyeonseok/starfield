import type { TreeNodeInput } from "./types";

export const demoTree: TreeNodeInput = {
  id: "root",
  type: "root",
  title: "프론트엔드",
  children: [
    {
      id: "decision-jwt",
      type: "decision",
      title: "JWT 사용",
      children: [
        {
          id: "task-interceptor",
          type: "task",
          title: "인터셉터 구현",
          children: [
            {
              id: "issue-httponly-cookie",
              type: "issue",
              title: "httpOnly 쿠키 처리 문제",
            },
            {
              id: "issue-token-refresh",
              type: "issue",
              title: "토큰 재발급 타이밍",
            },
          ],
        },
        {
          id: "task-login-persist",
          type: "task",
          title: "로그인 상태 유지",
          children: [
            {
              id: "issue-refresh-flicker",
              type: "issue",
              title: "새로고침 시 깜빡임",
            },
          ],
        },
      ],
    },
    {
      id: "decision-state-management",
      type: "decision",
      title: "상태 관리 전략",
      children: [
        {
          id: "task-global-store",
          type: "task",
          title: "전역 스토어 설계",
          children: [
            {
              id: "issue-cache-sync",
              type: "issue",
              title: "서버 상태와 캐시 동기화",
            },
          ],
        },
      ],
    },
  ],
};
