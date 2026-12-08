import type { FilterKey } from '../components/FilterBar';
import type { PlaceKind } from '../domain/types';
import type { MapBounds } from '../hooks/usePharmaciesInBounds';

// 주소 앞부분 일치 검색이라 정식 시도명을 쓴다.
export const DEFAULT_REGION = '서울특별시 강남구';

export const INITIAL_ACTIVE_FILTERS: FilterKey[] = ['openNow'];

export function resolveEntryState(pathname: string): { kind: PlaceKind; activeFilters: FilterKey[] } {
  switch (pathname.replace(/\/$/, '')) {
    case '/open':
      return { kind: 'pharmacy', activeFilters: ['openNow'] };
    case '/night':
      return { kind: 'pharmacy', activeFilters: ['night'] };
    case '/pet':
      return { kind: 'animal', activeFilters: INITIAL_ACTIVE_FILTERS };
    default:
      return { kind: 'pharmacy', activeFilters: INITIAL_ACTIVE_FILTERS };
  }
}

export type HomeSearchState = {
  regionPrefix: string | null;
  manualRegionOverride: boolean;
  bounds: MapBounds | null;
  mapRevision: number;
  // 사용자가 직접 지역이나 위치를 고른 뒤에는 권한 허용 상태의 조용한 복원이 덮어쓰지 않게 한다.
  touched: boolean;
};

export function createInitialHomeSearchState(savedRegion: string | null): HomeSearchState {
  return {
    regionPrefix: savedRegion ?? DEFAULT_REGION,
    manualRegionOverride: false,
    bounds: null,
    mapRevision: 0,
    touched: false,
  };
}

export type HomeSearchAction =
  | { type: 'open-region-picker' }
  | { type: 'select-region'; regionPrefix: string }
  | { type: 'set-bounds'; bounds: MapBounds }
  | { type: 'return-to-current-location' }
  | { type: 'auto-locate' };

function toCurrentLocation(state: HomeSearchState, touched: boolean): HomeSearchState {
  return {
    regionPrefix: null,
    manualRegionOverride: false,
    bounds: null,
    mapRevision: state.mapRevision + 1,
    touched,
  };
}

export function homeSearchReducer(state: HomeSearchState, action: HomeSearchAction): HomeSearchState {
  switch (action.type) {
    case 'open-region-picker':
      return { ...state, regionPrefix: null, manualRegionOverride: true, touched: true };
    case 'select-region':
      return { ...state, regionPrefix: action.regionPrefix, manualRegionOverride: false, touched: true };
    case 'set-bounds':
      return { ...state, bounds: action.bounds };
    case 'return-to-current-location':
      return toCurrentLocation(state, true);
    case 'auto-locate':
      // 복원은 사용자 조작이 아니므로 touched를 세우지 않는다.
      return state.touched ? state : toCurrentLocation(state, false);
  }
}

export type HomeView = 'region' | 'nearby' | 'region-picker';

export function resolveHomeView(state: HomeSearchState, hasCoords: boolean): HomeView {
  if (state.regionPrefix) return 'region';
  if (state.manualRegionOverride) return 'region-picker';
  return hasCoords ? 'nearby' : 'region-picker';
}
