import assert from 'node:assert/strict';
import test from 'node:test';
import { birthdaysFor, dayHint, isBusinessDay, kstParts, nextBusinessDay, parseBirthdays, roomBirthdays } from '../src/calendar.js';

test('업무일과 날짜 힌트', () => {
  assert.equal(isBusinessDay('2026-11-28'), false);          // 토
  assert.equal(isBusinessDay('2026-12-25'), false);          // 공휴일
  assert.equal(nextBusinessDay('2026-12-11'), '2026-12-14');
  assert.equal(dayHint('2026-11-27'), '금요일');
  assert.equal(dayHint('2026-11-30'), '월요일');
  assert.equal(dayHint('2026-12-31'), '올해 마지막 업무일');
  assert.equal(dayHint('2027-01-04'), '새해 첫 업무일');
  assert.equal(dayHint('2026-12-28'), '연휴 다음 날');        // 12-25 금 공휴일 뒤 월요일
  assert.equal(dayHint('2026-11-26'), null);
});
test('KST 변환은 서버 시간대와 무관', () => {
  assert.deepEqual(kstParts(new Date('2026-11-27T00:00:30Z')), { date: '2026-11-27', time: '09:00', weekday: 5 });
});
test('BIRTHDAYS 파싱은 잘못된 항목을 건너뜀', () => {
  assert.deepEqual(parseBirthdays(' 홍길동:12-12 , 김철수:02-29\r,,홍길동:13-40,콜론없음, 김철수:7-5'),
    [{ name: '홍길동', monthDay: '12-12' }, { name: '김철수', monthDay: '02-29' }]);
  assert.deepEqual(parseBirthdays(undefined), []);
  // 연도는 선택이고, 연도가 있으면 그해 달력으로 검사한다
  assert.deepEqual(parseBirthdays('홍길동:1987-06-24,김철수:1999-02-29,김철수:2000-02-29,홍길동:87-06-24'),
    [{ name: '홍길동', monthDay: '06-24', year: 1987 }, { name: '김철수', monthDay: '02-29', year: 2000 }]);
});
test('대화방별 생일 명단', () => {
  const rooms = roomBirthdays({
    BIRTHDAYS_TEAM: ' 19:a@thread.v2 | 홍길동:1987-06-24,김철수:12-12',
    BIRTHDAYS_CLUB: '19:b@thread.v2|홍길동:1987-06-24',
    BIRTHDAYS_MORE: '19:b@thread.v2|김철수:03-01',
    BIRTHDAYS: '홍길동:01-01', BIRTHDAYS_BAD: '구분자없음', OTHER: '19:c|홍길동:01-01',
  });
  assert.deepEqual([...rooms.keys()], ['19:a@thread.v2', '19:b@thread.v2']);
  assert.deepEqual(rooms.get('19:a@thread.v2')!.map((b) => b.name), ['홍길동', '김철수']);
  assert.deepEqual(rooms.get('19:b@thread.v2'), [{ name: '홍길동', monthDay: '06-24', year: 1987 }, { name: '김철수', monthDay: '03-01' }]);
});
test('생일 대상', () => {
  const list = [{ name: '홍길동', monthDay: '12-12' }, { name: '김철수', monthDay: '12-13' }];
  const near = [{ name: '홍길동', monthDay: '11-27' }, { name: '김철수', monthDay: '12-13' }];
  assert.deepEqual(birthdaysFor('2026-12-11', list), { today: [], ahead: ['홍길동', '김철수'], when: '주말에' });
  assert.deepEqual(birthdaysFor('2026-11-27', near), { today: ['홍길동'], ahead: [], when: null });
  assert.deepEqual(birthdaysFor('2026-12-24', [{ name: '홍길동', monthDay: '12-25' }]), { today: [], ahead: ['홍길동'], when: '내일은' });
  assert.equal(birthdaysFor('2026-11-26', near), null);
  assert.deepEqual(birthdaysFor('2026-12-11', [{ name: '홍길동', monthDay: '12-12' }]), { today: [], ahead: ['홍길동'], when: '내일은' });
  assert.deepEqual(birthdaysFor('2027-02-26', [{ name: '김철수', monthDay: '02-29' }]), { today: [], ahead: ['김철수'], when: '주말에' }); // 평년이라 2/28(일)
});
test('공휴일 표에 없는 연도는 연도별로 한 번만 경고', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(isBusinessDay('2026-12-24'), true);            // 표에 있는 연도
  assert.equal(warn.mock.callCount(), 0);
  assert.equal(isBusinessDay('2028-03-01'), true);            // 표가 없어 주말만 쉬는 날로 판정
  assert.equal(isBusinessDay('2028-03-02'), true);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0].arguments[0]), /2028년/);
});
