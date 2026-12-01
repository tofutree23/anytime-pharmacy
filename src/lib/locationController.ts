export type LocationState =
  // 아직 위치를 묻지 않은 상태. 진입 시 권한 팝업 없이 기본 지역이나 마지막 지역을 보여준다.
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'granted'; lat: number; lng: number }
  | { status: 'fallback' }
  // getPermission()이 'osPermissionDenied'인 경우: 앱인토스 자체 권한 다이얼로그로도 못
  // 바꾸는, OS 설정 단계에서 막힌 상태. 재요청 버튼을 눌러도 아무 효과가 없으니
  // RegionPicker에서 재요청 대신 "설정에서 켜주세요" 안내로 갈라져야 한다.
  | { status: 'blocked' };

// SDK를 직접 부르지 않고 주입받는 이유: 토스 앱 밖(node 테스트, 브라우저 dev)에서는
// 네이티브 브리지가 없어서, 실제 SDK로는 권한 분기와 타임아웃을 검증할 수 없기 때문이다.
export type LocationSdk = {
  getPermission(): Promise<string>;
  openPermissionDialog(): Promise<string>;
  getLocation(): Promise<{ lat: number; lng: number }>;
};

// Device.getLocation은 timeout 옵션이 없다. 권한 다이얼로그에 사용자가 응답하지
// 않거나 GPS fix 확보가 오래 걸리면 프로미스가 resolve도 reject도 되지 않은 채
// 계속 pending 상태로 남아, 그동안 화면 전체가 로딩 문구에 갇힌다. 그래서 여기서
// 자체적으로 상한을 두고, 시간 안에 응답이 없으면 지역 직접 선택(fallback)으로
// 넘어가게 한다.
export const LOCATION_TIMEOUT_MS = 5000;

export function createLocationController(
  sdk: LocationSdk,
  onChange: (state: LocationState) => void,
  { timeoutMs = LOCATION_TIMEOUT_MS }: { timeoutMs?: number } = {},
) {
  let state: LocationState = { status: 'idle' };
  // 타임아웃으로 이미 fallback 처리한 뒤에 원래 GPS 요청이 뒤늦게 resolve/reject
  // 되면서 최신 상태(예: 사용자가 그 사이 지역을 직접 고른 것)를 덮어쓰지 않도록,
  // 요청마다 세대 번호를 매겨 자신이 최신 요청일 때만 상태를 바꾼다.
  let generation = 0;
  // 무효가 된 request()의 Promise를 뒤늦은 SDK 응답을 기다리지 않고 바로 null로 끝낸다.
  let cancelPending: (() => void) | null = null;

  const setState = (next: LocationState) => {
    state = next;
    onChange(next);
  };

  const startGeneration = () => {
    cancelPending?.();
    cancelPending = null;
    return ++generation;
  };

  // flow가 예외를 던지거나 시간 안에 끝나지 않으면 onFail로 대신한다.
  function settle<T>(flow: () => Promise<T>, onFail: T): Promise<T> {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<T>((resolve) => {
      timeoutId = setTimeout(() => resolve(onFail), timeoutMs);
    });
    const run = flow().catch(() => onFail);
    return Promise.race([run, timeout]).finally(() => clearTimeout(timeoutId));
  }

  // 이미 허용된 권한만 조용히 되살린다. 진입만으로 권한 팝업을 띄우지 않기 위해
  // openPermissionDialog는 부르지 않고, 진행 중에도 loading을 알리지 않는다.
  async function restoreIfAllowed(): Promise<void> {
    if (state.status !== 'idle') return;
    const id = startGeneration();

    const result = await settle<LocationState | null>(async () => {
      const permission = await sdk.getPermission();
      if (permission !== 'allowed') return null;
      const { lat, lng } = await sdk.getLocation();
      return { status: 'granted', lat, lng };
    }, null);

    if (id !== generation || result === null) return;
    setState(result);
  }

  function request(): Promise<LocationState | null> {
    const id = startGeneration();
    setState({ status: 'loading' });

    return new Promise((resolve) => {
      cancelPending = () => resolve(null);

      void settle<LocationState>(async () => {
        // 한 번 거부된 뒤 Device.getLocation()을 그냥 다시 호출하면 다이얼로그 없이
        // 곧바로 다시 거부된다. 앱인토스가 재요청 전용 다이얼로그(openPermissionDialog)를
        // 따로 제공하므로, denied 상태를 감지하면 그걸로 다시 물어봐야 한다.
        // (getPermission의 반환값 중 osPermissionDenied는 현재 SDK 타입에 아직 반영 안 돼
        // 있어 문자열로 비교한다.)
        const permission = await sdk.getPermission();

        if (permission === 'osPermissionDenied') return { status: 'blocked' };

        if (permission === 'denied') {
          const result = await sdk.openPermissionDialog();
          if (result !== 'allowed') return { status: 'fallback' };
        }

        const { lat, lng } = await sdk.getLocation();
        return { status: 'granted', lat, lng };
      }, { status: 'fallback' }).then((next) => {
        if (id !== generation) return;
        cancelPending = null;
        setState(next);
        resolve(next);
      });
    });
  }

  return { getState: () => state, restoreIfAllowed, request };
}
