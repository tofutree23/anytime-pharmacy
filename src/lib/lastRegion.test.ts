import { describe, expect, it } from 'vitest';
import { createLastRegion, type RegionStore } from './lastRegion';

function createMemoryStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const store: RegionStore = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
  return { store, data };
}

const throwingStore: RegionStore = {
  getItem: () => {
    throw new Error('read blocked');
  },
  setItem: () => {
    throw new Error('write blocked');
  },
};

describe('createLastRegion', () => {
  it('저장한 지역을 다시 읽으면 같은 값이 나온다', () => {
    const { store } = createMemoryStore();
    const lastRegion = createLastRegion(store);

    lastRegion.save('부산광역시 해운대구');

    expect(lastRegion.load()).toBe('부산광역시 해운대구');
  });

  it('같은 저장소를 쓰는 새 인스턴스도 저장한 값을 읽는다', () => {
    const { store } = createMemoryStore();
    createLastRegion(store).save('대구광역시 수성구');

    expect(createLastRegion(store).load()).toBe('대구광역시 수성구');
  });

  it('저장된 값이 없으면 null이다', () => {
    const { store } = createMemoryStore();

    expect(createLastRegion(store).load()).toBeNull();
  });

  it('저장된 값이 빈 문자열이면 null이다', () => {
    const { store } = createMemoryStore({ 'anytime-pharmacy:last-region': '' });

    expect(createLastRegion(store).load()).toBeNull();
  });

  it('저장소가 없으면 읽기는 null이고 쓰기는 예외를 던지지 않는다', () => {
    for (const none of [null, undefined]) {
      const lastRegion = createLastRegion(none);
      expect(() => lastRegion.save('서울특별시 강남구')).not.toThrow();
      expect(lastRegion.load()).toBeNull();
    }
  });

  it('읽기와 쓰기가 예외를 던져도 밖으로 나가지 않는다', () => {
    const lastRegion = createLastRegion(throwingStore);

    expect(() => lastRegion.save('서울특별시 강남구')).not.toThrow();
    expect(lastRegion.load()).toBeNull();
  });
});
