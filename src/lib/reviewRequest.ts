import { Review } from '@apps-in-toss/web-framework';

// fullScreenAd와 같은 이유로 SDK를 주입받는다. 토스 앱 밖에는 네이티브 브리지가 없다.
export type ReviewSdk = {
  isSupported: () => boolean;
  request: () => Promise<void>;
};

export function createReviewRequester(sdk: ReviewSdk) {
  let requested = false;

  // 전화 걸기 클릭 핸들러에서 부르므로 절대 던지거나 거부되지 않아야 한다.
  async function requestOnce(): Promise<void> {
    if (requested) return;
    try {
      // 미지원이나 지원 확인 실패는 요청한 것이 아니라서, 다음 클릭에서 다시 시도한다.
      if (!sdk.isSupported()) return;
    } catch {
      return;
    }
    // await 전에 세워야 첫 요청이 끝나기 전의 연속 클릭도 막는다. 실패해도 되돌리지 않는다.
    requested = true;
    try {
      await sdk.request();
    } catch (error) {
      console.error('리뷰 요청 실패:', error);
    }
  }

  return { requestOnce };
}

export const reviewRequest = createReviewRequester({
  isSupported: () => Review.request.isSupported(),
  request: () => Review.request(),
});
