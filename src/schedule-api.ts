import { chmodSync, rmSync } from 'node:fs';
import http from 'node:http';
import express from 'express';
import { listHolidays, loadHolidayOverrides } from './holidays.js';

export type ScheduleItem = { id: string; room: number; hint: string; label: string; time: string; enabled: boolean; min: string; max: string };
export interface ScheduleStore {
  listSchedules(): ScheduleItem[];
  saveSchedule(id: string, time: string, enabled: boolean): void;
  holidayOverrides(): [string, boolean][];
  setHolidayOverride(date: string, off: boolean): void;
  deleteHolidayOverride(date: string): void;
}

// 대화방 ID 전체를 내보내지 않고, 방을 구분할 수 있는 앞부분 8자만 사용합니다.
export const roomHint = (conversationId: string) => conversationId.replace(/^19:(?:meeting_)?/, '').slice(0, 8);

const isDate = (date: string) => {
  const time = /^\d{4}-\d\d-\d\d$/.test(date) ? Date.parse(date) : NaN;
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(date);
};
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const onOff = (enabled: boolean) => enabled ? '켜짐' : '꺼짐';

// 운영 대시보드용 API입니다. 인증이 없으므로 공개 Express 앱에 연결하지 않고 유닉스 소켓에서만 제공합니다.
export function createScheduleApp(store: ScheduleStore, parseTime: (id: string, time: string) => string | null) {
  const app = express();
  const fail = (res: express.Response, status: number, error: string) => void res.status(status).json({ error });
  app.use(express.json({ limit: '1kb' }));

  app.get('/schedules', (_req, res) => void res.json({ items: store.listSchedules(), holidays: listHolidays(today()) }));

  app.put('/schedules/:id', (req, res) => {
    const item = store.listSchedules().find(({ id }) => id === req.params.id);
    if (!item) return fail(res, 404, '스케줄을 찾을 수 없습니다.');
    const { time, enabled } = req.body ?? {};
    if (typeof enabled !== 'boolean') return fail(res, 400, '켜기 또는 끄기 값이 필요합니다.');
    const value = typeof time === 'string' ? parseTime(item.id, time) : null;
    if (!value) return fail(res, 400, `시각은 ${item.min}부터 ${item.max}까지 HH:MM 형식으로 입력해 주세요.`);
    store.saveSchedule(item.id, value, enabled);
    console.log(`[대시보드] 스케줄 ${item.id} 변경: ${item.time} ${onOff(item.enabled)} → ${value} ${onOff(enabled)}`);
    res.json({ ok: true });
  });

  app.put('/holidays/:date', (req, res) => {
    const { date } = req.params, off = req.body?.off;
    if (!isDate(date) || date < today()) return fail(res, 400, '오늘 이후의 날짜를 YYYY-MM-DD 형식으로 입력해 주세요.');
    if (typeof off !== 'boolean') return fail(res, 400, '쉬는 날 여부가 필요합니다.');
    store.setHolidayOverride(date, off);
    loadHolidayOverrides(store.holidayOverrides());
    console.log(`[대시보드] ${date} ${off ? '쉬는 날' : '발송하는 날'}로 변경`);
    res.json({ ok: true });
  });

  app.delete('/holidays/:date', (req, res) => {
    const { date } = req.params;
    if (!isDate(date)) return fail(res, 400, '날짜는 YYYY-MM-DD 형식으로 입력해 주세요.');
    store.deleteHolidayOverride(date);
    loadHolidayOverrides(store.holidayOverrides());
    console.log(`[대시보드] ${date} 휴일 기본값 복원`);
    res.json({ ok: true });
  });

  app.use((_req, res) => fail(res, 404, '요청한 주소를 찾을 수 없습니다.'));
  app.use((error: { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (error.status && error.status < 500) return fail(res, error.status, '요청 형식이 올바르지 않습니다.');
    console.error('[대시보드] 스케줄 API 오류:', error);
    fail(res, 500, '요청을 처리하지 못했습니다.');
  });
  return app;
}

// 소켓을 만들지 못해도 알림은 계속 보내야 하므로 오류만 기록합니다.
export function serveSchedules(app: http.RequestListener, path: string) {
  const failed = (error: unknown) => console.error('[대시보드] 스케줄 API를 시작하지 못했습니다. 알림은 계속 보냅니다:', error);
  const server = http.createServer(app).on('error', failed);
  try {
    // 비정상 종료로 소켓 파일이 이미 있으면 listen이 실패하므로 먼저 삭제합니다.
    rmSync(path, { force: true });
    server.listen(path, () => {
      // 대시보드는 다른 사용자(uid 1000)로 실행되므로 쓰기 권한이 있어야 연결할 수 있습니다.
      try { chmodSync(path, 0o666); } catch (error) { failed(error); }
    });
  } catch (error) { failed(error); }
  return server;
}
