import { describe, expect, it } from 'vitest';
import {
  createInitialHomeSearchState,
  DEFAULT_REGION,
  homeSearchReducer,
  INITIAL_ACTIVE_FILTERS,
  resolveEntryState,
  resolveHomeView,
  type HomeSearchState,
} from './homeSearchState';

const regionState: HomeSearchState = {
  regionPrefix: '부산광역시',
  manualRegionOverride: false,
  bounds: null,
  mapRevision: 2,
  touched: false,
};

describe('createInitialHomeSearchState', () => {
  it('저장된 마지막 지역이 있으면 그 지역으로 시작하고 touched는 false다', () => {
    expect(createInitialHomeSearchState('대구광역시 중구')).toEqual({
      regionPrefix: '대구광역시 중구',
      manualRegionOverride: false,
      bounds: null,
      mapRevision: 0,
      touched: false,
    });
  });

  it('저장된 지역이 없으면 서울특별시 강남구로 시작한다', () => {
    expect(DEFAULT_REGION).toBe('서울특별시 강남구');
    expect(createInitialHomeSearchState(null)).toEqual({
      regionPrefix: '서울특별시 강남구',
      manualRegionOverride: false,
      bounds: null,
      mapRevision: 0,
      touched: false,
    });
  });
});

describe('INITIAL_ACTIVE_FILTERS', () => {
  it('지금 영업중 필터만 켠 상태로 시작한다', () => {
    expect(INITIAL_ACTIVE_FILTERS).toEqual(['openNow']);
  });
});

describe('resolveEntryState', () => {
  it.each([
    ['/open', 'pharmacy', ['openNow']],
    ['/night', 'pharmacy', ['night']],
    ['/pet', 'animal', INITIAL_ACTIVE_FILTERS],
    ['/', 'pharmacy', INITIAL_ACTIVE_FILTERS],
    ['/open/', 'pharmacy', ['openNow']],
    ['/night/', 'pharmacy', ['night']],
    ['/pet/', 'animal', INITIAL_ACTIVE_FILTERS],
    ['/unknown', 'pharmacy', INITIAL_ACTIVE_FILTERS],
  ])('%s 경로에서 탭과 필터를 정한다', (pathname, kind, activeFilters) => {
    expect(resolveEntryState(pathname)).toEqual({ kind, activeFilters });
  });
});

describe('homeSearchReducer', () => {
  it.each([
    {
      name: '선택한 지역',
      state: regionState,
    },
    {
      name: '패닝한 지도 범위',
      state: {
        regionPrefix: null,
        manualRegionOverride: false,
        bounds: { swLat: 35.1, swLng: 128.9, neLat: 35.3, neLng: 129.2 },
        mapRevision: 2,
        touched: false,
      },
    },
  ] satisfies Array<{ name: string; state: HomeSearchState }>)('$name 상태에서 내 위치 기준으로 초기화한다', ({ state }) => {
    expect(homeSearchReducer(state, { type: 'return-to-current-location' })).toEqual({
      regionPrefix: null,
      manualRegionOverride: false,
      bounds: null,
      mapRevision: 3,
      touched: true,
    });
  });

  it('지역을 고르면 touched가 true가 된다', () => {
    expect(homeSearchReducer(regionState, { type: 'select-region', regionPrefix: '광주광역시' })).toEqual({
      regionPrefix: '광주광역시',
      manualRegionOverride: false,
      bounds: null,
      mapRevision: 2,
      touched: true,
    });
  });

  it('지역 선택 화면을 열면 touched가 true가 된다', () => {
    expect(homeSearchReducer(regionState, { type: 'open-region-picker' })).toEqual({
      regionPrefix: null,
      manualRegionOverride: true,
      bounds: null,
      mapRevision: 2,
      touched: true,
    });
  });

  it('지도 범위 변경은 touched를 바꾸지 않는다', () => {
    const bounds = { swLat: 37.4, swLng: 126.9, neLat: 37.6, neLng: 127.1 };
    expect(homeSearchReducer(regionState, { type: 'set-bounds', bounds })).toEqual({
      ...regionState,
      bounds,
    });
  });

  it('touched가 false면 auto-locate가 내 주변 모드로 바꾸고 touched는 그대로 둔다', () => {
    const state: HomeSearchState = {
      ...regionState,
      bounds: { swLat: 35.1, swLng: 128.9, neLat: 35.3, neLng: 129.2 },
    };
    expect(homeSearchReducer(state, { type: 'auto-locate' })).toEqual({
      regionPrefix: null,
      manualRegionOverride: false,
      bounds: null,
      mapRevision: 3,
      touched: false,
    });
  });

  it.each([
    { name: '지역을 고른', state: { ...regionState, touched: true } },
    {
      name: '지역 선택 화면을 연',
      state: { ...regionState, regionPrefix: null, manualRegionOverride: true, touched: true },
    },
  ] satisfies Array<{ name: string; state: HomeSearchState }>)(
    '사용자가 $name 뒤에는 auto-locate가 상태를 바꾸지 않는다',
    ({ state }) => {
      expect(homeSearchReducer(state, { type: 'auto-locate' })).toEqual(state);
    },
  );
});

describe('resolveHomeView', () => {
  const base: HomeSearchState = {
    regionPrefix: null,
    manualRegionOverride: false,
    bounds: null,
    mapRevision: 0,
    touched: false,
  };

  it.each([
    { name: '지역 선택 화면을 열었고 지역이 없으면', state: { ...base, manualRegionOverride: true }, hasCoords: true, view: 'region-picker' },
    { name: '지역이 있으면 좌표가 있어도', state: { ...base, regionPrefix: '부산광역시' }, hasCoords: true, view: 'region' },
    {
      name: '지역이 있으면 manualRegionOverride여도',
      state: { ...base, regionPrefix: '부산광역시', manualRegionOverride: true },
      hasCoords: false,
      view: 'region',
    },
    { name: '지역도 override도 없고 좌표가 있으면', state: base, hasCoords: true, view: 'nearby' },
    { name: '지역도 override도 좌표도 없으면', state: base, hasCoords: false, view: 'region-picker' },
  ] satisfies Array<{ name: string; state: HomeSearchState; hasCoords: boolean; view: string }>)(
    '$name $view를 돌려준다',
    ({ state, hasCoords, view }) => {
      expect(resolveHomeView(state, hasCoords)).toBe(view);
    },
  );
});
