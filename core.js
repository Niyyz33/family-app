// The rules of the app, with no screens and no database, so they can be tested on their own.
// Used by the phone app (app.js) and by the server (copied into supabase/functions/family by deploy.sh).
// The house runs on Brisbane time: UTC+10 all year, no daylight saving.
const OFF = 10 * 3600e3, DAY = 864e5;
export const localDay = (t = Date.now()) => new Date(+new Date(t) + OFF).toISOString().slice(0, 10);
export const localTime = (t = Date.now()) => new Date(+new Date(t) + OFF).toISOString().slice(11, 16);
export const toInstant = (day, time) => new Date(`${day}T${time}:00+10:00`);
export const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
export const niceTime = (hhmm) => { let [h, m] = hhmm.split(':').map(Number); const ap = h < 12 ? 'am' : 'pm'; h = h % 12 || 12; return m ? `${h}:${String(m).padStart(2, '0')}${ap}` : `${h}${ap}`; };
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const niceDay = (day, today) => {
  if (today) { const d = daysBetween(today, day); if (d === 0) return 'Today'; if (d === 1) return 'Tomorrow'; }
  const x = new Date(day + 'T00:00:00Z'); return `${WD[x.getUTCDay()]} ${x.getUTCDate()} ${MO[x.getUTCMonth()]}`;
};
export const listNames = (a) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
export const span = (starts, ends, today) => {
  const d1 = localDay(starts), d2 = localDay(ends), t1 = niceTime(localTime(starts)), t2 = niceTime(localTime(ends));
  return d1 === d2 ? `${niceDay(d1, today)}, ${t1} to ${t2}` : `${niceDay(d1, today)} ${t1} to ${niceDay(d2, today)} ${t2}`;
};

// ---------- calendar
export function occurs(ev, day) {
  if (day < ev.start_day) return false;
  const len = Math.max(0, daysBetween(ev.start_day, ev.end_day || ev.start_day));
  if (ev.repeat === 'weekly') return daysBetween(ev.start_day, day) % 7 <= Math.min(len, 6);
  if (ev.repeat === 'yearly' || ev.kind === 'birthday') {
    if (day.slice(5) === ev.start_day.slice(5)) return true;
    const y = +day.slice(0, 4), leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    return ev.start_day.slice(5) === '02-29' && !leap && day.slice(5) === '02-28';
  }
  return day <= (ev.end_day || ev.start_day);
}
export const eventsOn = (events, day) => events.filter(e => occurs(e, day)).sort((a, b) => (a.start_time || '').localeCompare(b.start_time || '') || a.title.localeCompare(b.title));
export const isAway = (s, person, day) => s.events.some(e => e.kind === 'away' && e.people.includes(person) && occurs(e, day));

// ---------- dinner: yes | late | no | away | off (not asked) | unknown
export function dinnerStatus(s, person, day) {
  const a = s.answers.find(x => x.person === person && x.day === day);
  if (a) return a.answer;                       // a real answer always beats the calendar
  if (isAway(s, person, day)) return 'away';
  const p = s.people.find(x => x.id === person);
  return p && p.ask_dinner === false ? 'off' : 'unknown';
}
export function dinnerCount(s, day) {
  const by = { yes: [], late: [], no: [], away: [], off: [], unknown: [] };
  for (const p of s.people) by[dinnerStatus(s, p.id, day)].push(p.name);
  return by;
}
export function headcountText(s, day) {
  const c = dinnerCount(s, day), out = [];
  out.push(c.yes.length ? `${c.yes.length} home` : 'Nobody has said yes');
  if (c.late.length) out.push(`save a plate for ${listNames(c.late)}`);
  if (c.unknown.length) out.push(`no answer from ${listNames(c.unknown)}`);
  return out.join(', ') + '.';
}
const hash = (t) => { let h = 2166136261; for (const c of t) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
export function suggestMeals(s, day, { quick = false, skip = 0, count = 4 } = {}) {
  const wk = weekOf(day), near = (s.weeks || []).filter(w => w.week !== wk && Math.abs(daysBetween(w.week, wk)) <= 7).flatMap(w => w.meals);
  const recent = new Set(s.plans.filter(p => p.meal_id && p.day !== day && Math.abs(daysBetween(p.day, day)) <= 10).map(p => p.meal_id).concat(near));
  let pool = s.meals.filter(m => !quick || m.quick);
  const fresh = pool.filter(m => !recent.has(m.id)); if (fresh.length >= count) pool = fresh;
  const votes = (m) => s.votes.filter(v => v.day === day && v.meal_id === m.id).length;
  pool = [...pool].sort((a, b) => votes(b) - votes(a) || hash(day + a.id) - hash(day + b.id));
  if (!pool.length) return [];
  const top = pool.filter(m => votes(m)), rest = pool.filter(m => !votes(m)), n = Math.max(0, count - top.length);
  const page = []; for (let i = 0; i < Math.min(n, rest.length); i++) page.push(rest[(skip * n + i) % rest.length]);
  return [...top, ...page];
}

// ---------- cars (two bookings that only touch, 2pm to 4pm then 4pm to 6pm, do not clash)
export const clashes = (bookings, car, starts, ends, ignore) => bookings.filter(b => b.status === 'booked' && b.car === car && b.id !== ignore && +new Date(b.starts) < +new Date(ends) && +new Date(b.ends) > +new Date(starts));

// ---------- bins and cleaners
export function houseDue(item, day) {
  if (!item.next_day || !item.every_weeks) return false;
  const d = daysBetween(item.next_day, day); return d >= 0 && d % (7 * item.every_weeks) === 0;
}
export function houseNext(item, from) {
  if (!item.next_day || !item.every_weeks) return null;
  const step = 7 * item.every_weeks, d = daysBetween(item.next_day, from);
  return d <= 0 ? item.next_day : addDays(item.next_day, Math.ceil(d / step) * step);
}

// Council bins: rubbish every week, then recycling on the weeks that match your zone and garden waste on the others.
// weeks = [{ week_starting (a Monday), zone }], weekday 0 = Monday. Returns the next date for each bin, from today on.
export function binDates(weekday, zone, weeks, today) {
  const out = {}, z = (x) => String(x).trim().toLowerCase();
  for (const w of [...weeks].sort((a, b) => a.week_starting.localeCompare(b.week_starting))) {
    const d = addDays(w.week_starting, weekday); if (d < today) continue;
    out.rubbish ??= d; if (z(w.zone) === z(zone)) out.recycling ??= d; else out.green ??= d;
  }
  return out;
}

// ---------- heads-ups: short notes that take themselves down
export const NOTE_FOR = { hours: 'Next 3 hours', today: 'Today', tomorrow: 'Until tomorrow night' };
export const noteUntil = (k, now = Date.now()) => k === 'hours' ? new Date(+new Date(now) + 3 * 3600e3) : new Date(+toInstant(addDays(localDay(now), k === 'tomorrow' ? 2 : 1), '00:00'));
export const liveNotes = (s, now = Date.now()) => (s.notes || []).filter(n => +new Date(n.until) > +new Date(now));

// ---------- phone calendar: a subscribed feed of one person's family events and car claims
const icsText = (t) => String(t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = (l) => { const enc = new TextEncoder(), out = []; let cur = '', n = 0; for (const c of l) { const b = enc.encode(c).length; if (n + b > 73) { out.push(cur); cur = ' '; n = 1; } cur += c; n += b; } out.push(cur); return out.join('\r\n'); };
export function calendarFeed(s, person, now = Date.now()) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Family HQ//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Family HQ', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  const utc = (t) => new Date(t).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z', d8 = (d) => d.replace(/-/g, ''), stamp = utc(now);
  const add = (uid, title, when, note, rule) => L.push('BEGIN:VEVENT', `UID:${uid}@family-hq`, `DTSTAMP:${stamp}`, ...when, `SUMMARY:${icsText(title)}`, ...(note ? [`DESCRIPTION:${icsText(note)}`] : []), ...(rule ? [`RRULE:${rule}`] : []), 'END:VEVENT');
  for (const e of s.events) {
    if (e.kind !== 'birthday' && e.kind !== 'away' && e.people.length && !e.people.includes(person)) continue;
    const end = e.end_day || e.start_day, rule = e.kind === 'birthday' || e.repeat === 'yearly' ? 'FREQ=YEARLY' : e.repeat === 'weekly' ? 'FREQ=WEEKLY' : '';
    const when = e.start_time ? [`DTSTART:${utc(toInstant(e.start_day, e.start_time))}`, `DTEND:${utc(e.end_time ? toInstant(end, e.end_time) : +toInstant(end, e.start_time) + 3600e3)}`]
      : [`DTSTART;VALUE=DATE:${d8(e.start_day)}`, `DTEND;VALUE=DATE:${d8(addDays(end, 1))}`, 'TRANSP:TRANSPARENT'];
    add(e.id, e.title, when, e.note, rule);
  }
  for (const b of s.bookings) if (b.person === person && b.status === 'booked') add(b.id, `${(s.cars.find(c => c.id === b.car) || {}).name || 'Car'}${b.note ? ': ' + b.note : ''}`, [`DTSTART:${utc(b.starts)}`, `DTEND:${utc(b.ends)}`], '', '');
  L.push('END:VCALENDAR'); return L.map(fold).join('\r\n') + '\r\n';
}

// ---------- groceries
export const AISLES = ['Fruit and veg', 'Meat and fish', 'Bakery', 'Dairy and eggs', 'Pantry', 'Freezer', 'Drinks', 'Household', 'Other'];
const WORDS = [
  ['Freezer', 'frozen|ice cream|fish fingers|hash brown|ice block'],
  ['Household', 'toilet paper|paper towel|tissue|dishwash|detergent|bin bag|bin liner|shampoo|conditioner|soap|toothpaste|deodorant|sponge|foil|cling wrap|baking paper|bleach|cleaner|batter(y|ies)|razor|sunscreen'],
  ['Pantry', 'peanut butter|butter chicken sauce|simmer sauce|corn chips|kidney beans|baked beans|black beans|coconut milk|coconut cream|tomato paste|tomato sauce|tinned|canned|tin of|stock|chicken salt|pasta sauce|passata|soy sauce|fish sauce|oyster sauce|bbq sauce|curry paste|taco|pepper(corn)?s?$|garlic powder|onion powder|potato chips|rice crackers'],
  ['Drinks', 'juice|coke|soft drink|sparkling|mineral water|coffee|tea|tea bags|beer|wine|cordial|kombucha|milo'],
  ['Meat and fish', 'chickens?|beef|mince|lamb|pork|bacon|ham|sausages?|steaks?|salmon|fish|prawns?|turkey|chorizo|salami|schnitzels?'],
  ['Dairy and eggs', 'milk|cheese|parmesan|mozzarella|feta|halloumi|yogh?urt|butter|cream|eggs?|sour cream|tofu'],
  ['Bakery', 'bread|rolls?|wraps?|buns?|bagels?|muffins?|croissants?|sourdough|pizza bases?|naan|pita|tortillas?'],
  ['Fruit and veg', 'apples?|bananas?|oranges?|lemons?|limes?|avocados?|tomato(es)?|onions?|garlic|ginger|potato(es)?|carrots?|broccoli|broccolini|spinach|lettuce|salad|cucumbers?|capsicums?|zucchinis?|mushrooms?|corn|beans?|peas|pumpkin|berries|strawberries|blueberries|grapes|mango(es)?|celery|cabbage|coriander|basil|parsley|chill?ies|chill?i|herbs|rosemary|thyme|mint|coleslaw|bok choy|cauliflower|watermelon'],
  ['Pantry', 'rice|pasta|spaghetti|noodles?|flour|sugar|oil|vinegar|cereal|oats|weet-?bix|vegemite|jam|honey|sauce|spices?|salt|chips|crackers|biscuits|chocolate|nuts|chickpeas|lentils|mayo|mayonnaise|mustard|gravy|lasagne sheets|breadcrumbs|salsa|pesto|olives|snacks|muesli bars'],
].map(([a, w]) => [a, new RegExp(`(^|[^a-z])(${w})($|[^a-z])`, 'i')]);
export const aisleFor = (name) => (WORDS.find(([, r]) => r.test(name.trim())) || ['Other'])[0];
export const itemKey = (n) => n.trim().toLowerCase().replace(/\s+/g, ' ').replace(/oes$/, 'o').replace(/ies$/, 'y').replace(/([^s])s$/, '$1'); // Carrot and Carrots are one thing
export const sameItem = (a, b) => itemKey(a) === itemKey(b);

// ---------- recipes: "1.5 kg beef mince" is an amount and a name, and amounts add up across recipes
const UNITS = 'kg|g|ml|l|cans?|jars?|packs?|bunch(?:es)?|bottles?|tubs?|loaf|loaves|cups?|heads?|bags?', FR = { '½': .5, '¼': .25, '¾': .75 };
const LINE = new RegExp(`^(\\d+\\/\\d+|\\d+(?:\\.\\d+)?|[½¼¾])\\s*(?:(${UNITS})\\b\\s*)?(?:of\\s+)?(\\S.*)$`, 'i');
const oneUnit = (u) => { u = (u || '').toLowerCase(); return u === 'loaves' ? 'loaf' : u === 'bunches' ? 'bunch' : u.length > 2 ? u.replace(/s$/, '') : u; };
export function parseLine(line) {
  const t = line.trim(), m = t.match(LINE), cap = (x) => x[0].toUpperCase() + x.slice(1);
  if (!m) return { name: t && cap(t), n: null, unit: '' };
  let n = FR[m[1]] ?? (m[1].includes('/') ? m[1].split('/').reduce((a, b) => a / b) : +m[1]), unit = oneUnit(m[2]);
  if (!Number.isFinite(n)) n = null; if (unit === 'kg' || unit === 'l') { n *= 1000; unit = unit === 'kg' ? 'g' : 'ml'; }
  return { name: cap(m[3]), n, unit };
}
export function addUp(parts) {
  const by = {}; for (const { n, unit } of parts) if (n) by[unit] = (by[unit] || 0) + n;
  const r = (x) => String(Math.round(x * 100) / 100), many = (u) => u === 'loaf' ? 'loaves' : u === 'bunch' ? 'bunches' : u + 's';
  return Object.entries(by).map(([u, n]) => !u ? r(n) : u === 'g' || u === 'ml' ? (n >= 1000 ? `${r(n / 1000)} ${u === 'g' ? 'kg' : 'L'}` : `${r(n)} ${u}`) : `${r(n)} ${n > 1 ? many(u) : u}`).join(' + ') || null;
}
// ---------- the week's dinners. Weeks start on Monday: locked in on Saturday, bought on Sunday.
export const weekOf = (day) => addDays(day, -((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7));
export const nextWeek = (day) => addDays(weekOf(day), 7);
export const haveKey = (meal, name) => `${meal}|${itemKey(name)}`;
// Which of a week's ingredients are already in the trolley, from the shopping items that were ticked off.
export const withGot = (weeks, bought) => weeks.map(w => ({ ...w, got: bought.flatMap(g => (g.for_meals || []).filter(e => e.startsWith(w.week + ':')).map(e => haveKey(e.slice(11), g.name))) }));
// Everything the locked-in recipes still need, one line per ingredient.
export function weekNeeds(meals, weeks) {
  const need = new Map();
  for (const w of weeks) for (const id of new Set(w.meals)) {
    const m = meals.find(x => x.id === id); if (!m) continue;
    for (const line of m.ingredients) {
      const p = parseLine(line); if (!p.name) continue;
      const key = itemKey(p.name), hk = haveKey(id, p.name); if ((w.have || []).includes(hk) || (w.got || []).includes(hk)) continue;
      const x = need.get(key) || { key, name: p.name, parts: [], for_meals: [] }; x.parts.push(p); const e = `${w.week}:${id}`; if (!x.for_meals.includes(e)) x.for_meals.push(e); need.set(key, x);
    }
  }
  return [...need.values()].map(({ parts, ...x }) => ({ ...x, amount: addUp(parts), aisle: aisleFor(x.name) }));
}
// What to change on the shopping list so it matches the recipes. Things people typed in themselves are never taken off.
export function groceryPlan(open, meals, weeks, today) {
  const from = weekOf(today), need = new Map(weekNeeds(meals, weeks.filter(w => w.week >= from)).map(x => [x.key, x])), update = [], remove = [];
  for (const g of open) {
    const key = itemKey(g.name), x = need.get(key), mine = g.for_meals || [];
    if (x) { need.delete(key); if (g.amount !== x.amount || mine.join() !== x.for_meals.join()) update.push({ id: g.id, amount: x.amount, for_meals: x.for_meals }); }
    else if (mine.some(e => e.slice(0, 10) >= from)) { if (g.added_by) update.push({ id: g.id, amount: null, for_meals: [] }); else remove.push(g.id); }
  }
  return { insert: [...need.values()].map(({ name, amount, aisle, for_meals }) => ({ name, amount, aisle, for_meals, added_by: null })), update, remove };
}

// ---------- notifications
export const TYPES = { dinner: 'Dinner', shopping: 'Shopping', cars: 'Cars', calendar: 'Calendar', house: 'Bins and cleaners', notes: 'Heads-ups' };
// Returns when a message may be sent: null = now, a Date = hold it until quiet hours end.
export function holdUntil(person, now) {
  const f = person.quiet_from, t = person.quiet_to; if (!f || !t || f === t) return null;
  const n = localTime(now), day = localDay(now), inside = f < t ? n >= f && n < t : n >= f || n < t;
  if (!inside) return null;
  return toInstant(f > t && n >= f ? addDays(day, 1) : day, t);
}
// Everything that should go out at this moment. The server remembers each key per person, so nothing is sent twice.
export function dueNotifications(s, now) {
  const day = localDay(now), t = localTime(now), out = [], tomorrow = addDays(day, 1);
  const name = (id) => (s.people.find(p => p.id === id) || {}).name || 'Someone';
  const send = (key, person, type, title, body, go, ttlMin = 180) => out.push({ key, person, type, title, body, go, ttlMin });
  const within = (from, to) => t >= from && t < to;
  const plan = s.plans.find(p => p.day === day);
  const meal = plan && plan.meal_name ? `It's ${plan.meal_name}. ` : '';
  const waiting = s.people.filter(p => dinnerStatus(s, p.id, day) === 'unknown');
  if (within('14:00', '15:00')) for (const p of waiting) send(`dinner1:${day}`, p.id, 'dinner', 'Home for dinner tonight?', `${meal}Tap to answer.`, 'answer');
  if (within('16:00', '17:00')) for (const p of waiting) send(`dinner2:${day}`, p.id, 'dinner', 'Still need your answer for dinner', `${meal}Are you home tonight?`, 'answer');
  if (within('16:30', '17:30') && plan && plan.cook) send(`cook:${day}`, plan.cook, 'dinner', plan.meal_name ? `Cooking ${plan.meal_name} tonight` : "You're cooking tonight", headcountText(s, day), 'dinner');
  if (within('10:00', '12:00') && new Date(day + 'T00:00:00Z').getUTCDay() === 6 && !(s.weeks || []).some(w => w.week === nextWeek(day) && w.locked_at))
    for (const p of s.people) if (!isAway(s, p.id, day)) send(`week:${day}`, p.id, 'dinner', "Time to pick next week's dinners", 'Vote for what you feel like, or lock in the recipes.', 'dinner', 480);
  for (const b of s.bookings) {
    const gap = +new Date(b.starts) - +new Date(now);
    if (b.status !== 'booked' || gap <= 0 || gap > 3600e3 || +new Date(b.starts) - +new Date(b.created_at) < 3600e3) continue;
    const car = (s.cars.find(c => c.id === b.car) || {}).name || 'car';
    for (const p of s.people) if (p.id !== b.person && !isAway(s, p.id, day)) send(`car:${b.id}`, p.id, 'cars', `${name(b.person)} has the ${car} from ${niceTime(localTime(b.starts))}`, 'Please leave it at home.', 'cars', 60);
  }
  if (within('18:00', '20:00')) {
    const due = s.house.filter(h => houseDue(h, tomorrow)), bins = due.filter(h => h.kind === 'bin').map(h => h.label.toLowerCase());
    for (const p of s.people) {
      if (isAway(s, p.id, day)) continue;
      if (bins.length) send(`bins:${tomorrow}`, p.id, 'house', 'Bins go out tonight', `Collected tomorrow: ${listNames(bins)}.`, 'today', 240);
      if (due.some(h => h.kind === 'cleaner')) send(`cleaner:${tomorrow}`, p.id, 'house', 'Cleaners come tomorrow', 'Tidy your room tonight.', 'today', 240);
    }
  }
  if (within('19:00', '21:00')) {
    const evs = eventsOn(s.events, tomorrow).filter(e => e.kind !== 'away');
    for (const p of s.people) {
      const mine = evs.filter(e => e.kind === 'birthday' ? !e.people.includes(p.id) : !e.people.length || e.people.includes(p.id));
      if (mine.length) send(`events:${tomorrow}`, p.id, 'calendar', 'Tomorrow', mine.map(e => (e.start_time ? niceTime(e.start_time) + ' ' : '') + e.title).join(', '), 'calendar');
    }
  }
  if (within('09:00', '11:00')) for (const e of s.events) if (e.kind === 'birthday' && occurs(e, addDays(day, 7)))
    for (const p of s.people) if (!e.people.includes(p.id)) send(`bday:${e.id}:${day}`, p.id, 'calendar', `${e.title} is in one week`, niceDay(addDays(day, 7)), 'calendar');
  return out;
}
