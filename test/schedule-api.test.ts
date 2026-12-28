import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { birthdaysFor, dayHint, isBusinessDay, nextBusinessDay } from '../src/calendar.js';
import { isKoreanHoliday, listHolidays, loadHolidayOverrides } from '../src/holidays.js';
import { mentionReply, parseSendTime } from '../src/index.js';
import { createScheduleApp, serveSchedules } from '../src/schedule-api.js';
import { runScheduledTasks } from '../src/scheduler.js';
import { Store } from '../src/store.js';

const dir = mkdtempSync(join(tmpdir(), 'sched-'));
const socketPath = join(dir, 'bot.sock');
after(() => { loadHolidayOverrides([]); rmSync(dir, { recursive: true, force: true }); });

function call(method: string, path: string, body?: unknown) {
  return new Promise<{ status: number; body: any }>((resolve, reject) => {
    const req = http.request({ socketPath, method, path, agent: false, headers: { 'Content-Type': 'application/json' } }, async (res) => {
      let text = '';
      for await (const chunk of res) text += chunk;
      resolve({ status: res.statusCode!, body: JSON.parse(text) });
    }).on('error', reject);
    req.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
  });
}

test('스케줄 API: 조회, 변경, 검증, 휴일', async (t) => {
  t.mock.method(console, 'log', () => {});
  const store = Store.open(':memory:');
  store.activateConversation('19:meeting_abcdefghijkl@thread.v2', { secret: 'reference' });
  writeFileSync(socketPath, ''); // 비정상 종료로 소켓 파일이 이미 있는 경우
  const server = serveSchedules(createScheduleApp(store, (_id, time) => parseSendTime(time)), socketPath);
  t.after(() => server.close());
  await once(server, 'listening');
  assert.equal(statSync(socketPath).mode & 0o777, 0o666);

  const first = (await call('GET', '/schedules')).body;
  assert.deepEqual(first.items, [{ id: '1', room: 1, hint: 'abcdefgh', label: '운세', time: '09:00', enabled: true, min: '07:00', max: '18:00' }]);
  assert.doesNotMatch(JSON.stringify(first), /thread|reference/);
  for (let m = 0; m < 1440; m++) {
    const time = new Date(m * 60_000).toISOString().slice(11, 16);
    assert.equal(parseSendTime(time) !== null, time >= first.items[0].min && time <= first.items[0].max, time);
  }

  assert.equal((await call('PUT', '/schedules/1', { time: '10:30', enabled: false })).status, 200);
  assert.deepEqual(store.listSchedules().map(({ time, enabled }) => [time, enabled]), [['10:30', false]]);
  for (const body of [{ time: '18:01', enabled: true }, { time: '', enabled: true }, { time: 900, enabled: true }, { time: '09:00' }, { time: '09:00', enabled: 'true' }, [], '{']) {
    const res = await call('PUT', '/schedules/1', body);
    assert.equal(res.status, 400); assert.match(res.body.error, /[가-힣]/);
  }
  assert.equal((await call('PUT', '/schedules/1', { time: 'x'.repeat(2000), enabled: true })).status, 413);
  for (const id of ['2', '1:lunch', 'x']) assert.equal((await call('PUT', `/schedules/${id}`, { time: '09:00', enabled: true })).status, 404);

  assert.equal((await call('PUT', '/holidays/2099-03-03', { off: true })).status, 200);
  assert.equal(isKoreanHoliday('2099-03-03'), true);
  assert.deepEqual((await call('GET', '/schedules')).body.holidays.at(-1), { date: '2099-03-03', off: true, source: '변경' });
  assert.deepEqual(store.holidayOverrides(), [['2099-03-03', true]]);
  assert.equal((await call('DELETE', '/holidays/2099-03-03')).status, 200);
  assert.deepEqual(store.holidayOverrides(), []);
  for (const date of ['2099-02-30', '2099-13-01', '2020-01-01', '2099-1-1', 'x']) assert.equal((await call('PUT', `/holidays/${date}`, { off: true })).status, 400, date);
  assert.equal((await call('PUT', '/holidays/2099-03-03', { off: 1 })).status, 400);
  assert.equal((await call('DELETE', '/holidays/x')).status, 400);
  assert.equal((await call('GET', '/none')).status, 404);
});

test('소켓을 만들지 못해도 오류만 기록한다', async (t) => {
  const error = t.mock.method(console, 'error', () => {});
  serveSchedules((_req, res) => void res.end(), join(dir, 'none', 'bot.sock'));
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(error.mock.callCount(), 1);
});

test('켜기/끄기 열이 없던 이전 DB도 자료를 유지한 채 열린다', () => {
  const path = join(dir, 'old.sqlite');
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE conversation (id INTEGER PRIMARY KEY, teams_conversation_id TEXT UNIQUE NOT NULL, reference_json TEXT, send_time TEXT NOT NULL DEFAULT '09:00');
    INSERT INTO conversation VALUES (1, 'c1', '{}', '10:15');`);
  old.close();
  Store.open(path).close();
  const store = Store.open(path);
  store.activateConversation('c2', {});
  assert.deepEqual(store.listSchedules().map(({ id, time, enabled }) => [id, time, enabled]), [['1', '10:15', true], ['2', '09:00', true]]);
  store.close();
});

test('꺼진 대화방에는 보내지 않고, 발송 직전에도 다시 확인한다', async () => {
  const store = Store.open(':memory:'), sent: string[] = [];
  for (const id of ['c1', 'c2', 'c3']) store.activateConversation(id, { conversation: { id } });
  store.saveSchedule('3', '09:00', false);
  const adapter = { async continueConversation(_appId: string, reference: any, run: (context: any) => Promise<void>) {
    // c1에 보내는 동안 c2 알림을 끕니다.
    store.saveSchedule('2', '09:00', false);
    await run({ async sendActivity() { sent.push(reference.conversation.id); return { id: 'm' }; } });
  } } as Parameters<typeof runScheduledTasks>[0];
  const tick = () => runScheduledTasks(adapter, 'app', store, { env: {}, iconUrl: 'u' }, new Date('2026-11-27T09:00:30+09:00'));
  await tick(); await tick();
  assert.deepEqual(sent, ['c1']);
});

test('꺼진 알림은 답변에 표시하고, 시각을 바꿔도 다시 켜지 않는다', () => {
  const store = Store.open(':memory:');
  store.activateConversation('c1', {});
  const reply = (text: string) => (mentionReply(store, 'c1', text, new Date(), 'u') as { text: string }).text;
  assert.doesNotMatch(reply('시간'), /꺼져/);
  store.saveSchedule('1', '09:00', false);
  for (const text of ['시간', '도움말', '시간 9:30']) assert.match(reply(text), /지금은 쪽지가 꺼져 있어요/);
  assert.equal(store.isEnabled('c1'), false);
});

test('휴일 변경은 발송, 요일 문구, 다음 업무일, 생일에 함께 반영된다', (t) => {
  t.after(() => loadHolidayOverrides([]));
  assert.equal(isKoreanHoliday('2028-12-31'), true); // 공휴일 표에 없는 연도의 창립기념일
  loadHolidayOverrides([['2026-12-25', false], ['2026-12-31', false], ['2026-11-26', true], ['2026-11-28', false]]);
  assert.deepEqual(['2026-12-25', '2026-12-31', '2026-11-26', '2026-11-28'].map(isBusinessDay), [true, true, false, false]);
  assert.equal(dayHint('2026-11-27'), '연휴 다음 날');
  assert.equal(dayHint('2026-12-28'), '월요일');
  assert.equal(nextBusinessDay('2026-11-25'), '2026-11-27');
  assert.deepEqual(birthdaysFor('2026-11-25', [{ name: '홍길동', monthDay: '11-26' }])?.ahead, ['홍길동']);
  assert.deepEqual(listHolidays('2026-12-26')[0], { date: '2026-12-31', off: false, source: '변경' });
});
