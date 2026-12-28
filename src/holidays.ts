const dates = new Set([
  // 2026년 공휴일 및 대체공휴일
  '2026-01-01', '2026-02-16', '2026-02-17', '2026-02-18', '2026-03-01', '2026-03-02',
  '2026-05-01', '2026-05-05', '2026-05-24', '2026-05-25', '2026-06-03', '2026-06-06',
  '2026-07-17', '2026-08-15', '2026-08-17', '2026-09-24', '2026-09-25', '2026-09-26',
  '2026-10-03', '2026-10-05', '2026-10-09', '2026-12-25',
  // 2027년 공휴일 및 대체공휴일
  '2027-01-01', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', '2027-03-01',
  '2027-05-01', '2027-05-03', '2027-05-05', '2027-05-13', '2027-06-06', '2027-07-17',
  '2027-07-19', '2027-08-15', '2027-08-16', '2027-09-14', '2027-09-15', '2027-09-16',
  '2027-10-03', '2027-10-04', '2027-10-09', '2027-10-11', '2027-12-25', '2027-12-27',
]);

const years = new Set([...dates].map((d) => d.slice(0, 4)));
const warned = new Set<string>();

const overrides = new Map<string, boolean>();
// 운영 대시보드에서 바꾼 날짜입니다. 시작할 때와 바뀔 때마다 DB 내용으로 교체합니다.
export function loadHolidayOverrides(rows: Iterable<[string, boolean]>) {
  overrides.clear();
  for (const [date, off] of rows) overrides.set(date, off);
}

// ponytail: 공휴일 표는 연 1회 수동 갱신이 필요합니다. 표에 없는 연도는 주말만 쉬는 날로 판정하고 연도별로 한 번 경고합니다.
export function isKoreanHoliday(date: string) {
  const override = overrides.get(date);
  if (override !== undefined) return override;
  // 매년 12월 31일은 회사 창립기념일 휴무입니다.
  if (date.endsWith('-12-31')) return true;
  const year = date.slice(0, 4);
  if (!years.has(year) && !warned.has(year)) {
    warned.add(year);
    console.warn(`공휴일 표에 ${year}년이 없습니다. src/holidays.ts를 갱신하세요`);
  }
  return dates.has(date);
}

// 기본 휴일과 변경한 날짜 중 today 이후만 날짜순으로 반환합니다.
export function listHolidays(today: string) {
  const defaults = [...dates, ...[...dates, today].map((date) => `${date.slice(0, 4)}-12-31`)];
  return [...new Set([...defaults, ...overrides.keys()])].filter((date) => date >= today).sort()
    .map((date) => ({ date, off: isKoreanHoliday(date), source: overrides.has(date) ? '변경' : '기본' }));
}
