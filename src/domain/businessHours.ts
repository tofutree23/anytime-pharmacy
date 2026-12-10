import type { DayHours, DutyTime } from './types';
import { isKoreanHoliday } from './koreanHolidays';

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

// 한국의 현재 UTC+9 기준으로 옮긴 뒤 UTC getter로 호스트 타임존의 영향을 피한다.
function kstClock(now: Date): Date {
  return new Date(now.getTime() + KST_OFFSET_MS);
}

function dutyKeyForKstClock(clock: Date): keyof DutyTime {
  return isKoreanHoliday(clock.getUTCFullYear(), clock.getUTCMonth() + 1, clock.getUTCDate())
    ? 'holiday'
    : DAY_KEYS[clock.getUTCDay()];
}

// 공휴일을 포함해 오늘 영업시간에 쓰는 행과 상세 화면에서 강조할 행을 일치시킨다.
export function getTodayDutyKey(now: Date): keyof DutyTime {
  return dutyKeyForKstClock(kstClock(now));
}

function todayHours(dutyTime: DutyTime, now: Date): DayHours | null {
  return dutyTime[getTodayDutyKey(now)];
}

function toMinutes(hhmm: string): number {
  const hours = Number(hhmm.slice(0, 2));
  const minutes = Number(hhmm.slice(2, 4));
  return hours * 60 + minutes;
}

// 공공데이터의 자정 넘김 표기는 두 가지가 섞여 있다: close를 open보다 작은 값으로
// "감싸서" 표기(예: 22:00~02:00 → close="0200")하거나, close를 24를 넘겨 그대로
// 이어 쓰는 표기(예: 22:00~01:00 → close="2500", 심지어 "3000"=06:00까지도 있다).
// 실제 DB(25,267건)에서 후자가 1,124건 확인됐다 — close<open만으로 자정 넘김을
// 판정하면 close가 2400 이상인 이 케이스들이 전부 "영업 종료"로 잘못 판정된다.
function crossesMidnight(openMinutes: number, closeMinutes: number): boolean {
  return closeMinutes >= 24 * 60 || closeMinutes < openMinutes;
}

// close가 24:00을 넘겨 표기된 경우(예: "2500" = 다음날 01:00) 실제 다음날 기준
// 분 단위로 정규화한다. close<open으로 감싸는 표기는 이미 다음날 기준 값이라 그대로 둔다.
function normalizeNextDayClose(closeMinutes: number): number {
  return closeMinutes >= 24 * 60 ? closeMinutes - 24 * 60 : closeMinutes;
}

/**
 * 어제 시작한 자정 넘김 shift가 현재까지 이어지고 있는지 확인한다.
 * 어제 영업시간이 자정을 넘기면 그 shift는 어제 open부터 오늘 close까지 이어지므로,
 * 현재가 (정규화한) 어제의 close 이전이면 영업중이다.
 */
function isCoveredByYesterdayOvernight(dutyTime: DutyTime, clock: Date, current: number): boolean {
  const yesterdayKey = dutyKeyForKstClock(new Date(clock.getTime() - DAY_MS));
  const yesterdayHour = dutyTime[yesterdayKey];
  if (!yesterdayHour) return false;

  const yesterdayOpen = toMinutes(yesterdayHour.open);
  const yesterdayClose = toMinutes(yesterdayHour.close);

  if (!crossesMidnight(yesterdayOpen, yesterdayClose)) return false;

  const nextDayClose = normalizeNextDayClose(yesterdayClose);
  return nextDayClose > 0 && current <= nextDayClose;
}

export function getOpeningStatus(dutyTime: DutyTime, now: Date): 'open' | 'closed' | 'unknown' {
  const clock = kstClock(now);
  const current = clock.getUTCHours() * 60 + clock.getUTCMinutes();
  const key = dutyKeyForKstClock(clock);
  const hours = dutyTime[key];

  // 1) 오늘 자체 영업시간으로 커버되는지 먼저 확인한다.
  if (hours) {
    if (isAllDaySchedule(hours)) return 'open';

    const open = toMinutes(hours.open);
    const close = toMinutes(hours.close);

    if (crossesMidnight(open, close)) {
      // 오늘이 자정을 넘기는 경우 (예: 22:00 ~ 02:00, 또는 close="2500"으로 표기된 22:00~01:00).
      // 이 shift는 오늘 open부터 내일 close까지이므로 open 이후면 영업중.
      if (current >= open) return 'open';
    } else if (current >= open && current <= close) {
      // 같은 날짜 안에서 끝나는 정상 영업시간
      return 'open';
    }
  }

  // 2) 오늘 영업시간이 없거나 아직 시작 전(또는 이미 종료)이라면,
  //    어제 시작한 자정 넘김 shift가 아직 이어지는지 확인한다.
  //    오늘 영업시간이 자정을 넘기는지 여부와 무관하게 동일하게 적용한다.
  //    (예: 월 22:00~02:00, 화 09:00~18:00 → 화요일 01:00은 영업중)
  if (isCoveredByYesterdayOvernight(dutyTime, clock, current)) return 'open';
  return key === 'holiday' && !hours ? 'unknown' : 'closed';
}

export function isOpenNow(dutyTime: DutyTime, now: Date): boolean {
  return getOpeningStatus(dutyTime, now) === 'open';
}

export function isNightHours(dutyTime: DutyTime, now: Date, nightStartHHmm = '2200'): boolean {
  const hours = todayHours(dutyTime, now);
  if (!hours) return false;

  const nightStart = toMinutes(nightStartHHmm);
  const close = toMinutes(hours.close);

  // 마감 시간이 심야 기준 이후(또는 자정을 넘김)면 심야 영업으로 간주
  return isAllDaySchedule(hours) || close >= nightStart || close < toMinutes(hours.open);
}

export function isHolidayOpen(dutyTime: DutyTime): boolean {
  return dutyTime.holiday !== null;
}

// 공공데이터에서 24시간 운영은 두 가지 표기가 섞여 있다: "0000~2400"과 "0000~0000"
// (둘 다 자정부터 다음 자정까지, 즉 하루 종일이라는 뜻). 실제 DB(25,267건)를 조회해
// 확인한 값으로, 하나만 잡으면 표기가 다른 절반이 필터에서 누락된다. 심야 영업(마감이
// 늦은 정도)과는 별개 개념이라 별도 필터로 구분한다 — 22시 마감도 "심야 영업"이지만
// "24시간 영업"은 아니다.
function isAllDaySchedule(hours: DayHours): boolean {
  return hours.open === '0000' && (hours.close === '2400' || hours.close === '0000');
}

export function is24Hours(dutyTime: DutyTime, now: Date): boolean {
  const hours = todayHours(dutyTime, now);
  return hours !== null && isAllDaySchedule(hours);
}
