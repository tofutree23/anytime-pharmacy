import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createLocationController,
  LOCATION_TIMEOUT_MS,
  type LocationSdk,
  type LocationState,
} from './locationController';

type Coords = { lat: number; lng: number };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

// 호출마다 새 deferred를 만들어 두어, 테스트가 각 SDK 호출의 결과를 원하는 순서로 정한다.
function createFakeSdk() {
  const permissions: ReturnType<typeof deferred<string>>[] = [];
  const dialogs: ReturnType<typeof deferred<string>>[] = [];
  const locations: ReturnType<typeof deferred<Coords>>[] = [];
  const sdk = {
    getPermission: vi.fn(() => {
      const d = deferred<string>();
      permissions.push(d);
      return d.promise;
    }),
    openPermissionDialog: vi.fn(() => {
      const d = deferred<string>();
      dialogs.push(d);
      return d.promise;
    }),
    getLocation: vi.fn(() => {
      const d = deferred<Coords>();
      locations.push(d);
      return d.promise;
    }),
  } satisfies LocationSdk;
  return { sdk, permissions, dialogs, locations };
}

function setup(options?: { timeoutMs?: number }) {
  const fake = createFakeSdk();
  const changes: LocationState[] = [];
  const controller = createLocationController(fake.sdk, (state) => changes.push(state), options);
  return { ...fake, changes, controller };
}

// 마이크로태스크를 비운다(가짜 타이머에서는 시간을 움직이지 않고 대기 중 Promise만 처리).
const flush = () => vi.advanceTimersByTimeAsync(0);

const A = { lat: 37.5, lng: 127.0 };
const B = { lat: 35.1, lng: 129.0 };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createLocationController 초기 상태 (C1)', () => {
  it('만들면 idle이고 SDK를 하나도 부르지 않는다', async () => {
    const { sdk, changes, controller } = setup();
    await flush();

    expect(controller.getState()).toEqual({ status: 'idle' });
    expect(sdk.getPermission).not.toHaveBeenCalled();
    expect(sdk.openPermissionDialog).not.toHaveBeenCalled();
    expect(sdk.getLocation).not.toHaveBeenCalled();
    expect(changes).toEqual([]);
  });

  it('LOCATION_TIMEOUT_MS는 5초다', () => {
    expect(LOCATION_TIMEOUT_MS).toBe(5000);
  });
});

describe('restoreIfAllowed (C2)', () => {
  it('권한이 allowed면 다이얼로그 없이 위치를 조회해 granted와 좌표가 된다', async () => {
    const { sdk, permissions, locations, changes, controller } = setup();

    const done = controller.restoreIfAllowed();
    permissions[0].resolve('allowed');
    await flush();
    locations[0].resolve(A);
    await done;

    expect(controller.getState()).toEqual({ status: 'granted', ...A });
    expect(changes.at(-1)).toEqual({ status: 'granted', ...A });
    expect(sdk.openPermissionDialog).not.toHaveBeenCalled();
  });

  it('진행 중에도 상태는 idle이고 loading을 알리지 않는다', async () => {
    const { permissions, changes, controller } = setup();

    const done = controller.restoreIfAllowed();
    expect(controller.getState()).toEqual({ status: 'idle' });
    permissions[0].resolve('allowed');
    await flush();
    expect(controller.getState()).toEqual({ status: 'idle' });
    expect(changes.some((s) => s.status === 'loading')).toBe(false);

    await vi.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS);
    await done;
  });

  it.each(['denied', 'osPermissionDenied', 'notDetermined'])(
    '권한이 %s면 다이얼로그도 위치 조회도 하지 않고 idle로 남는다',
    async (permission) => {
      const { sdk, permissions, changes, controller } = setup();

      const done = controller.restoreIfAllowed();
      permissions[0].resolve(permission);
      await done;

      expect(controller.getState()).toEqual({ status: 'idle' });
      expect(sdk.openPermissionDialog).not.toHaveBeenCalled();
      expect(sdk.getLocation).not.toHaveBeenCalled();
      expect(changes.every((s) => s.status === 'idle')).toBe(true);
    },
  );

  it('권한 조회가 예외를 던지면 idle로 남는다', async () => {
    const { sdk, permissions, controller } = setup();

    const done = controller.restoreIfAllowed();
    permissions[0].reject(new Error('bridge'));
    await done;

    expect(controller.getState()).toEqual({ status: 'idle' });
    expect(sdk.openPermissionDialog).not.toHaveBeenCalled();
  });

  it('위치 조회가 예외를 던지면 idle로 남는다', async () => {
    const { sdk, permissions, locations, controller } = setup();

    const done = controller.restoreIfAllowed();
    permissions[0].resolve('allowed');
    await flush();
    locations[0].reject(new Error('gps'));
    await done;

    expect(controller.getState()).toEqual({ status: 'idle' });
    expect(sdk.openPermissionDialog).not.toHaveBeenCalled();
  });

  it('시간 초과면 idle로 끝나고, 뒤늦은 위치 결과도 상태를 바꾸지 않는다', async () => {
    const { sdk, permissions, locations, changes, controller } = setup();

    const done = controller.restoreIfAllowed();
    permissions[0].resolve('allowed');
    await flush();
    await vi.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS);
    await done;
    expect(controller.getState()).toEqual({ status: 'idle' });

    locations[0].resolve(A);
    await flush();
    expect(controller.getState()).toEqual({ status: 'idle' });
    expect(changes.every((s) => s.status === 'idle')).toBe(true);
    expect(sdk.openPermissionDialog).not.toHaveBeenCalled();
  });
});

describe('request 권한 분기 (C3)', () => {
  it('부르자마자 상태가 loading이 되고 알린다', () => {
    const { changes, controller } = setup();

    void controller.request();

    expect(controller.getState()).toEqual({ status: 'loading' });
    expect(changes[0]).toEqual({ status: 'loading' });
  });

  it('권한이 osPermissionDenied면 다이얼로그 없이 blocked가 된다', async () => {
    const { sdk, permissions, changes, controller } = setup();

    const result = controller.request();
    permissions[0].resolve('osPermissionDenied');

    await expect(result).resolves.toEqual({ status: 'blocked' });
    expect(controller.getState()).toEqual({ status: 'blocked' });
    expect(changes.at(-1)).toEqual({ status: 'blocked' });
    expect(sdk.openPermissionDialog).not.toHaveBeenCalled();
    expect(sdk.getLocation).not.toHaveBeenCalled();
  });

  it('권한이 denied이고 다이얼로그 결과가 allowed가 아니면 fallback이 된다', async () => {
    const { sdk, permissions, dialogs, controller } = setup();

    const result = controller.request();
    permissions[0].resolve('denied');
    await flush();
    expect(sdk.openPermissionDialog).toHaveBeenCalledTimes(1);
    dialogs[0].resolve('denied');

    await expect(result).resolves.toEqual({ status: 'fallback' });
    expect(controller.getState()).toEqual({ status: 'fallback' });
    expect(sdk.getLocation).not.toHaveBeenCalled();
  });

  it('권한이 denied이고 다이얼로그에서 허용하면 위치를 얻어 granted가 된다', async () => {
    const { permissions, dialogs, locations, controller } = setup();

    const result = controller.request();
    permissions[0].resolve('denied');
    await flush();
    dialogs[0].resolve('allowed');
    await flush();
    locations[0].resolve(A);

    await expect(result).resolves.toEqual({ status: 'granted', ...A });
    expect(controller.getState()).toEqual({ status: 'granted', ...A });
  });

  it('권한이 allowed면 다이얼로그 없이 위치를 얻어 granted가 된다', async () => {
    const { sdk, permissions, locations, changes, controller } = setup();

    const result = controller.request();
    permissions[0].resolve('allowed');
    await flush();
    locations[0].resolve(A);

    await expect(result).resolves.toEqual({ status: 'granted', ...A });
    expect(changes.at(-1)).toEqual({ status: 'granted', ...A });
    expect(sdk.openPermissionDialog).not.toHaveBeenCalled();
  });

  it('권한이 notDetermined면 다이얼로그 없이 위치를 조회해 OS 팝업에 맡긴다', async () => {
    const { sdk, permissions, locations, controller } = setup();

    const result = controller.request();
    permissions[0].resolve('notDetermined');
    await flush();
    expect(sdk.getLocation).toHaveBeenCalledTimes(1);
    locations[0].resolve(B);

    await expect(result).resolves.toEqual({ status: 'granted', ...B });
    expect(sdk.openPermissionDialog).not.toHaveBeenCalled();
  });
});

describe('request 예외 (C4)', () => {
  it('권한 조회가 예외를 던지면 fallback이 된다', async () => {
    const { permissions, controller } = setup();

    const result = controller.request();
    permissions[0].reject(new Error('bridge'));

    await expect(result).resolves.toEqual({ status: 'fallback' });
    expect(controller.getState()).toEqual({ status: 'fallback' });
  });

  it('다이얼로그가 예외를 던지면 fallback이 된다', async () => {
    const { permissions, dialogs, controller } = setup();

    const result = controller.request();
    permissions[0].resolve('denied');
    await flush();
    dialogs[0].reject(new Error('dialog'));

    await expect(result).resolves.toEqual({ status: 'fallback' });
    expect(controller.getState()).toEqual({ status: 'fallback' });
  });

  it('위치 조회가 예외를 던지면 fallback이 된다', async () => {
    const { permissions, locations, changes, controller } = setup();

    const result = controller.request();
    permissions[0].resolve('allowed');
    await flush();
    locations[0].reject(new Error('gps'));

    await expect(result).resolves.toEqual({ status: 'fallback' });
    expect(controller.getState()).toEqual({ status: 'fallback' });
    expect(changes.at(-1)).toEqual({ status: 'fallback' });
  });
});

describe('request 시간 초과 (C5)', () => {
  it('기본 5초 안에 끝나지 않으면 fallback이 된다', async () => {
    const { permissions, changes, controller } = setup();

    const result = controller.request();
    permissions[0].resolve('allowed');
    await vi.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS - 1);
    expect(controller.getState()).toEqual({ status: 'loading' });

    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({ status: 'fallback' });
    expect(controller.getState()).toEqual({ status: 'fallback' });
    expect(changes.at(-1)).toEqual({ status: 'fallback' });
  });

  it('granted로 끝난 request의 타이머는 5초가 지나도 결과를 덮어쓰지 않는다', async () => {
    const { permissions, locations, changes, controller } = setup();

    const result = controller.request();
    permissions[0].resolve('allowed');
    await flush();
    locations[0].resolve(A);
    await expect(result).resolves.toEqual({ status: 'granted', ...A });

    await vi.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS);
    expect(controller.getState()).toEqual({ status: 'granted', ...A });
    expect(changes.some((s) => s.status === 'fallback')).toBe(false);
  });

  it('granted로 끝난 restoreIfAllowed의 타이머는 5초가 지나도 idle로 되돌리지 않는다', async () => {
    const { permissions, locations, changes, controller } = setup();

    const done = controller.restoreIfAllowed();
    permissions[0].resolve('allowed');
    await flush();
    locations[0].resolve(A);
    await done;
    expect(controller.getState()).toEqual({ status: 'granted', ...A });

    await vi.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS);
    expect(controller.getState()).toEqual({ status: 'granted', ...A });
    expect(changes.at(-1)).toEqual({ status: 'granted', ...A });
  });

  it('권한 조회 자체가 응답하지 않아도 시간 초과로 fallback이 된다', async () => {
    const { controller } = setup();

    const result = controller.request();
    await vi.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS);

    await expect(result).resolves.toEqual({ status: 'fallback' });
  });

  it('timeoutMs 옵션을 따른다', async () => {
    const { controller } = setup({ timeoutMs: 100 });

    const result = controller.request();
    await vi.advanceTimersByTimeAsync(100);

    await expect(result).resolves.toEqual({ status: 'fallback' });
  });

  it('시간 초과 뒤 뒤늦게 위치가 와도 fallback을 덮어쓰지 않는다', async () => {
    const { permissions, locations, controller } = setup();

    const result = controller.request();
    permissions[0].resolve('allowed');
    await vi.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS);
    await expect(result).resolves.toEqual({ status: 'fallback' });

    locations[0].resolve(A);
    await flush();
    expect(controller.getState()).toEqual({ status: 'fallback' });
  });

  it('먼저 끝난 요청의 타이머가 다음 요청을 fallback으로 바꾸지 않는다', async () => {
    const { permissions, locations, controller } = setup();

    const first = controller.request();
    permissions[0].resolve('allowed');
    await flush();
    locations[0].resolve(A);
    await expect(first).resolves.toEqual({ status: 'granted', ...A });

    await vi.advanceTimersByTimeAsync(3000);
    const second = controller.request();
    permissions[1].resolve('allowed');
    // 첫 요청 시작 기준 5초 시점: 첫 요청의 타이머가 남아 있어도 영향이 없어야 한다.
    await vi.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS - 3000);
    expect(controller.getState()).toEqual({ status: 'loading' });

    await vi.advanceTimersByTimeAsync(3000);
    await expect(second).resolves.toEqual({ status: 'fallback' });
  });
});

describe('세대 번호 (C6)', () => {
  it('새 request가 시작되면 앞선 request는 null로 끝나고 뒤늦은 성공은 무시된다', async () => {
    const { permissions, locations, changes, controller } = setup();

    const first = controller.request();
    permissions[0].resolve('allowed');
    await flush();

    const second = controller.request();
    await expect(first).resolves.toBeNull();

    locations[0].resolve(A);
    await flush();
    expect(controller.getState()).toEqual({ status: 'loading' });
    expect(changes.some((s) => s.status === 'granted')).toBe(false);

    permissions[1].resolve('allowed');
    await flush();
    locations[1].resolve(B);
    await expect(second).resolves.toEqual({ status: 'granted', ...B });
    expect(controller.getState()).toEqual({ status: 'granted', ...B });
  });

  it('앞선 request의 뒤늦은 실패는 새 request의 상태를 바꾸지 않는다', async () => {
    const { permissions, locations, controller } = setup();

    const first = controller.request();
    permissions[0].resolve('allowed');
    await flush();

    void controller.request();
    locations[0].reject(new Error('gps'));
    await flush();

    await expect(first).resolves.toBeNull();
    expect(controller.getState()).toEqual({ status: 'loading' });
  });

  it('앞선 request의 시간 초과는 새 request의 상태를 바꾸지 않는다', async () => {
    const { permissions, locations, controller } = setup();

    const first = controller.request();
    await vi.advanceTimersByTimeAsync(3000);
    const second = controller.request();
    permissions[1].resolve('allowed');

    // 첫 요청의 5초 시점
    await vi.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS - 3000);
    expect(controller.getState()).toEqual({ status: 'loading' });
    await expect(first).resolves.toBeNull();

    locations[0].resolve(A);
    await expect(second).resolves.toEqual({ status: 'granted', ...A });
  });

  it('앞선 request의 Promise는 새 request가 시작되는 즉시 null로 끝난다', async () => {
    const { controller } = setup();

    const first = controller.request();
    let settled: LocationState | null | undefined;
    void first.then((value) => {
      settled = value;
    });

    void controller.request();
    // 앞선 요청의 SDK 호출은 아직 하나도 끝나지 않았고 시간도 흐르지 않았다.
    await flush();
    expect(settled).toBeNull();
  });

  it('request가 시작되면 앞선 restoreIfAllowed의 늦은 권한 거부는 상태를 바꾸지 않는다', async () => {
    const { permissions, changes, controller } = setup();

    const restore = controller.restoreIfAllowed();
    void controller.request();
    permissions[0].resolve('denied');
    await restore;
    await flush();

    expect(controller.getState()).toEqual({ status: 'loading' });
    expect(changes.at(-1)).toEqual({ status: 'loading' });
  });

  it('request가 시작되면 앞선 restoreIfAllowed의 늦은 위치 실패는 상태를 바꾸지 않는다', async () => {
    const { permissions, locations, changes, controller } = setup();

    const restore = controller.restoreIfAllowed();
    permissions[0].resolve('allowed');
    await flush();

    void controller.request();
    locations[0].reject(new Error('gps'));
    await restore;
    await flush();

    expect(controller.getState()).toEqual({ status: 'loading' });
    expect(changes.at(-1)).toEqual({ status: 'loading' });
  });

  it('앞선 restoreIfAllowed의 시간 초과는 나중에 시작한 request를 바꾸지 않는다', async () => {
    const { permissions, changes, controller } = setup();

    void controller.restoreIfAllowed();
    permissions[0].resolve('allowed');
    await vi.advanceTimersByTimeAsync(3000);

    const second = controller.request();
    permissions[1].resolve('allowed');
    // restore 시작 기준 5초 시점
    await vi.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS - 3000);
    expect(controller.getState()).toEqual({ status: 'loading' });
    expect(changes.at(-1)).toEqual({ status: 'loading' });

    await vi.advanceTimersByTimeAsync(3000);
    await expect(second).resolves.toEqual({ status: 'fallback' });
  });

  it('request가 시작되면 앞선 restoreIfAllowed의 뒤늦은 결과는 무시된다', async () => {
    const { permissions, locations, changes, controller } = setup();

    const restore = controller.restoreIfAllowed();
    permissions[0].resolve('allowed');
    await flush();

    const second = controller.request();
    locations[0].resolve(A);
    await restore;
    await flush();
    expect(controller.getState()).toEqual({ status: 'loading' });
    expect(changes.some((s) => s.status === 'granted' && s.lat === A.lat)).toBe(false);

    permissions[1].resolve('allowed');
    await flush();
    locations[1].resolve(B);
    await expect(second).resolves.toEqual({ status: 'granted', ...B });
  });
});

// StrictMode에서 마운트 effect가 두 번 돌면 restore가 겹쳐 시작된다.
describe('새 restoreIfAllowed가 앞선 restoreIfAllowed를 무효로 만든다 (C6)', () => {
  it('앞선 restore의 늦은 성공은 새 restore 결과를 덮어쓰지 않는다', async () => {
    const { permissions, locations, changes, controller } = setup();

    const restore1 = controller.restoreIfAllowed();
    permissions[0].resolve('allowed');
    await flush();
    const restore2 = controller.restoreIfAllowed();
    permissions[1].resolve('allowed');
    await flush();

    locations[1].resolve(B);
    await restore2;
    expect(controller.getState()).toEqual({ status: 'granted', ...B });

    locations[0].resolve(A);
    await restore1;
    await flush();
    expect(controller.getState()).toEqual({ status: 'granted', ...B });
    expect(changes.some((s) => s.status === 'granted' && s.lat === A.lat)).toBe(false);
  });

  it('앞선 restore의 늦은 위치 실패는 새 restore 결과를 바꾸지 않는다', async () => {
    const { permissions, locations, changes, controller } = setup();

    const restore1 = controller.restoreIfAllowed();
    permissions[0].resolve('allowed');
    await flush();
    const restore2 = controller.restoreIfAllowed();
    permissions[1].resolve('allowed');
    await flush();

    locations[1].resolve(B);
    await restore2;
    locations[0].reject(new Error('gps'));
    await restore1;
    await flush();

    expect(controller.getState()).toEqual({ status: 'granted', ...B });
    expect(changes.at(-1)).toEqual({ status: 'granted', ...B });
  });

  it('앞선 restore의 시간 초과는 새 restore 결과를 바꾸지 않는다', async () => {
    const { permissions, locations, changes, controller } = setup();

    void controller.restoreIfAllowed();
    permissions[0].resolve('allowed');
    await vi.advanceTimersByTimeAsync(3000);

    const restore2 = controller.restoreIfAllowed();
    permissions[1].resolve('allowed');
    await flush();
    locations[1].resolve(B);
    await restore2;
    expect(controller.getState()).toEqual({ status: 'granted', ...B });

    // restore1 시작 기준 5초 시점
    await vi.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS - 3000);
    expect(controller.getState()).toEqual({ status: 'granted', ...B });
    expect(changes.at(-1)).toEqual({ status: 'granted', ...B });
  });
});

describe('restoreIfAllowed는 idle일 때만 시작한다 (C8)', () => {
  it('request가 loading일 때 부르면 SDK를 부르지 않고, 진행 중인 request는 정상 결과로 끝난다', async () => {
    const { sdk, permissions, locations, controller } = setup();

    const result = controller.request();
    expect(sdk.getPermission).toHaveBeenCalledTimes(1);

    await controller.restoreIfAllowed();
    expect(sdk.getPermission).toHaveBeenCalledTimes(1);
    expect(sdk.openPermissionDialog).not.toHaveBeenCalled();
    expect(sdk.getLocation).not.toHaveBeenCalled();
    expect(controller.getState()).toEqual({ status: 'loading' });

    permissions[0].resolve('allowed');
    await flush();
    locations[0].resolve(A);
    await expect(result).resolves.toEqual({ status: 'granted', ...A });
    expect(controller.getState()).toEqual({ status: 'granted', ...A });
  });

  it.each([
    ['granted', 'allowed', { status: 'granted', ...A }],
    ['fallback', 'denied', { status: 'fallback' }],
    ['blocked', 'osPermissionDenied', { status: 'blocked' }],
  ] as const)('%s 상태에서 부르면 SDK를 부르지 않고 상태를 유지한다', async (_name, permission, expected) => {
    const { sdk, permissions, dialogs, locations, changes, controller } = setup();

    const result = controller.request();
    permissions[0].resolve(permission);
    await flush();
    if (permission === 'allowed') locations[0].resolve(A);
    if (permission === 'denied') dialogs[0].resolve('denied');
    await expect(result).resolves.toEqual(expected);

    const callsBefore = [
      sdk.getPermission.mock.calls.length,
      sdk.openPermissionDialog.mock.calls.length,
      sdk.getLocation.mock.calls.length,
    ];
    const changesBefore = changes.length;

    await controller.restoreIfAllowed();
    await vi.advanceTimersByTimeAsync(LOCATION_TIMEOUT_MS);

    expect([
      sdk.getPermission.mock.calls.length,
      sdk.openPermissionDialog.mock.calls.length,
      sdk.getLocation.mock.calls.length,
    ]).toEqual(callsBefore);
    expect(controller.getState()).toEqual(expected);
    expect(changes).toHaveLength(changesBefore);
  });
});
