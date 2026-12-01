// 저장소를 주입받는 이유: 테스트 환경(node)에는 localStorage가 없고, 일부 웹뷰는
// localStorage 접근 자체가 예외를 던지기 때문이다.
export type RegionStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

const STORAGE_KEY = 'anytime-pharmacy:last-region';

// 마지막 지역은 편의 기능이라, 저장소 문제로 홈 화면 흐름이 깨지면 안 된다. 모든 예외를 삼킨다.
export function createLastRegion(store: RegionStore | null | undefined) {
  return {
    load(): string | null {
      if (!store) return null;
      try {
        return store.getItem(STORAGE_KEY) || null;
      } catch {
        return null;
      }
    },
    save(region: string): void {
      if (!store) return;
      try {
        store.setItem(STORAGE_KEY, region);
      } catch {
        // 저장 실패는 다음 진입 시 기본 지역으로 돌아갈 뿐이라 무시한다.
      }
    },
  };
}

function getLocalStorage(): RegionStore | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export const lastRegion = createLastRegion(getLocalStorage());
