import { TopNavigation, TopNavigationBackButton, Paragraph } from '@toss/tds-mobile';
import type { AnimalPharmacy } from '../domain/types';
import { ComplianceNotice } from '../components/ComplianceNotice';
import { reviewRequest } from '../lib/reviewRequest';

type AnimalPharmacyDetailPageProps = {
  pharmacy: AnimalPharmacy;
  onBack: () => void;
};

export function AnimalPharmacyDetailPage({ pharmacy, onBack }: AnimalPharmacyDetailPageProps) {
  return (
    <div>
      <TopNavigation
        leading={<TopNavigationBackButton onClick={onBack} aria-label="뒤로 가기" />}
        content={pharmacy.name}
      />
      <Paragraph typography="st11" style={{ padding: '8px 16px' }}>{pharmacy.address}</Paragraph>
      {pharmacy.phone && (
        // 기본 동작(전화 걸기)을 막지 않고 리뷰 요청만 덧붙인다
        <a href={`tel:${pharmacy.phone}`} onClick={() => void reviewRequest.requestOnce()}>
          <Paragraph typography="st11" color="blue500" style={{ padding: '0 16px 8px' }}>
            {pharmacy.phone}
          </Paragraph>
        </a>
      )}
      <Paragraph typography="st11" color="#6b7684" style={{ padding: '8px 16px' }}>
        동물약국은 영업시간 정보가 제공되지 않아요. 방문 전 전화로 확인해 주세요.
      </Paragraph>
      <ComplianceNotice />
      <Paragraph typography="st11" color="grey500" style={{ padding: '8px 16px' }}>
        {pharmacy.source} · {new Date(pharmacy.updatedAt).toLocaleString('ko-KR')} 기준
      </Paragraph>
    </div>
  );
}
