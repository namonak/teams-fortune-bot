import { birthdayKind, birthdaysFor, type Birthday, type DayHint } from './calendar.js';
import { ANIMALS, seeded, yearGanji, zodiacOf, type DayFacts, type Relation } from './domain.js';
import { BIRTHDAY_FIELD, type DayTexts } from './llm.js';
import { BIRTHDAY } from './templates.js';

// 'HH:MM' → '오전 9시 30분'
export function timeLabel(hhmm: string) {
  const h = Number(hhmm.slice(0, 2)), m = Number(hhmm.slice(3, 5));
  return `${h < 12 ? '오전' : '오후'} ${h > 12 ? h - 12 : h}시${m ? ` ${m}분` : ''}`;
}
export const helpText = (sendTime: string) => [
  `저… 쓱부엉이에요… 평일 ${timeLabel(sendTime)}에 띠별 운세 쪽지를 두고 가요…`,
  '',
  '- `@쓱부엉` 또는 `@쓱부엉 오늘`: 오늘 쪽지 다시 보기',
  '- `@쓱부엉 시간 9:30`: 이 대화방의 쪽지 시각 바꾸기(07:00~18:00)',
  '- `@쓱부엉 시간`: 지금 쪽지 시각 보기',
  '- `@쓱부엉 도움말`: 이 안내',
  '',
  '재미로만 봐 주세요… 🦉💨',
].join('\n');
export const NOT_YET_TEXT = '오늘 쪽지는… 아직이에요… 🦉💨';
export const greetingText = (sendTime: string) => `저… 평일 ${timeLabel(sendTime)}에 쪽지 두고 갈게요… 🦉💨`;
export const timeSetText = (sendTime: string, who: string) => `${who ? `${who}님 말씀대로… ` : ''}앞으로 평일 ${timeLabel(sendTime)}에 쪽지 둘게요… 🦉💨`;
export const timeShowText = (sendTime: string) => `지금은 평일 ${timeLabel(sendTime)}에 쪽지를 두고 가요… 바꾸려면 \`@쓱부엉 시간 9:30\`처럼 불러 주세요… 🦉💨`;
export const OFF_NOTE = '\n\n그런데… 지금은 쪽지가 꺼져 있어요… 관리자가 다시 켜 주면 둘게요… 🦉💨';
export const TIME_FORMAT_TEXT = '저… 시각은 07:00~18:00 사이로 `@쓱부엉 시간 9:30`처럼 적어 주세요… 🦉💨';

const WEEKDAYS = '일월화수목금토';

const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);

// 별 개수마다 점수 구간이 있고, 구간 안의 값은 날짜·띠·항목으로 정합니다.
const SCORE_BANDS = [[0, 0], [40, 54], [55, 69], [70, 79], [80, 89], [90, 100]];
export const score = (n: number, key: string) => seeded(`${key}:score`, SCORE_BANDS[n][0], SCORE_BANDS[n][1]);
const starColor = (n: number) => n >= 4 ? 'Good' : n <= 2 ? 'Attention' : 'Warning';

// 카드의 「점수로 보기」·「별로 보기」 버튼이 서로 바꿔 보여 줄 요소들(누른 사람 화면에서만 바뀝니다)
const VIEW_IDS = ANIMALS.flatMap((_, i) => [`s${i}`, `p${i}`, `ds${i}`, `dp${i}`]);
const viewButton = (id: string, title: string, visible: boolean) => ({
  type: 'ActionSet', id, isVisible: visible, spacing: 'Small',
  actions: [{ type: 'Action.ToggleVisibility', title, targetElements: [...VIEW_IDS, 'toScore', 'toStar'] }],
});

// 받침이 있으면 '과', 없으면 '와'(뱀과, 쥐와)
const withGwa = (word: string) => word + ((word.charCodeAt(word.length - 1) - 0xac00) % 28 ? '과' : '와');

// 뜻을 먼저 쉬운 말로 쓰고, 전통 궁합 용어는 궁금한 분만 보도록 괄호로 둡니다.
function why(rel: Relation, day: string) {
  if (rel === '오늘의 띠') return `오늘은 바로 내 띠인 ${day}의 날이에요…`;
  const reasons: Record<Exclude<Relation, '오늘의 띠'>, string> = {
    육합: `${withGwa(day)} 단짝 띠라 술술 풀리는 날이에요… (육합)`,
    삼합: `${withGwa(day)} 손발이 잘 맞는 띠예요… (삼합)`,
    보통: `${withGwa(day)}는 무난한 사이라 평범한 하루예요…`,
    '형·해': `${withGwa(day)} 살짝 삐걱대는 띠라 말조심하면 좋아요… (형·해)`,
    충: `${withGwa(day)} 정반대 띠라 부딪히기 쉬워요… 쉬어 가세요… (충)`,
  };
  return `오늘은 ${day}날… ${reasons[rel]}`;
}

function subtitle(hint: DayHint | null, year: number) {
  const lead: Record<DayHint, string> = {
    금요일: '금요일이에요… 칼퇴운부터 보세요…',
    월요일: '월요일이에요… 주말 잘 보내셨어요…',
    '연휴 다음 날': '연휴 잘 보내셨어요…',
    '올해 마지막 업무일': '올해 마지막 쪽지예요…',
    '새해 첫 업무일': `새해 첫 쪽지예요… ${yearGanji(year).name}년이에요…`,
  };
  return `${hint ? lead[hint] : '저… 두고 갈게요…'} 자기 띠를 누르면 펼쳐져요…`;
}

// 대화방 명단으로 생일 쪽지를 만듭니다. 그 종류의 문장이 저장본에 없으면(운세 생성 뒤 명단이 바뀐 경우) 템플릿 문장을 씁니다.
function birthdayBox(date: string, birthdays: Birthday[], texts: DayTexts) {
  const b = birthdaysFor(date, birthdays);
  if (!b) return [];
  const field = BIRTHDAY_FIELD[birthdayKind(b)];
  const text = texts[field] ?? BIRTHDAY[seeded(`${date}:${field}`, 0, BIRTHDAY.length - 1)];
  const list = (names: string[]) => names.map((n) => `**${n}**님`).join(', ');
  const lines: string[] = [];
  if (b.today.length) lines.push(`오늘은 ${list(b.today)} 생일이에요…`);
  if (b.ahead.length) lines.push(`${b.when} ${list(b.ahead)} 생일이 있어요… ${b.when === '내일은' ? '하루 일찍' : '미리'} 두고 가요…`);
  return [{
    type: 'Container', style: 'emphasis', spacing: 'Medium',
    items: [
      { type: 'TextBlock', text: '🎂 생일 쪽지', weight: 'Bolder' },
      { type: 'TextBlock', text: lines.join(' '), wrap: true },
      { type: 'TextBlock', text, wrap: true },
    ],
  }];
}

// 구조와 ID는 시안 docs/superpowers/specs/mockup/index.html의 card 객체를 따릅니다.
// birthdays는 이 카드를 받는 대화방의 생일 명단입니다.
export function buildFortuneCard(facts: DayFacts, texts: DayTexts, iconUrl: string, birthdays: Birthday[] = []): Record<string, unknown> {
  const [year, month, day] = facts.date.split('-').map(Number);
  const dayAnimal = ANIMALS[facts.dayBranch];

  const rowItems = facts.rows.flatMap((r, i) => {
    const people = birthdays.filter((b) => zodiacOf(b) === r.animal).map((b) => `${b.name}님`);
    const key = (item: string) => `${facts.date}:${r.animal}:${item}`;
    const detailFacts = (fmt: (n: number, item: string) => string) => [
      { title: '💬 회의운', value: fmt(r.meeting, 'meeting') },
      { title: '🍚 점심운', value: fmt(r.lunch, 'lunch') },
      { title: '🏃 칼퇴운', value: fmt(r.leave, 'leave') },
      { title: '🍽️ 행운 메뉴', value: r.menu },
      { title: '🎨 행운의 색', value: r.color },
    ];
    return [
      {
        type: 'Container', id: `row${i}`, separator: true, spacing: 'Small',
        selectAction: { type: 'Action.ToggleVisibility', targetElements: [`d${i}`, `open${i}`, `close${i}`] },
        items: [{ type: 'ColumnSet', columns: [
          { type: 'Column', width: '52px', items: [{ type: 'TextBlock', text: ANIMALS[r.animal], weight: 'Bolder' }] },
          { type: 'Column', width: 'auto', items: [
            { type: 'TextBlock', id: `s${i}`, text: stars(r.stars), color: starColor(r.stars) },
            { type: 'TextBlock', id: `p${i}`, text: `${score(r.stars, key('total'))}점`, color: starColor(r.stars), isVisible: false, spacing: 'None' },
          ] },
          { type: 'Column', width: 'stretch', items: [{ type: 'TextBlock', text: texts.rows[i].line, wrap: true }] },
          { type: 'Column', width: 'auto', items: [
            { type: 'TextBlock', id: `open${i}`, text: '▾', isSubtle: true },
            { type: 'TextBlock', id: `close${i}`, text: '▴', isSubtle: true, isVisible: false, spacing: 'None' },
          ] },
        ] }],
      },
      {
        type: 'Container', id: `d${i}`, isVisible: false, style: 'emphasis', spacing: 'None',
        items: [
          { type: 'FactSet', id: `ds${i}`, facts: detailFacts((n) => stars(n)) },
          { type: 'FactSet', id: `dp${i}`, isVisible: false, spacing: 'None', facts: detailFacts((n, item) => `${score(n, key(item))}점`) },
          { type: 'TextBlock', text: texts.rows[i].extra, wrap: true },
          { type: 'TextBlock', text: why(r.relation, dayAnimal), isSubtle: true, size: 'Small', spacing: 'Small' },
          ...(people.length ? [{ type: 'TextBlock', text: `🙋 이 방의 ${ANIMALS[r.animal]}띠: ${people.join(', ')}`, size: 'Small', wrap: true, spacing: 'Small' }] : []),
        ],
      },
    ];
  });

  return {
    type: 'AdaptiveCard', version: '1.5',
    body: [
      { type: 'ColumnSet', columns: [
        { type: 'Column', width: 'auto', items: [{ type: 'Image', url: iconUrl, size: 'Small', style: 'Person' }] },
        { type: 'Column', width: 'stretch', verticalContentAlignment: 'Center', items: [
          { type: 'TextBlock', text: `${month}월 ${day}일 (${WEEKDAYS[facts.weekday]}) 쪽지예요…`, weight: 'Bolder', size: 'Medium' },
          { type: 'TextBlock', text: subtitle(facts.hint, year), isSubtle: true, wrap: true, spacing: 'None' },
        ] },
      ] },
      ...birthdayBox(facts.date, birthdays, texts),
      { type: 'TextBlock', text: `오늘 제일 좋은 띠는 **${ANIMALS[facts.best]}**… **${ANIMALS[facts.rest]}**띠는 쉬어 가세요…`, wrap: true, spacing: 'Medium' },
      viewButton('toScore', '🔢 점수로 보기', true),
      viewButton('toStar', '⭐ 별로 보기', false),
      ...rowItems,
      { type: 'TextBlock', text: `🌙 ${texts.news}`, wrap: true, separator: true },
      { type: 'TextBlock', text: `오늘은 ${dayAnimal}날(${facts.ganji}일)이에요… 재미로만 봐 주세요…`, isSubtle: true, size: 'Small', wrap: true },
      { type: 'TextBlock', text: '…그럼 이만. 🦉💨', isSubtle: true, horizontalAlignment: 'Right', spacing: 'None' },
    ],
  };
}
