// The family app's only way in. Phones POST { code, me, action, ... }; the timer POSTs { action: "tick" } with its own key.
// Deploy with ./deploy.sh
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';
import * as C from './core.js';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, x-tick-key', 'access-control-allow-methods': 'POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } });
const same = (a: string, b: string) => { if (!a || !b || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT')!, Deno.env.get('VAPID_PUBLIC_KEY')!, Deno.env.get('VAPID_PRIVATE_KEY')!);

class Bad extends Error {}
// deno-lint-ignore no-explicit-any
type Any = any;
const ok = async (q: PromiseLike<Any>) => { const { data, error } = await q; if (error) throw error; return data; };
const day = (v: unknown) => { const d = String(v ?? ''); if (!/^\d{4}-\d\d-\d\d$/.test(d) || isNaN(Date.parse(d))) throw new Bad('That date does not look right.'); return d; };
const time = (v: unknown) => { if (v === null || v === undefined || v === '') return null; const t = String(v); if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) throw new Bad('That time does not look right.'); return t; };
const text = (v: unknown, max: number, what: string) => { const t = String(v ?? '').trim().slice(0, max); if (!t) throw new Bad(`${what} is empty.`); return t; };
const uuid = (v: unknown) => { const u = String(v ?? ''); if (!/^[0-9a-f-]{36}$/i.test(u)) throw new Bad('Something went wrong. Close the app and open it again.'); return u; };

const boughtForWeeks = () => ok(db.from('fam_groceries').select('name,for_meals').neq('for_meals', '{}').gt('bought_at', new Date(Date.now() - 28 * 864e5).toISOString()));
// Makes the shopping list match the locked-in recipes. Safe to run any number of times.
async function syncGroceries() {
  const today = C.localDay(), [open, meals, weeks, bought] = await Promise.all([ok(db.from('fam_groceries').select('*').is('bought_at', null).order('added_at')), ok(db.from('fam_meals').select('*')), ok(db.from('fam_weeks').select('*').gte('week', C.weekOf(today)).order('week')), boughtForWeeks()]);
  const p = C.groceryPlan(open, meals, C.withGot(weeks, bought), today);
  if (p.insert.length) await ok(db.from('fam_groceries').insert(p.insert.map((x: Any) => ({ ...x, id: crypto.randomUUID() }))));
  await Promise.all(p.update.map(({ id, ...x }: Any) => ok(db.from('fam_groceries').update(x).eq('id', id))));
  if (p.remove.length) await ok(db.from('fam_groceries').delete().in('id', p.remove).is('bought_at', null));
}

async function load() {
  const today = C.localDay(), since = new Date(Date.now() - 12 * 3600e3).toISOString();
  const [people, meals, answers, plans, votes, groceries, bought, shops, cars, bookings, events, house, info, subs, objections, notes, photos, weeks, forWeek] = await Promise.all([
    ok(db.from('fam_people').select('*').order('sort')), ok(db.from('fam_meals').select('*').order('name')),
    ok(db.from('fam_answers').select('day,person,answer').gte('day', C.addDays(today, -1))), ok(db.from('fam_plans').select('*').gte('day', C.addDays(today, -14))),
    ok(db.from('fam_votes').select('*').gte('day', today)), ok(db.from('fam_groceries').select('*').or(`bought_at.is.null,bought_at.gt.${since}`).order('added_at')),
    ok(db.from('fam_groceries').select('name').eq('for_meals', '{}').not('bought_at', 'is', null).order('bought_at', { ascending: false }).limit(400)), ok(db.from('fam_shops').select('*')),
    ok(db.from('fam_cars').select('*').order('sort')), ok(db.from('fam_bookings').select('*').eq('status', 'booked').gt('ends', new Date().toISOString()).order('starts')),
    ok(db.from('fam_events').select('*').order('start_day')), ok(db.from('fam_house').select('*').order('sort')), ok(db.from('fam_info').select('*').order('label')), ok(db.from('fam_push_subs').select('person')), ok(db.from('fam_objections').select('booking,person,note,reply')),
    ok(db.from('fam_notes').select('id,person,text,until,at').gt('until', new Date().toISOString()).order('at', { ascending: false })), ok(db.from('fam_photos').select('item')),
    ok(db.from('fam_weeks').select('*').gte('week', C.addDays(C.weekOf(today), -7)).order('week')), boughtForWeeks(),
  ]);
  const n: Record<string, { name: string; n: number }> = {};
  for (const b of bought) { const k = b.name.toLowerCase(); (n[k] ??= { name: b.name, n: 0 }).n++; }
  const regulars = Object.values(n).filter(x => x.n > 1).sort((a, b) => b.n - a.n).map(x => x.name);
  for (const s of ['Milk', 'Bread', 'Eggs', 'Bananas', 'Cheese', 'Butter', 'Chicken', 'Toilet paper', 'Coffee', 'Cereal']) if (regulars.length < 10 && !regulars.some(r => C.sameItem(r, s))) regulars.push(s);
  const pics = new Set(photos.map((p: Any) => p.item)), on = new Set(subs.map((s: Any) => s.person)), shop = shops[0]?.person && Date.now() - +new Date(shops[0].at) < 45 * 60e3 ? shops[0] : null;
  return { people: people.map((p: Any) => ({ ...p, alerts: on.has(p.id) })), meals, weeks: C.withGot(weeks, forWeek), answers, plans, votes, notes, groceries: groceries.map((g: Any) => ({ ...g, photo: pics.has(g.id) })), regulars: regulars.slice(0, 12), shop, cars, bookings: bookings.map((b: Any) => ({ ...b, objections: objections.filter((o: Any) => o.booking === b.id) })), events, house, info } as Any;
}

async function deliver(person: string, payload: Any) {
  const subs = await ok(db.from('fam_push_subs').select('*').eq('person', person)); let sent = 0;
  for (const s of subs) {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600, urgency: 'high' }); sent++; }
    catch (e) { const c = (e as Any).statusCode; if (c === 404 || c === 410) await db.from('fam_push_subs').delete().eq('endpoint', s.endpoint); else console.error('push failed', c, (e as Error).message); }
  }
  return sent;
}
// `before`: the message is useless after this time (a car wanted at 6am), so it is sent even in quiet hours.
// Respects each person's switched-off types and quiet hours (held until the morning, dropped if stale by then).
async function push(people: Any[], ids: string[], m: { type: string; title: string; body: string; go: string; tag: string; ttlMin?: number; before?: Date }) {
  await Promise.all(people.filter(p => ids.includes(p.id) && !p.off_types.includes(m.type)).map(async p => {
    const payload = { title: m.title, body: m.body, go: m.go, tag: m.tag }, hold = C.holdUntil(p, new Date());
    if (!hold || (m.before && m.before < hold)) return deliver(p.id, payload);
    const expires = new Date(Date.now() + (m.ttlMin ?? 720) * 60e3);
    if (expires > hold) await db.from('fam_outbox').insert({ person: p.id, payload, send_after: hold.toISOString(), expires_at: expires.toISOString() });
  }));
}

// Bin days come from Brisbane City Council's open data (CC BY 4.0). Only a weekday and a zone are kept here, never the address.
async function councilBins() {
  const [c] = await ok(db.from('fam_settings').select('value').eq('key', 'council')); if (!c) return;
  const today = C.localDay(), dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7, monday = C.addDays(today, -dow);
  const r = await fetch(`https://data.brisbane.qld.gov.au/api/explore/v2.1/catalog/datasets/waste-collection-days-collection-weeks/records?limit=8&order_by=week_starting&where=${encodeURIComponent(`week_starting >= date'${monday}'`)}`, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('council ' + r.status);
  const weeks = (await r.json()).results; if (!Array.isArray(weeks) || weeks.length < 3 || weeks.some((w: Any) => !/^\d{4}-\d\d-\d\d$/.test(w.week_starting) || !/^zone [12]$/i.test(w.zone))) throw new Error('council data looks different');
  for (const [id, d] of Object.entries(C.binDates(c.value.weekday, c.value.zone, weeks, today))) await ok(db.from('fam_house').update({ next_day: d }).eq('id', id).eq('auto', true));
}

async function tick() {
  const hour = 'council:' + C.localDay() + (C.localTime() < '12:00' ? 'am' : 'pm'); // twice a day, and a council outage never stops the reminders
  if (!(await db.from('fam_sent').insert({ key: hour, person: '-' })).error) try { await councilBins(); } catch (e) { console.error('bins', (e as Error).message); }
  const s = await load(), now = new Date(); let queued = 0;
  for (const n of C.dueNotifications(s, now)) {
    const { error } = await db.from('fam_sent').insert({ key: n.key, person: n.person }); // already there = already sent
    if (error) continue;
    await push(s.people, [n.person], { type: n.type, title: n.title, body: n.body, go: n.go, tag: n.key.replace(/^dinner\d/, 'dinner'), ttlMin: n.ttlMin }); queued++;
  }
  const held = await ok(db.from('fam_outbox').delete().lte('send_after', now.toISOString()).select('*'));
  for (const h of held) if (new Date(h.expires_at) > now) await deliver(h.person, h.payload);
  if (now.getUTCMinutes() < 5) {
    const old = (d: number) => new Date(+now - d * 864e5).toISOString();
    await db.from('fam_sent').delete().lt('at', old(30)); await db.from('fam_bad_codes').delete().lt('at', old(1)); await db.from('fam_groceries').delete().lt('bought_at', old(180)); await db.from('fam_notes').delete().lt('until', old(1));
    const gone = await ok(db.from('fam_groceries').select('id').lt('bought_at', old(1)).gt('bought_at', old(3))); if (gone.length) await db.from('fam_photos').delete().in('item', gone.map((g: Any) => g.id));
  }
  return { ok: true, queued, held: held.length };
}

async function act(b: Any, me: Any, people: Any[]) {
  const today = C.localDay(), others = people.filter(p => p.id !== me.id).map(p => p.id);
  const known = (v: unknown) => { const p = people.find(x => x.id === v); if (!p) throw new Bad('Pick a person.'); return p.id; };
  const home = async (ids: string[]) => { const s = { events: await ok(db.from('fam_events').select('*').eq('kind', 'away')) }; return ids.filter(p => !C.isAway(s, p, today)); }; // no point telling someone overseas
  switch (b.action) {
    case 'state': return;
    case 'dinner_answer': {
      const d = day(b.day); if (!['yes', 'late', 'no'].includes(b.answer)) throw new Bad('Pick an answer.');
      const [old] = await ok(db.from('fam_answers').select('answer').eq('day', d).eq('person', me.id)); if (old?.answer === b.answer) return;
      await ok(db.from('fam_answers').upsert({ day: d, person: me.id, answer: b.answer, at: new Date().toISOString() }));
      const [plan] = await ok(db.from('fam_plans').select('cook').eq('day', d)), t = C.localTime();
      if (d === today && t >= '16:30' && t < '20:00' && plan?.cook && plan.cook !== me.id) // the headcount already went out, so tell the cook what changed
        await push(people, [plan.cook], { type: 'dinner', title: `${me.name} ${{ yes: 'will be home for dinner', late: 'will be late, save a plate', no: "won't be home for dinner" }[b.answer as string]}`, body: 'Changed since your headcount.', go: 'dinner', tag: 'late-' + me.id, ttlMin: 120 });
      return;
    }
    case 'plan': {
      const d = day(b.day), row: Any = { day: d };
      if ('meal_id' in b) { const m = b.meal_id ? (await ok(db.from('fam_meals').select('id,name').eq('id', uuid(b.meal_id))))[0] : null; row.meal_id = m?.id ?? null; row.meal_name = m?.name ?? (b.meal_name ? text(b.meal_name, 80, 'The meal name') : null); }
      if ('cook' in b) row.cook = b.cook ? known(b.cook) : null;
      await ok(db.from('fam_plans').upsert(row)); return;
    }
    case 'vote': { const k = { day: day(b.day), meal_id: uuid(b.meal_id), person: me.id }; await ok(b.on ? db.from('fam_votes').upsert(k) : db.from('fam_votes').delete().match(k)); return; }
    case 'meal_save': {
      const row: Any = { name: text(b.name, 80, 'The meal name'), quick: !!b.quick, ingredients: (Array.isArray(b.ingredients) ? b.ingredients : []).map((x: Any) => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 40) };
      if ('method' in b) row.method = String(b.method ?? '').trim().slice(0, 3000) || null;
      if (b.id) await ok(db.from('fam_meals').update(row).eq('id', uuid(b.id))); else await ok(db.from('fam_meals').insert(row));
      if (b.id) await syncGroceries(); return;
    }
    case 'meal_delete': await ok(db.from('fam_meals').delete().eq('id', uuid(b.id))); await syncGroceries(); return;
    // The week's dinners: lock in the recipes and the shopping list follows.
    case 'week_save': case 'week_add': {
      const week = day(b.week); if (C.weekOf(week) !== week || week < C.weekOf(today)) throw new Bad('That week has already gone.');
      const known = (await ok(db.from('fam_meals').select('id,name'))), [old] = await ok(db.from('fam_weeks').select('*').eq('week', week));
      const asked = [...new Set((Array.isArray(b.meals) ? b.meals : []).map(uuid))].slice(0, 14), picked = asked.filter(id => known.some((m: Any) => m.id === id));
      const have = [...new Set((Array.isArray(b.have) ? b.have : []).map((x: Any) => String(x).slice(0, 120)))].slice(0, 400);
      if (b.action === 'week_add') {
        const keep = (old?.have ?? []).filter((h: string) => !picked.includes(h.slice(0, 36)));
        await ok(db.from('fam_weeks').upsert({ week, meals: [...new Set([...(old?.meals ?? []), ...picked])], have: [...keep, ...have] })); await syncGroceries(); return;
      }
      if (!picked.length) await ok(db.from('fam_weeks').delete().eq('week', week));
      else await ok(db.from('fam_weeks').upsert({ week, meals: picked, have, locked_by: old?.locked_by ?? me.id, locked_at: old?.locked_at ?? new Date().toISOString() }));
      await syncGroceries();
      if (picked.length && !old?.locked_at) await push(people, await home(others), { type: 'dinner', title: `${me.name} locked in ${week > today ? "next week's" : "this week's"} dinners`, body: picked.map(id => known.find((m: Any) => m.id === id).name).join(', ').slice(0, 170), go: 'dinner', tag: 'week-' + week });
      return;
    }
    case 'grocery_add': {
      const open = await ok(db.from('fam_groceries').select('id,name,added_by').is('bought_at', null)), rows: Any[] = [];
      for (const i of (Array.isArray(b.items) ? b.items : []).slice(0, 60)) {
        const name = text(i.name, 80, 'The item'), on = [...open, ...rows].find((o: Any) => C.sameItem(o.name, name));
        if (on) { if (!on.added_by) await ok(db.from('fam_groceries').update({ added_by: me.id }).eq('id', on.id)); continue; } // someone wants it anyway, so it stays if the recipes change
        rows.push({ id: uuid(i.id), name, aisle: C.aisleFor(name), added_by: me.id });
      }
      if (!rows.length) return;
      await ok(db.from('fam_groceries').upsert(rows, { ignoreDuplicates: true }));
      const [s] = await ok(db.from('fam_shops').select('*'));
      if (s?.person && s.person !== me.id && Date.now() - +new Date(s.at) < 45 * 60e3) await push(people, [s.person], { type: 'shopping', title: `${me.name} added to the list`, body: rows.map(r => r.name).join(', ').slice(0, 160), go: 'shopping', tag: 'add-' + me.id, ttlMin: 45 });
      return;
    }
    case 'grocery_tick': await ok(db.from('fam_groceries').update(b.on ? { bought_by: me.id, bought_at: new Date().toISOString() } : { bought_by: null, bought_at: null }).eq('id', uuid(b.id))); return;
    case 'grocery_remove': {
      const [g] = await ok(db.from('fam_groceries').delete().eq('id', uuid(b.id)).select('name,for_meals'));
      for (const wk of new Set<string>((g?.for_meals ?? []).map((e: string) => e.slice(0, 10)))) { // taken off by hand: remember it, so the recipes do not put it back
        const [w] = await ok(db.from('fam_weeks').select('have').eq('week', wk)); if (!w) continue;
        await ok(db.from('fam_weeks').update({ have: [...new Set([...w.have, ...g.for_meals.filter((e: string) => e.startsWith(wk)).map((e: string) => C.haveKey(e.slice(11), g.name))])] }).eq('week', wk));
      }
      return;
    }
    case 'photo_save': {
      const d = String(b.data ?? ''); if (!/^\/9j\/[A-Za-z0-9+/]+=*$/.test(d) || d.length > 590000) throw new Bad('That photo could not be used. Try another one.');
      const item = uuid(b.id), [g] = await ok(db.from('fam_groceries').select('id').eq('id', item)); if (!g) throw new Bad('That item is gone from the list.');
      await ok(db.from('fam_photos').upsert({ item, data: d, by: me.id, at: new Date().toISOString() })); return;
    }
    case 'photo_delete': await ok(db.from('fam_photos').delete().eq('item', uuid(b.id))); return;
    case 'note_add': {
      const until = C.noteUntil(['hours', 'today', 'tomorrow'].includes(b.for) ? b.for : 'today'), id = uuid(b.id), t = text(b.text, 100, 'The message');
      const fresh = await ok(db.from('fam_notes').upsert({ id, person: me.id, text: t, until: until.toISOString() }, { ignoreDuplicates: true }).select('id')); if (!fresh.length) return;
      await push(people, await home(others), { type: 'notes', title: me.name, body: t, go: 'today', tag: 'note-' + id, ttlMin: Math.min(720, Math.round((+until - Date.now()) / 60e3)) }); return;
    }
    case 'note_delete': await ok(db.from('fam_notes').delete().eq('id', uuid(b.id)).eq('person', me.id)); await ok(db.from('fam_outbox').delete().eq('payload->>tag', 'note-' + b.id)); return;
    case 'shops': {
      const [s] = await ok(db.from('fam_shops').select('*')), live = s?.person && Date.now() - +new Date(s.at) < 45 * 60e3;
      await ok(db.from('fam_shops').upsert(b.on ? { id: 1, person: me.id, at: new Date().toISOString() } : { id: 1, person: null, at: null }));
      if (b.on && !(live && s.person === me.id)) await push(people, await home(others), { type: 'shopping', title: `${me.name} is at the shops`, body: 'Need anything? Add it in the next 10 minutes.', go: 'shopping', tag: 'shops', ttlMin: 30 });
      return;
    }
    // Cars: you claim one, everyone is told, and nobody has to approve it. Only someone it does not suit needs to say anything.
    case 'book': {
      const id = uuid(b.id), car = (await ok(db.from('fam_cars').select('*').eq('id', String(b.car))))[0]; if (!car) throw new Bad('Pick a car.');
      const starts = new Date(b.starts), ends = new Date(b.ends);
      if (isNaN(+starts) || isNaN(+ends) || ends <= starts) throw new Bad('The finish time needs to be after the start time.');
      if (+ends < Date.now()) throw new Bad('That time has already passed.');
      if (+ends - +starts > 31 * 864e5) throw new Bad('That is longer than a month. Check the dates.');
      const note = b.note ? String(b.note).trim().slice(0, 120) || null : null;
      if (!await ok(db.rpc('fam_book', { p_id: id, p_car: car.id, p_person: me.id, p_starts: starts.toISOString(), p_ends: ends.toISOString(), p_note: note })))
        return { clash: C.clashes(await ok(db.from('fam_bookings').select('*').eq('status', 'booked').eq('car', car.id)), car.id, starts, ends) };
      await push(people, await home(others), { type: 'cars', title: `${me.name} has claimed the ${car.name}`, body: `${C.span(starts, ends, today)}${note ? `, ${note}` : ''}. Tap if that doesn't work for you.`, go: 'claim:' + id, tag: 'car-' + id, before: starts }); return;
    }
    case 'unbook': {
      const [x] = await ok(db.from('fam_bookings').update({ status: 'cancelled' }).eq('id', uuid(b.id)).eq('person', me.id).eq('status', 'booked').select('*, fam_cars(name)')); if (!x) return;
      await ok(db.from('fam_outbox').delete().eq('payload->>tag', 'car-' + x.id)); // do not announce in the morning what was cancelled overnight
      const who = (await ok(db.from('fam_objections').select('person').eq('booking', x.id))).map((o: Any) => o.person);
      await push(people, who, { type: 'cars', title: `${me.name} doesn't need the ${x.fam_cars.name} any more`, body: `${C.span(x.starts, x.ends, today)}. Claim it if you need it.`, go: 'cars', tag: 'obj-' + x.id, before: new Date(x.starts) }); return;
    }
    case 'object': {
      const [x] = await ok(db.from('fam_bookings').select('*, fam_cars(name)').eq('id', uuid(b.id)).eq('status', 'booked')); if (!x || +new Date(x.ends) < Date.now()) throw new Bad('That claim is gone. The car is free then.');
      if (x.person === me.id) throw new Bad('That is your own claim.');
      const note = b.note ? String(b.note).trim().slice(0, 160) || null : null;
      const [old] = await ok(db.from('fam_objections').select('note').eq('booking', x.id).eq('person', me.id)); if (old && old.note === note) return;
      await ok(db.from('fam_objections').upsert({ booking: x.id, person: me.id, note, reply: null, at: new Date().toISOString() }));
      await push(people, [x.person], { type: 'cars', title: `The ${x.fam_cars.name} doesn't work for ${me.name}`, body: `${note ? `"${note}" ` : ''}You claimed ${C.span(x.starts, x.ends, today)}.`, go: 'claim:' + x.id, tag: 'obj-' + x.id, before: new Date(x.starts) }); return;
    }
    case 'keep': {
      const [x] = await ok(db.from('fam_bookings').select('*, fam_cars(name)').eq('id', uuid(b.id)).eq('status', 'booked').eq('person', me.id)); if (!x) throw new Bad('That claim is gone.');
      const who = (await ok(db.from('fam_objections').update({ reply: 'keep' }).eq('booking', x.id).is('reply', null).select('person'))).map((o: Any) => o.person);
      await push(people, who, { type: 'cars', title: `${me.name} still needs the ${x.fam_cars.name}`, body: 'Have a chat, or claim another car.', go: 'cars', tag: 'obj-' + x.id, before: new Date(x.starts) }); return;
    }
    case 'event_save': {
      const kind = ['event', 'away', 'birthday', 'visitor'].includes(b.kind) ? b.kind : 'event', start = day(b.start_day), t1 = time(b.start_time);
      const row: Any = { title: text(b.title, 80, 'The title'), kind, people: (Array.isArray(b.people) ? b.people : []).map(known), start_day: start, end_day: kind === 'birthday' ? start : day(b.end_day || start), start_time: t1, end_time: t1 ? time(b.end_time) : null,
        repeat: kind === 'birthday' ? 'yearly' : ['weekly', 'yearly'].includes(b.repeat) ? b.repeat : 'none', note: b.note ? String(b.note).trim().slice(0, 300) || null : null };
      if (row.end_day < row.start_day) throw new Bad('The last day needs to be after the first day.');
      if (row.end_time && row.start_day === row.end_day && row.end_time <= row.start_time) throw new Bad('The finish time needs to be after the start time.');
      if (kind === 'away' && !row.people.length) throw new Bad('Pick who is away.');
      if (b.id) await ok(db.from('fam_events').update(row).eq('id', uuid(b.id))); else await ok(db.from('fam_events').insert({ ...row, added_by: me.id })); return;
    }
    case 'event_delete': await ok(db.from('fam_events').delete().eq('id', uuid(b.id))); return;
    case 'house_save': { const w = Number(b.every_weeks); if (!(w >= 1 && w <= 8)) throw new Bad('Pick how often.'); await ok(db.from('fam_house').update({ next_day: b.next_day ? day(b.next_day) : null, every_weeks: w, auto: false }).eq('id', String(b.id))); return; }
    case 'info_save': { const row = { label: text(b.label, 60, 'The name'), value: text(b.value, 500, 'The detail') }; if (b.id) await ok(db.from('fam_info').update(row).eq('id', uuid(b.id))); else await ok(db.from('fam_info').insert(row)); return; }
    case 'info_delete': await ok(db.from('fam_info').delete().eq('id', uuid(b.id))); return;
    case 'prefs': await ok(db.from('fam_people').update({ ask_dinner: !!b.ask_dinner, off_types: (Array.isArray(b.off_types) ? b.off_types : []).filter((t: string) => t in C.TYPES), quiet_from: time(b.quiet_from), quiet_to: time(b.quiet_to) }).eq('id', me.id)); return;
    case 'subscribe': {
      const s = b.subscription ?? {}; let host = ''; try { const u = new URL(s.endpoint); if (u.protocol === 'https:') host = u.hostname; } catch { /* checked below */ }
      if (!/(^|\.)(push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(host) || !s.keys?.p256dh || !s.keys?.auth) throw new Bad('This phone did not give a working notification address.');
      await ok(db.from('fam_push_subs').upsert({ endpoint: s.endpoint, person: me.id, p256dh: s.keys.p256dh, auth: s.keys.auth })); return;
    }
    case 'unsubscribe': await ok(db.from('fam_push_subs').delete().eq('endpoint', String(b.endpoint))); return;
    case 'test_push': return { sent: await deliver(me.id, { title: 'Notifications are working', body: `You're all set, ${me.name}.`, go: 'today', tag: 'test' }) };
    default: throw new Bad('Update the app: close it and open it again.');
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method === 'GET') { // a phone calendar asking for its feed; the long random token is the key
    const t = new URL(req.url).searchParams.get('cal') ?? ''; if (!/^[0-9a-f]{48}$/.test(t)) return new Response('Not found', { status: 404 });
    const [c] = await ok(db.from('fam_cal').select('person').eq('token', t)); if (!c) return new Response('Not found', { status: 404 });
    return new Response(C.calendarFeed(await load(), c.person), { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, max-age=900' } });
  }
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  let b: Any; try { b = await req.json(); } catch { return json({ error: 'bad request' }, 400); }
  try {
    if (b.action === 'tick') return same(req.headers.get('x-tick-key') ?? '', Deno.env.get('FAMILY_TICK_KEY') ?? '') ? json(await tick()) : json({ error: 'not allowed' }, 401);
    if (!same(String(b.code ?? '').trim().toLowerCase(), Deno.env.get('FAMILY_CODE') ?? '')) {
      const ip = (req.headers.get('x-forwarded-for') ?? '?').split(',')[0].trim(), since = new Date(Date.now() - 15 * 60e3).toISOString();
      const { count } = await db.from('fam_bad_codes').select('*', { count: 'exact', head: true }).eq('ip', ip).gt('at', since);
      if ((count ?? 0) >= 15) return json({ error: 'Too many tries. Wait 15 minutes.' }, 429);
      await db.from('fam_bad_codes').insert({ ip }); return json({ error: "That code isn't right." }, 401);
    }
    const people = await ok(db.from('fam_people').select('*').order('sort'));
    if (b.action === 'hello') return json({ people: people.map((p: Any) => ({ id: p.id, name: p.name, color: p.color })) });
    // The tablet in the kitchen: may look, never touch, and never sees the Wi-Fi password and other house info.
    if (b.me === 'kitchen') return b.action === 'state' ? json({ state: { ...(await load()), info: [] } }) : json({ error: 'The kitchen screen is only for looking.' }, 403);
    const me = people.find((p: Any) => p.id === b.me); if (!me) return json({ error: 'Pick who you are.' }, 403);
    if (b.action === 'photo') { const [p] = await ok(db.from('fam_photos').select('data').eq('item', uuid(b.id))); return json({ data: p?.data ?? null }); }
    if (b.action === 'calendar_link') {
      if (b.fresh) await ok(db.from('fam_cal').delete().eq('person', me.id));
      const token = [...crypto.getRandomValues(new Uint8Array(24))].map(x => x.toString(16).padStart(2, '0')).join('');
      await ok(db.from('fam_cal').upsert({ person: me.id, token }, { onConflict: 'person', ignoreDuplicates: true })); const [c] = await ok(db.from('fam_cal').select('token').eq('person', me.id)); return json({ token: c.token });
    }
    const extra = await act(b, me, b.silent ? people.map((p: Any) => ({ ...p, off_types: Object.keys(C.TYPES) })) : people); // silent = the test suite: nobody's phone buzzes
    return json({ ...(extra ?? {}), state: await load() });
  } catch (e) {
    if (e instanceof Bad) return json({ error: e.message }, 400);
    console.error(b?.action, e); return json({ error: 'Something went wrong. Try again.' }, 500);
  }
});
