# 언제나 약국 프로젝트 지침

`/Users/luke/AGENTS.md`의 공통 지침에 더해 이 저장소에만 적용되는 사항이다.

- 문서 위치: Obsidian 볼트 `Projects/anytime-pharmacy/` (정본). 허브는 `index.md`이고 spec, 구현 계획, checkpoint, 코드 설명을 모두 이곳에 둔다. 저장소에는 기획 문서를 두지 않는다.
- 테스트 명령: pnpm test && pnpm test:functions
- 패키지 매니저: pnpm
- worktree 준비 명령: pnpm install --frozen-lockfile
- 정리 명령: pnpm exec oxlint --fix {files}
- 타입 검사 명령: pnpm exec tsc -b
