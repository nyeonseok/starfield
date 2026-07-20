import type { TreeNodeInput } from "./types";

export const demoTree: TreeNodeInput = {
  id: "root",
  type: "root",
  title: "백엔드",
  children: [
    {
      id: "decision-architecture",
      type: "decision",
      title: "아키텍처 설계",
      children: [
        {
          id: "task-api-design",
          type: "task",
          title: "API 설계",
          children: [
            { id: "issue-auth", type: "issue", title: "인증 방식 결정" },
            { id: "issue-rate-limit", type: "issue", title: "레이트리밋 정책" },
          ],
        },
        {
          id: "task-db-schema",
          type: "task",
          title: "DB 스키마 설계",
          children: [
            { id: "issue-normalization", type: "issue", title: "정규화 수준 결정" },
          ],
        },
      ],
    },
    {
      id: "decision-deployment",
      type: "decision",
      title: "배포 전략",
      children: [
        {
          id: "task-cicd",
          type: "task",
          title: "CI/CD 구축",
          children: [
            { id: "issue-rollback", type: "issue", title: "롤백 전략" },
            { id: "issue-zero-downtime", type: "issue", title: "무중단 배포" },
          ],
        },
      ],
    },
  ],
};
