import test from 'node:test'; import assert from 'node:assert/strict'; import * as C from '../core.js';
const P = (id, o = {}) => ({ id, name: id.toUpperCase(), ask_dinner: true, quiet_from: '22:00', quiet_to: '07:00', ...o });
const S = (o = {}) => ({ people: ['a', 'b', 'c'].map(x => P(x)), answers: [], plans: [], votes: [], meals: [], cars: [{ id: 'm', name: 'Mini' }], bookings: [], events: [], house: [], ...o });
const at = (d, t) => C.toInstant(d, t), D = '2026-12-23';
const ev = (o) => ({ id: 'e', title: 'X', kind: 'event', people: [], start_day: D, end_day: D, repeat: 'none', ...o });
const keys = (s, t, d = D) => C.dueNotifications(s, at(d, t)).map(n => n.key.split(':')[0] + '>' + n.person);
test('brisbane day rolls at local midnight', () => { assert.equal(C.localDay('2026-12-22T14:00:00Z'), D); assert.equal(C.localDay('2026-12-22T13:59:00Z'), '2026-12-22'); });
test('everyone is home unless they say no or are away; one 2pm reminder, none at 4pm', () => {
  const s = S(); assert.equal(C.dinnerStatus(s, 'a', D), 'yes'); assert.deepEqual(keys(s, '13:59'), []); assert.equal(keys(s, '14:00').length, 3); assert.deepEqual(keys(s, '16:00'), []);
  s.answers = [{ person: 'a', day: D, answer: 'no' }, { person: 'b', day: D, answer: 'late' }]; assert.equal(C.dinnerStatus(s, 'b', D), 'yes'); assert.deepEqual(keys(s, '14:00'), ['dinner1>b', 'dinner1>c']);
  s.answers[0].answer = 'yes'; assert.equal(C.dinnerStatus(s, 'a', D), 'yes');
});
test('away people are not counted or reminded; switching the reminder off still counts you in', () => {
  const s = S({ events: [ev({ kind: 'away', people: ['b'], start_day: '2026-12-20', end_day: '2026-12-27' })] }); s.people[2].ask_dinner = false;
  assert.deepEqual(keys(s, '14:00'), ['dinner1>a']); assert.equal(C.dinnerStatus(s, 'b', D), 'away'); assert.equal(C.dinnerStatus(s, 'c', D), 'yes'); assert.equal(C.dinnerStatus(s, 'b', '2026-12-28'), 'yes');
  s.answers.push({ person: 'b', day: D, answer: 'yes' }); assert.equal(C.dinnerStatus(s, 'b', D), 'yes');
});
test('cook gets the headcount at 4:30', () => {
  const s = S({ plans: [{ day: D, meal_name: 'Tacos', cook: 'a' }] }), body = () => C.dueNotifications(s, at(D, '16:30')).find(x => x.key.startsWith('cook')).body;
  assert.equal(body(), 'All 3 are home.'); s.answers = [{ person: 'b', day: D, answer: 'no' }]; assert.equal(body(), '2 home. Not home: B.'); s.answers = ['a', 'b', 'c'].map(person => ({ person, day: D, answer: 'no' })); assert.equal(body(), 'Nobody is home for dinner.');
});
test('car clashes: overlap yes, touching no, other car no', () => {
  const b = [{ id: 1, car: 'm', status: 'booked', starts: at(D, '14:00'), ends: at(D, '16:00') }];
  assert.equal(C.clashes(b, 'm', at(D, '15:00'), at(D, '17:00')).length, 1); assert.equal(C.clashes(b, 'm', at(D, '16:00'), at(D, '17:00')).length, 0);
  assert.equal(C.clashes(b, 'z', at(D, '15:00'), at(D, '17:00')).length, 0); assert.equal(C.clashes(b, 'm', at(D, '13:00'), at(D, '18:00')).length, 1);
});
test('one hour before a booking, everyone else is told; last-minute bookings are not repeated', () => {
  const b = { id: 1, car: 'm', person: 'a', status: 'booked', starts: at(D, '11:00'), ends: at(D, '12:00'), created_at: at(D, '08:00') };
  assert.deepEqual(keys(S({ bookings: [b] }), '10:00'), ['car>b', 'car>c']); assert.deepEqual(keys(S({ bookings: [b] }), '09:55'), []);
  assert.deepEqual(keys(S({ bookings: [{ ...b, created_at: at(D, '10:30') }] }), '10:35'), []);
});
test('someone who is away is not told about the car', () => {
  const b = { id: 1, car: 'm', person: 'a', status: 'booked', starts: at(D, '11:00'), ends: at(D, '12:00'), created_at: at(D, '08:00') };
  assert.deepEqual(keys(S({ bookings: [b], events: [ev({ kind: 'away', people: ['b'] })] }), '10:00'), ['car>c']);
});
test('bins: weekly and fortnightly, reminder is the night before', () => {
  const s = S({ house: [{ kind: 'bin', label: 'Rubbish', next_day: '2026-12-24', every_weeks: 1 }, { kind: 'bin', label: 'Recycling', next_day: '2026-12-24', every_weeks: 2 }, { kind: 'cleaner', label: 'Cleaners', next_day: null, every_weeks: 2 }] });
  assert.equal(C.dueNotifications(s, at(D, '18:00'))[0].body, 'Collected tomorrow: rubbish and recycling.');
  assert.equal(C.dueNotifications(s, at('2026-12-30', '18:00'))[0].body, 'Collected tomorrow: rubbish.');
  assert.deepEqual(keys(s, '18:00', '2026-12-24'), []); assert.equal(C.houseNext(s.house[1], '2026-12-25'), '2027-01-07'); assert.equal(C.houseNext(s.house[1], '2027-01-07'), '2027-01-07');
});
test('repeating events', () => {
  assert.ok(C.occurs(ev({ repeat: 'weekly' }), '2027-01-06')); assert.ok(!C.occurs(ev({ repeat: 'weekly' }), '2027-01-07'));
  const b = ev({ kind: 'birthday', start_day: '2004-02-29', end_day: '2004-02-29' }); assert.ok(C.occurs(b, '2027-02-28')); assert.ok(C.occurs(b, '2028-02-29')); assert.ok(!C.occurs(b, '2028-02-28'));
});
test('birthday person is not told about their own birthday', () => {
  const s = S({ events: [ev({ kind: 'birthday', title: "A's birthday", people: ['a'], start_day: '2000-12-30', end_day: '2000-12-30' })] });
  assert.deepEqual(keys(s, '09:00'), ['bday>b', 'bday>c']); assert.deepEqual(keys(s, '19:00', '2026-12-29'), ['events>b', 'events>c']);
});
test('quiet hours hold until morning', () => {
  assert.equal(C.holdUntil(P('a'), at(D, '14:00')), null); assert.equal(+C.holdUntil(P('a'), at(D, '23:00')), +at('2026-12-24', '07:00'));
  assert.equal(+C.holdUntil(P('a'), at(D, '02:00')), +at(D, '07:00')); assert.equal(C.holdUntil(P('a'), at(D, '07:00')), null); assert.equal(C.holdUntil(P('a', { quiet_from: null }), at(D, '23:00')), null);
});
test('aisles', () => { for (const [n, a] of [['Milk', 'Dairy and eggs'], ['Chicken thighs', 'Meat and fish'], ['Chicken stock', 'Pantry'], ['Eggs', 'Dairy and eggs'], ['Eggplant', 'Other'], ['Toilet paper', 'Household'], ['Frozen peas', 'Freezer'], ['Bread rolls', 'Bakery'], ['Coconut milk', 'Pantry'], ['Ice cream', 'Freezer'], ['Tomatoes', 'Fruit and veg'], ['Steak', 'Meat and fish'], ['Tea', 'Drinks']]) assert.equal(C.aisleFor(n), a, n); });
test('suggestions skip recent meals, votes come first', () => {
  const meals = [...'123456'].map(id => ({ id, name: id, quick: +id < 3 })), s = S({ meals, plans: [{ day: '2026-12-20', meal_id: '1' }], votes: [{ day: D, meal_id: '4', person: 'a' }] });
  const r = C.suggestMeals(s, D).map(m => m.id); assert.equal(r[0], '4'); assert.ok(!r.includes('1')); assert.equal(new Set(r).size, 4);
  const r2 = C.suggestMeals(s, D, { skip: 1 }); assert.equal(new Set(r2.map(m => m.id)).size, r2.length);
});

test('council bins: rubbish weekly, recycling on zone weeks, garden on the others', () => {
  const weeks = [['2026-12-28', 'Zone 1'], ['2027-01-04', 'Zone 2'], ['2026-12-21', 'Zone 2'], ['2027-01-11', 'Zone 1']].map(([week_starting, zone]) => ({ week_starting, zone }));
  assert.deepEqual(C.binDates(3, 'ZONE 2', weeks, '2026-12-29'), { rubbish: '2026-12-31', green: '2026-12-31', recycling: '2027-01-07' });
  assert.deepEqual(C.binDates(3, 'Zone 2', weeks, '2026-12-31'), { rubbish: '2026-12-31', green: '2026-12-31', recycling: '2027-01-07' }, 'collection day itself counts');
  assert.deepEqual(C.binDates(3, 'Zone 2', weeks, '2027-01-01'), { rubbish: '2027-01-07', recycling: '2027-01-07', green: '2027-01-14' });
});
test('heads-ups take themselves down', () => {
  const now = new Date('2026-12-29T13:30:00Z'); // 11:30pm in Brisbane
  assert.equal(C.noteUntil('today', now).toISOString(), '2026-12-29T14:00:00.000Z'); assert.equal(C.noteUntil('tomorrow', now).toISOString(), '2026-12-30T14:00:00.000Z'); assert.equal(C.noteUntil('hours', now).toISOString(), '2026-12-29T16:30:00.000Z');
  const s = { notes: [{ until: '2026-12-29T13:00:00Z' }, { until: '2026-12-29T14:00:00Z' }] }; assert.equal(C.liveNotes(s, now).length, 1); assert.equal(C.liveNotes({}, now).length, 0);
});
test('phone calendar feed', () => {
  const ev = (o) => ({ id: 'x' + Math.random(), title: 'T', kind: 'event', people: [], start_day: '2027-01-05', end_day: '2027-01-05', repeat: 'none', ...o });
  const s = { cars: [{ id: 'c', name: 'Van' }], bookings: [{ id: 'b1', car: 'c', person: 'me', status: 'booked', starts: '2027-01-05T00:00:00Z', ends: '2027-01-05T02:00:00Z' }, { id: 'b2', car: 'c', person: 'you', status: 'booked', starts: '2027-01-06T00:00:00Z', ends: '2027-01-06T02:00:00Z' }],
    events: [ev({ title: 'Dentist, then lunch; ok\nyes', people: ['me'], start_time: '10:15', repeat: 'weekly' }), ev({ title: 'NOT MINE', people: ['you'] }), ev({ title: 'Trip', end_day: '2027-01-07' }), ev({ title: 'Bday', kind: 'birthday', people: ['you'] }), ev({ title: 'é'.repeat(90) })] };
  const t = C.calendarFeed(s, 'me', '2027-01-01T00:00:00Z'), un = t.replace(/\r\n /g, '');
  assert.ok(un.includes('SUMMARY:Dentist\\, then lunch\\; ok\\nyes')); assert.ok(un.includes('DTSTART:20270105T001500Z\r\nDTEND:20270105T011500Z')); assert.ok(un.includes('RRULE:FREQ=WEEKLY')); assert.ok(!un.includes('NOT MINE'));
  assert.ok(un.includes('DTSTART;VALUE=DATE:20270105\r\nDTEND;VALUE=DATE:20270108')); assert.ok(un.includes('RRULE:FREQ=YEARLY')); assert.equal(un.split('SUMMARY:Van').length, 2); assert.ok(un.includes('é'.repeat(90)));
  for (const l of t.split('\r\n')) assert.ok(new TextEncoder().encode(l).length <= 75, 'line too long'); assert.equal(t.split('BEGIN:VEVENT').length, t.split('END:VEVENT').length);
});

import * as V from '../drive.js';
test('cars keep to the road and start and finish in the right place', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < .06, `${a} vs ${b}`);
  for (const [id, c] of Object.entries(V.CARS)) for (const out of [true, false]) {
    const r = V.route(id, out), first = r[0].pts[0], end = r.at(-1).pts.at(-1), home = out ? first : end, away = out ? end : first;
    near(home[1], c.x); near(home[2], c.z); near(home[3], c.yaw * Math.PI / 180); near(away[2], 12.2); assert.ok(out ? away[1] > 12 : away[1] < -11, 'leaves to the right, arrives from the left: the left-hand lane');
    for (let i = 1; i < r.length; i++) { near(r[i].pts[0][1], r[i - 1].pts.at(-1)[1]); near(r[i].pts[0][2], r[i - 1].pts.at(-1)[2]); }
    for (const g of r) for (const [, x, z, yaw] of g.pts) { assert.ok(z < 12.9, `${id} over the centre line`); const f = V.pose(id, x, z, yaw).i; assert.ok(f >= 0 && f <= c.k[1] - c.k[0]); }
    assert.ok(r[0].blink);
  }
});

test('recipe lines: amounts read, and add up across recipes', () => {
  assert.deepEqual(C.parseLine('1.5 kg beef mince'), { name: 'Beef mince', n: 1500, unit: 'g' }); assert.deepEqual(C.parseLine('3 limes'), { name: 'Limes', n: 3, unit: '' });
  assert.deepEqual(C.parseLine('2 cans of coconut milk'), { name: 'Coconut milk', n: 2, unit: 'can' }); assert.deepEqual(C.parseLine('Soy sauce'), { name: 'Soy sauce', n: null, unit: '' }); assert.equal(C.parseLine('1/2 cabbage').n, .5); assert.equal(C.parseLine('2L milk').n, 2000);
  assert.equal(C.addUp([C.parseLine('800 g mince'), C.parseLine('1 kg mince')]), '1.8 kg'); assert.equal(C.addUp([C.parseLine('1 bunch basil'), C.parseLine('2 bunches basil')]), '3 bunches'); assert.equal(C.addUp([C.parseLine('Rice')]), null);
  assert.ok(C.sameItem('Tomatoes', 'tomato')); assert.ok(C.sameItem('Carrots', 'carrot')); assert.ok(!C.sameItem('Milk', 'Coconut milk'));
});
const M = [{ id: 'm1', name: 'Tacos', ingredients: ['1 kg beef mince', '4 tomatoes', 'Salsa'] }, { id: 'm2', name: 'Bolognese', ingredients: ['800 g Beef Mince', '1 tomato', '2 onions'] }], SAT = '2027-01-02', W = '2027-01-04';
const apply = (list, p) => { let n = 0; return [...list.filter(g => !p.remove.includes(g.id)).map(g => ({ ...g, ...(p.update.find(u => u.id === g.id) || {}) })), ...p.insert.map(x => ({ ...x, id: 'n' + n++ }))]; };
test('weeks start on Monday; on Saturday and Sunday the next week is two days or one day away', () => { assert.equal(C.nextWeek(SAT), W); assert.equal(C.nextWeek('2027-01-03'), W); assert.equal(C.weekOf(W), W); assert.equal(C.nextWeek(W), '2027-01-11'); });
test('locking in recipes: one line per ingredient, added up, then stable', () => {
  const w = [{ week: W, meals: ['m1', 'm2'], have: [] }], list = apply([], C.groceryPlan([], M, w, SAT)), f = (n) => list.find(g => g.name === n);
  assert.equal(list.length, 4); assert.equal(f('Beef mince').amount, '1.8 kg'); assert.equal(f('Tomatoes').amount, '5'); assert.deepEqual(f('Beef mince').for_meals, [W + ':m1', W + ':m2']);
  assert.deepEqual(C.groceryPlan(list, M, w, SAT), { insert: [], update: [], remove: [] });
  const less = apply(list, C.groceryPlan(list, M, [{ ...w[0], meals: ['m2'] }], SAT)); assert.deepEqual(less.map(g => g.name + (g.amount || '')).sort(), ['Beef mince800 g', 'Onions2', 'Tomatoes1']);
  assert.equal(apply(list, C.groceryPlan(list, M, [], SAT)).length, 0);
});
test('typed-in items survive, cupboard items stay off, bought items are not asked for twice', () => {
  const typed = { id: 'x', name: 'onion', added_by: 'a', amount: null, for_meals: [] }, w = { week: W, meals: ['m2'], have: [C.haveKey('m2', 'Tomatoes')] };
  const on = apply([typed], C.groceryPlan([typed], M, [w], SAT)); assert.equal(on.length, 2); assert.equal(on[0].amount, '2');
  assert.deepEqual(apply(on, C.groceryPlan(on, M, [], SAT)), [typed]);
  const [g] = C.withGot([{ ...w, meals: ['m1', 'm2'], have: [] }], [{ name: 'Beef mince', for_meals: [W + ':m2'] }]); assert.equal(C.weekNeeds(M, [g]).find(x => x.name === 'Beef mince').amount, '1 kg');
  const old = [{ id: 'o', name: 'Lemons', amount: '2', for_meals: ['2026-12-21:m9'], added_by: null }]; assert.deepEqual(C.groceryPlan(old, M, [], SAT).remove, []);
});
test('Saturday 10am: a nudge to pick dinners, unless they are locked in', () => {
  assert.deepEqual(keys(S(), '10:00', SAT), ['week>a', 'week>b', 'week>c']); assert.deepEqual(keys(S({ weeks: [{ week: W, meals: ['m1'], locked_at: 'x' }] }), '10:00', SAT), []); assert.deepEqual(keys(S(), '10:00', '2027-01-03'), []);
});
