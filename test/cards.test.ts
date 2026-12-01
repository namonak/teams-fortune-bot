import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFortuneCard, score } from '../src/cards.js';
import { ANIMALS, buildDayFacts } from '../src/domain.js';
import { templateTexts } from '../src/llm.js';

test('카드 구조', () => {
  const facts = buildDayFacts('2026-11-27', []); const texts = templateTexts(facts);
  const card = buildFortuneCard(facts, texts, 'https://x/assets/owl.png'); const json = JSON.stringify(card);
  for (let i = 0; i < 12; i++) assert.match(json, new RegExp(`"targetElements":\\["d${i}","open${i}","close${i}"\\]`));
  assert.ok(json.indexOf('"쥐"') < json.indexOf('"돼지"'));
  assert.match(json, /오늘 제일 좋은 띠는 \*\*원숭이\*\*… \*\*돼지\*\*띠는 쉬어 가세요…/);
  assert.match(json, /오늘은 뱀날\(을사일\)이에요/);
  // 을사일(뱀날): 돼지는 충, 원숭이는 육합, 뱀은 오늘의 띠
  assert.ok(json.includes('오늘은 뱀날… 뱀과 정반대 띠라 부딪히기 쉬워요… 쉬어 가세요… (충)'));
  assert.ok(json.includes('오늘은 뱀날… 뱀과 단짝 띠라 술술 풀리는 날이에요… (육합)'));
  assert.ok(json.includes('오늘은 바로 내 띠인 뱀의 날이에요…'));
  assert.doesNotMatch(json, /마주 서는|짝이 맞는/);
  assert.match(json, /금요일이에요… 칼퇴운부터 보세요/);
  assert.doesNotMatch(json, /생일 쪽지/);
  for (const label of ['💬 회의운', '🍚 점심운', '🏃 칼퇴운', '🍽️ 행운 메뉴', '🎨 행운의 색', `🌙 ${texts.news}`, '…그럼 이만. 🦉💨']) assert.ok(json.includes(label), label);
});
test('생일 상자와 별점 유지', () => {
  const facts = buildDayFacts('2026-12-11', [{ name: '홍길동', monthDay: '12-12' }, { name: '김철수', monthDay: '12-13' }]);
  const json = JSON.stringify(buildFortuneCard(facts, { ...templateTexts(facts), birthday: '케이크…' }, 'u'));
  assert.match(json, /주말에 \*\*홍길동\*\*님, \*\*김철수\*\*님 생일이 있어요… 미리 두고 가요…/);
  assert.match(json, /🎂 생일 쪽지/);
  assert.match(json, /케이크…/);
  assert.match(json, /오늘 제일 좋은 띠는 \*\*말\*\*… \*\*소\*\*띠는 쉬어 가세요…/);
});
test('별/점수 보기 전환', () => {
  const facts = buildDayFacts('2026-11-27', []);
  const card = buildFortuneCard(facts, templateTexts(facts), 'u') as { body: any[] };
  const all: any[] = [];
  const walk = (o: any) => { if (o && typeof o === 'object') { if (o.id) all.push(o); Object.values(o).forEach(walk); } };
  walk(card.body);
  const byId = Object.fromEntries(all.map((o) => [o.id, o]));
  const ids = ANIMALS.flatMap((_, i) => [`s${i}`, `p${i}`, `ds${i}`, `dp${i}`]);
  // 처음에는 별만 보이고, 두 버튼이 별·점수 요소와 서로를 모두 바꾼다
  for (const [id, title, visible] of [['toScore', '🔢 점수로 보기', true], ['toStar', '⭐ 별로 보기', false]] as const) {
    assert.equal(byId[id].isVisible, visible);
    assert.equal(byId[id].actions[0].type, 'Action.ToggleVisibility');
    assert.equal(byId[id].actions[0].title, title);
    assert.deepEqual(byId[id].actions[0].targetElements, [...ids, 'toScore', 'toStar']);
  }
  for (const id of ids) assert.equal(byId[id].isVisible === false, id.startsWith('p') || id.startsWith('dp'), id);
  facts.rows.forEach((r, i) => {
    const total = Number(byId[`p${i}`].text.replace('점', ''));
    assert.equal(byId[`p${i}`].color, byId[`s${i}`].color);
    assert.equal(total, score(r.stars, `2026-11-27:${r.animal}:total`));
    assert.deepEqual(byId[`dp${i}`].facts.slice(3), byId[`ds${i}`].facts.slice(3));
    assert.equal(byId[`dp${i}`].facts[0].value, `${score(r.meeting, `2026-11-27:${r.animal}:meeting`)}점`);
  });
});
test('점수 구간과 색', () => {
  const bands: Record<number, [number, number]> = { 1: [40, 54], 2: [55, 69], 3: [70, 79], 4: [80, 89], 5: [90, 100] };
  for (let n = 1; n <= 5; n++) for (let k = 0; k < 300; k++) {
    const v = score(n, `k${k}`);
    assert.ok(v >= bands[n][0] && v <= bands[n][1], `${n}: ${v}`);
  }
  assert.equal(score(4, 'a'), score(4, 'a'));
});
test('최대 길이 문장에서도 28KB 이하', () => {
  const facts = buildDayFacts('2026-12-11', [{ name: '가'.repeat(10), monthDay: '12-12' }]);
  const texts = { rows: ANIMALS.map(() => ({ line: '가'.repeat(40), extra: '가'.repeat(60) })), news: '가'.repeat(60), birthday: '가'.repeat(60) };
  assert.ok(Buffer.byteLength(JSON.stringify(buildFortuneCard(facts, texts, 'https://fortune-bot.namonak.dev/assets/owl.png'))) < 28 * 1024);
});
