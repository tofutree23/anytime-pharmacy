import { describe, expect, it, vi } from 'vitest';
import { createReviewRequester, type ReviewSdk } from './reviewRequest';

function createFakeSdk({
  isSupported = () => true,
  request = () => Promise.resolve(),
}: Partial<ReviewSdk> = {}) {
  return {
    isSupported: vi.fn(isSupported),
    request: vi.fn(request),
  };
}

// requestOnce가 동기로 던지지 않고, 돌려준 Promise도 거부되지 않는지 함께 확인한다.
async function expectSettlesQuietly(run: () => Promise<void>) {
  let result: Promise<void> | undefined;
  expect(() => {
    result = run();
  }).not.toThrow();
  await expect(result).resolves.toBeUndefined();
}

describe('createReviewRequester', () => {
  describe('지원 여부 (F2.E1.C1)', () => {
    it('지원하는 환경이면 request를 호출한다', async () => {
      const sdk = createFakeSdk();
      const requester = createReviewRequester(sdk);

      await requester.requestOnce();

      expect(sdk.request).toHaveBeenCalledTimes(1);
    });

    it('지원하지 않는 환경이면 request를 호출하지 않는다', async () => {
      const sdk = createFakeSdk({ isSupported: () => false });
      const requester = createReviewRequester(sdk);

      await requester.requestOnce();

      expect(sdk.request).not.toHaveBeenCalled();
    });

    it('isSupported가 예외를 던지면 request를 호출하지 않는다', async () => {
      const sdk = createFakeSdk({
        isSupported: () => {
          throw new Error('bridge missing');
        },
      });
      const requester = createReviewRequester(sdk);

      await requester.requestOnce();

      expect(sdk.request).not.toHaveBeenCalled();
    });
  });

  describe('세션당 1회 (F2.E1.C2)', () => {
    it('성공한 뒤 다시 눌러도 request는 1번만 호출된다', async () => {
      const sdk = createFakeSdk();
      const requester = createReviewRequester(sdk);

      await requester.requestOnce();
      await requester.requestOnce();
      await requester.requestOnce();

      expect(sdk.request).toHaveBeenCalledTimes(1);
    });

    it('첫 request가 끝나기 전에 연달아 눌러도 request는 1번만 호출된다', async () => {
      let finish: () => void = () => undefined;
      const sdk = createFakeSdk({
        request: () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      });
      const requester = createReviewRequester(sdk);

      const first = requester.requestOnce();
      const second = requester.requestOnce();
      expect(sdk.request).toHaveBeenCalledTimes(1);

      finish();
      await Promise.all([first, second]);
      await requester.requestOnce();

      expect(sdk.request).toHaveBeenCalledTimes(1);
    });

    it('컨트롤러 인스턴스마다 따로 센다', async () => {
      const sdk = createFakeSdk();

      await createReviewRequester(sdk).requestOnce();
      await createReviewRequester(sdk).requestOnce();

      expect(sdk.request).toHaveBeenCalledTimes(2);
    });
  });

  describe('예외를 내보내지 않음 (F2.E1.C3)', () => {
    it('isSupported가 예외를 던져도 던지거나 거부되지 않는다', async () => {
      const sdk = createFakeSdk({
        isSupported: () => {
          throw new Error('bridge missing');
        },
      });
      const requester = createReviewRequester(sdk);

      await expectSettlesQuietly(() => requester.requestOnce());
    });

    it('request가 동기로 예외를 던져도 던지거나 거부되지 않는다', async () => {
      const sdk = createFakeSdk({
        request: () => {
          throw new Error('bridge missing');
        },
      });
      const requester = createReviewRequester(sdk);

      await expectSettlesQuietly(() => requester.requestOnce());
      expect(sdk.request).toHaveBeenCalledTimes(1);
    });

    it('request가 거부된 Promise를 돌려도 던지거나 거부되지 않는다', async () => {
      const sdk = createFakeSdk({
        request: () => Promise.reject(new Error('review failed')),
      });
      const requester = createReviewRequester(sdk);

      await expectSettlesQuietly(() => requester.requestOnce());
      expect(sdk.request).toHaveBeenCalledTimes(1);
    });
  });

  describe('1회로 세지 않는 경우 (F2.E1.C4)', () => {
    it('미지원이었던 호출 뒤 지원되면 request를 호출한다', async () => {
      let supported = false;
      const sdk = createFakeSdk({ isSupported: () => supported });
      const requester = createReviewRequester(sdk);

      await requester.requestOnce();
      supported = true;
      await requester.requestOnce();

      expect(sdk.request).toHaveBeenCalledTimes(1);
    });

    it('isSupported가 예외를 던진 호출 뒤 지원되면 request를 호출한다', async () => {
      let shouldThrow = true;
      const sdk = createFakeSdk({
        isSupported: () => {
          if (shouldThrow) throw new Error('bridge missing');
          return true;
        },
      });
      const requester = createReviewRequester(sdk);

      await requester.requestOnce();
      shouldThrow = false;
      await requester.requestOnce();

      expect(sdk.request).toHaveBeenCalledTimes(1);
    });
  });

  describe('실패해도 다시 부르지 않음 (F2.E1.C5)', () => {
    it('request가 거부된 뒤에는 다시 호출하지 않는다', async () => {
      const sdk = createFakeSdk({
        request: () => Promise.reject(new Error('review failed')),
      });
      const requester = createReviewRequester(sdk);

      await requester.requestOnce();
      await requester.requestOnce();

      expect(sdk.request).toHaveBeenCalledTimes(1);
    });

    it('request가 동기로 예외를 던진 뒤에는 다시 호출하지 않는다', async () => {
      const sdk = createFakeSdk({
        request: () => {
          throw new Error('bridge missing');
        },
      });
      const requester = createReviewRequester(sdk);

      await requester.requestOnce();
      await requester.requestOnce();

      expect(sdk.request).toHaveBeenCalledTimes(1);
    });
  });
});
