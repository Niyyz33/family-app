import * as C from './core.js';
import { API, VAPID } from './config.js';
import { world, weather, weatherLine, ART } from './world.js';
const $ = (q, r = document) => r.querySelector(q), $$ = (q, r = document) => [...r.querySelectorAll(q)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get: (k) => { try { return JSON.parse(localStorage.getItem('fam_' + k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('fam_' + k, JSON.stringify(v)); } catch { /* storage full or off */ } }, del: (k) => localStorage.removeItem('fam_' + k) };
const uid = () => crypto.randomUUID();
let code = store.get('code'), me = store.get('me'), S = store.get('state'), queue = store.get('queue') || [];
let tab = 'today', dinnerDay = C.localDay(), calDay = C.localDay(), calMonth = calDay.slice(0, 7), quick = false, skip = 0, lastDay = C.localDay(), offline = false, people = [];
const main = $('#main'), tabs = $('#tabs'), sheet = $('#sheet');
const today = () => C.localDay(), P = (id) => S.people.find(p => p.id === id) || { id, name: 'Someone', color: '#777' };
const kitchen = () => me === 'kitchen';
const mine = () => P(me), isMe = (id) => id === me, nm = (id) => isMe(id) ? 'You' : P(id).name;
const av = (p, cls = '') => `<span class="av ${cls}" style="background:${esc(p.color)}" aria-hidden="true">${esc(p.name[0])}</span>`;
const dot = (c) => `<span class="dot" style="background:${esc(c)}"></span>`;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

let toastT; const toast = (t) => { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 3200); };

// ---------- talking to the server
class Offline extends Error {}
let seq = 0, shown = 0;
async function call(action, o = {}) {
  const n = ++seq; let r, j;
  try { r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, me, action, ...o }), signal: AbortSignal.timeout(20000) }); j = await r.json(); }
  catch { offline = true; throw new Offline('No signal. Try again in a moment.'); }
  offline = false;
  if (r.status === 401) { signOut(); throw new Error(j.error); }
  if (!r.ok) throw new Error(j.error || 'Something went wrong. Try again.');
  if (j.state && n > shown) { shown = n; S = replay(j.state); store.set('state', S); }
  return j;
}
// Ticks and new items on the shopping list are kept on the phone and sent when there is signal (supermarkets are bad for this).
function replay(s) {
  for (const { action, o } of queue) {
    if (action === 'grocery_add') for (const i of o.items) { if (!s.groceries.some(g => g.id === i.id || (!g.bought_at && C.sameItem(g.name, i.name)))) s.groceries.push({ id: i.id, name: i.name, aisle: C.aisleFor(i.name), added_by: me, bought_at: null, for_meals: [] }); }
    if (action === 'grocery_tick') { const g = s.groceries.find(x => x.id === o.id); if (g) { g.bought_at = o.on ? new Date().toISOString() : null; g.bought_by = o.on ? me : null; } }
  }
  return s;
}
let flushing = false;
async function flush() {
  if (flushing) return; flushing = true;
  try { while (queue.length) { const q = queue[0]; try { await call(q.action, q.o); } catch (e) { if (e instanceof Offline) break; toast(e.message); } if (queue[0] === q) queue.shift(); store.set('queue', queue); } }
  finally { flushing = false; draw(); }
}
function later(action, o) { queue.push({ action, o }); store.set('queue', queue); S = replay(S); draw(); flush(); }
async function send(action, o, done) { // straight to the server, with the reason shown if it fails
  try { const j = await call(action, o); draw(); if (done) toast(done); return j; } catch (e) { toast(e.message); draw(); return null; }
}
const refresh = async () => { if (!code || !me) return; if (queue.length) return flush(); try { await call('state'); } catch { /* shown as offline */ } draw(); };

// ---------- drawing
let lastHtml = '';
const paint = (html) => { if (html === lastHtml) return; lastHtml = html; main.innerHTML = html; };
const ICON = { today: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', dinner: '<path d="M6 3v7a2 2 0 0 0 4 0V3M8 12v9M17 3c-2 1-3 4-3 7 0 2 1 3 3 3v8z"/>', shopping: '<path d="M3 4h2l2.500 11h10l2.500-8H6.500"/><circle cx="9" cy="19.500" r="1.300"/><circle cx="16" cy="19.500" r="1.300"/>', cars: '<path d="M4 16v-4l2-5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1l2 5v4zM4 12h16M5 16v3M19 16v3"/>', calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>' };
const TABN = { today: 'Today', dinner: 'Dinner', shopping: 'Shopping', cars: 'Cars', calendar: 'Calendar' };
function draw() {
  if (!code || !me) return;
  document.body.classList.toggle('kitchen', kitchen()); tabs.hidden = kitchen();
  if (!tabs.children.length) tabs.innerHTML = '<i id="mark"></i>' + Object.keys(TABN).map(k => `<button data-do="tab" data-k="${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>${TABN[k]}</button>`).join('');
  $$('button', tabs).forEach((b, i) => { if (b.dataset.k === tab) { b.setAttribute('aria-current', 'page'); $('#mark').style.transform = `translateX(${i * 100}%)`; } else b.removeAttribute('aria-current'); });
  if (!S || !(kitchen() || S.people.some(p => p.id === me))) { paint(`<div class="skel"></div><div class="skel"></div>${offline ? '<p class="dim">No signal yet. This will load when you are back online.</p>' : ''}`); return; }
  const now = today(); if (now !== lastDay) { if (dinnerDay < now) dinnerDay = now; if (calDay === lastDay) { calDay = now; calMonth = now.slice(0, 7); } lastDay = now; }
  if (kitchen()) { paint(vKitchen()); scene(); weather(draw); return; }
  if (tab === 'shopping') drawShopping(); else paint({ today: vToday, dinner: vDinner, cars: vCars, calendar: vCalendar }[tab]());
  scene(); weather(draw); slide();
}
const head = (title, sub, right = '') => { topBar = { title, sub, right }; return offline ? `<p class="card warn">No signal. Showing the last saved copy.</p>` : ''; };
let topBar = {};
const outNow = () => Object.fromEntries(S.cars.flatMap(c => { const n = Date.now(), b = S.bookings.find(x => x.car === c.id && x.status === 'booked' && +new Date(x.starts) <= n && +new Date(x.ends) > n); return b ? [[artOf(c), b]] : []; }));
const artOf = (c) => c.name.toLowerCase().trim();
const freeLine = (c) => { const n = Date.now(), x = S.bookings.filter(b => b.car === c.id && b.status === 'booked' && +new Date(b.ends) > n).sort((a, b) => a.starts.localeCompare(b.starts)), cur = x.find(b => +new Date(b.starts) <= n), nx = x.find(b => +new Date(b.starts) > n && C.localDay(b.starts) === today()); return cur ? `${nm(cur.person)} until ${C.niceTime(C.localTime(cur.ends))}` : nx ? `Free until ${C.niceTime(C.localTime(nx.starts))}` : 'Free today'; };
function scene() { // the picture at the top follows what is true right now
  const t = C.localTime(), d = today(), out = outNow(), tags = {}, bin = S.house.filter(h => h.kind === 'bin' && ((C.houseDue(h, C.addDays(d, 1)) && t >= '12:00') || (C.houseDue(h, d) && t < '12:00')));
  for (const c of S.cars) { const k = artOf(c); if (tab === 'cars' && !kitchen()) tags[k] = out[k] ? `${nm(out[k].person)} ${isMe(out[k].person) ? 'have' : 'has'} it` : c.name; else if ((tab === 'today' || kitchen()) && out[k]) tags[k] = nm(out[k].person); }
  world({ view: kitchen() ? 'kitchen' : tab, time: t, ...topBar, lit: !!planOf(tab === 'dinner' ? dinnerDay : d).meal_name, bins: bin.length ? (bin.some(h => h.id === 'green') ? 'green' : 'yellow') : '', out, tags });
}
const ANS = { yes: ['Home', 'yes'], late: ['Late, save a plate', 'late'], no: ['Not home', 'no'], away: ['Away', 'no'], off: ['Not asked', 'no'], unknown: ['No answer yet', 'no'] };
const answerBtns = (day) => { const a = C.dinnerStatus(S, me, day); return `<div class="btns">${[['yes', 'Yes'], ['late', 'Late'], ['no', 'No']].map(([k, l]) => `<button class="btn ${a === k ? '' : 'alt'}" aria-pressed="${a === k}" data-do="answer" data-day="${day}" data-a="${k}">${l}</button>`).join('')}</div>`; };
const planOf = (day) => S.plans.find(p => p.day === day) || {};
const carName = (id) => (S.cars.find(c => c.id === id) || {}).name || 'car';
const myNo = (b) => (b.objections || []).find(o => isMe(o.person)), claimOf = (id) => S.bookings.find(b => b.id === id);
const claimBtn = (b) => isMe(b.person) ? `<button class="link" data-do="unbook" data-id="${b.id}">Cancel</button>` : `<button class="link" data-do="claim" data-id="${b.id}">${myNo(b) ? 'You said no' : "Doesn't suit?"}</button>`;
const bLine = (b) => `<div class="row">${av(P(b.person))}<div class="grow"><b>${esc(nm(b.person))}: ${esc(carName(b.car))}</b><p class="dim">${esc(C.span(b.starts, b.ends, today()))}${b.note ? '. ' + esc(b.note) : ''}</p></div>${claimBtn(b)}</div>`;
const askCards = () => S.bookings.filter(b => isMe(b.person)).map(b => { const os = (b.objections || []).filter(o => !o.reply); return os.length ? `<div class="card ask"><h3>The ${esc(carName(b.car))} doesn't work for ${esc(C.listNames(os.map(o => P(o.person).name)))}</h3>${os.filter(o => o.note).map(o => `<p>${esc(P(o.person).name)}: ${esc(o.note)}</p>`).join('')}<p class="dim">You claimed ${esc(C.span(b.starts, b.ends, today()))}.</p><div class="btns"><button class="btn" data-do="release" data-id="${b.id}">Let it go</button><button class="btn alt" data-do="keep" data-id="${b.id}">I still need it</button></div></div>` : ''; }).join('');
const evWho = (e) => e.people.length ? C.listNames(e.people.map(p => P(p).name)) : 'Everyone';
const evRow = (e) => `<button class="row" data-do="event" data-id="${e.id}"><span class="dots">${(e.people.length ? e.people : S.people.map(p => p.id)).slice(0, 5).map(p => dot(P(p).color)).join('')}</span><span class="grow"><b>${esc(e.title)}</b><br><span class="dim">${[e.start_time ? C.niceTime(e.start_time) + (e.end_time ? ' to ' + C.niceTime(e.end_time) : '') : e.end_day > e.start_day && e.repeat === 'none' ? 'Until ' + C.niceDay(e.end_day, today()) : 'All day', evWho(e)].map(esc).join(' · ')}</span></span></button>`;
const alertsCard = () => 'Notification' in window && Notification.permission === 'default' || ('Notification' in window && Notification.permission === 'granted' && !mine().alerts) ? `<div class="card ask"><h3>Turn on notifications</h3><p class="dim">For the dinner question, car bookings and bin night.</p><div class="btns"><button class="btn" data-do="alerts">Turn on</button></div></div>` : '';

const SHORT = { yes: ['Home', 'yes'], late: ['Late', 'late'], no: ['Out', 'no'], away: ['Away', 'no'], off: ['Not asked', 'no'], unknown: ['Waiting', 'no'] };
let again = false, lastTab = '';
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
function slide() { // the page comes in from the side its tab is on
  if (lastTab === tab) return; const k = Object.keys(TABN), dir = !lastTab ? 0 : Math.sign(k.indexOf(tab) - k.indexOf(lastTab)); lastTab = tab;
  if (dir && !calm() && main.animate) main.animate([{ transform: `translateX(${dir * 42}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
}
const face = (p, day) => { const st = C.dinnerStatus(S, p.id, day), [l, c] = SHORT[st]; return `<div class="f-${c} s-${st}">${av(p)}<span>${esc(p.name)}</span><span class="${c}">${l}</span></div>`; };
function vToday() {
  const st = C.dinnerStatus(S, me, today()), done = ['yes', 'late', 'no', 'away', 'off'].includes(st);
  const d = today(), plan = planOf(d), tm = C.addDays(d, 1), due = [d, tm].flatMap(x => S.house.filter(h => C.houseDue(h, x)).map(h => [h, x]));
  const bk = S.bookings.filter(b => b.status === 'booked' && C.localDay(b.starts) <= tm), evs = C.eventsOn(S.events, d), ev2 = C.eventsOn(S.events, tm);
  const wait = S.people.filter(p => C.dinnerStatus(S, p.id, d) === 'unknown'), sorted = plan.meal_name && !wait.length;
  return head(C.niceDay(d), weatherLine(d, C.localTime()), `<button class="av me" style="background:${esc(mine().color)}" data-do="settings" aria-label="Your settings">${esc(mine().name[0])}</button>`)
    + alertsCard() + askCards() + notesBlock()
    + (weekend() && !weekRow(C.nextWeek(d)).locked_at ? `<div class="card ask"><h3>Next week's dinners</h3><p class="dim">Not picked yet. The groceries go on the shopping list for you.</p><div class="btns"><button class="btn" data-do="planweek" data-week="${C.nextWeek(d)}">Pick the recipes</button></div></div>` : '')
    + (S.shop ? `<div class="card shop"><h3>${isMe(S.shop.person) ? "You're" : esc(P(S.shop.person).name) + ' is'} at the shops</h3><p class="dim">Since ${C.niceTime(C.localTime(S.shop.at))}</p><div class="btns"><button class="btn" data-do="tab" data-k="shopping">${isMe(S.shop.person) ? 'Open the list' : 'Add something'}</button></div></div>` : '')
    + `<section class="tonight"><p class="dim">${sorted ? 'Tonight is sorted' : 'Dinner tonight'}</p><button class="meal" data-do="tab" data-k="dinner">${plan.meal_name ? esc(plan.meal_name) : 'Not decided yet'}</button>${plan.cook ? `<p class="dim">${isMe(plan.cook) ? "You're" : esc(P(plan.cook).name) + ' is'} cooking</p>` : ''}
      ${done && !again ? '' : `<p class="q">Are you home for dinner?</p>${answerBtns(d)}`}<div class="five">${S.people.map(p => face(p, d)).join('')}</div>${done && !again ? `<div class="said"><span>You said: <b>${ANS[st][0]}</b></span><button class="link" data-do="again">Change</button></div>` : ''}</section>`
    + (due.length ? `<h2>Around the house</h2><div class="card list">${due.map(([h, x]) => `<div class="row"><div class="grow"><b>${h.kind === 'bin' ? esc(h.label) + ' bin' : 'Cleaners'}</b><p class="dim">${h.kind === 'bin' ? (x === d ? 'Collected today' : 'Put it out tonight') : x === d ? 'Here today' : 'Tomorrow, tidy your room tonight'}</p></div></div>`).join('')}</div>` : '')
    + (bk.length ? `<h2>Cars</h2><div class="card list">${bk.map(bLine).join('')}</div>` : '')
    + (evs.length || ev2.length ? `<h2>What's on</h2>${evs.length ? `<div class="card list">${evs.map(evRow).join('')}</div>` : ''}${ev2.length ? `<p class="aisle">Tomorrow</p><div class="card list">${ev2.map(evRow).join('')}</div>` : ''}` : '')
    + (bk.length || evs.length || ev2.length ? '' : '<p class="quiet">Nothing else on today or tomorrow. All the cars are free.</p>')
    + `<h2>House info</h2><div class="card list">${S.house.map(h => { const n = C.houseNext(h, d); return `<button class="row" data-do="house" data-id="${h.id}"><span class="grow"><b>${esc(h.label)}${h.kind === 'bin' ? ' bin' : ''}</b></span><span class="dim">${n ? esc(C.niceDay(n, d)) : 'Set the day'}</span></button>`; }).join('')}${S.info.map(i => `<button class="row" data-do="info" data-id="${i.id}"><span class="grow"><b>${esc(i.label)}</b></span><span class="dim">Show</span></button>`).join('')}<button class="row link" data-do="info">Add Wi-Fi or something else</button></div>`;
}
const noteRow = (n) => `<div class="note">${av(P(n.person))}<p class="grow"><b>${esc(nm(n.person))}</b> ${esc(n.text)}</p>${isMe(n.person) ? `<button class="link" data-do="unnote" data-id="${n.id}">Remove</button>` : ''}</div>`;
const notesBlock = () => { const ns = C.liveNotes(S); return `<div class="notes">${ns.map(noteRow).join('')}<button class="tell" data-do="note">${PLUS}Tell everyone something</button></div>`; };
const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H10l-5 4v-4H4z"/></svg>', CAMERA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h4l1.500-2.500h5L16 7h4v12H4z"/><circle cx="12" cy="12.800" r="3.600"/></svg>';

// ---------- the tablet in the kitchen: everything at a glance, nothing to press
function vKitchen() {
  const d = today(), t = C.localTime(), tm = C.addDays(d, 1), plan = planOf(d), due = [d, tm].flatMap(x => S.house.filter(h => C.houseDue(h, x)).map(h => [h, x])), open = S.groceries.filter(g => !g.bought_at), evs = [d, tm].flatMap(x => C.eventsOn(S.events, x).map(e => [x, e])).slice(0, 5), ns = C.liveNotes(S);
  const line = (a, b) => `<div class="kl"><b>${a}</b><span>${b}</span></div>`;
  return head(C.niceTime(t).replace(/(am|pm)$/, ' $1'), [C.niceDay(d), weatherLine(d, t)].filter(Boolean).join('. '))
    + (ns.length ? `<div class="notes">${ns.slice(0, 4).map(noteRow).join('')}</div>` : '')
    + `<section class="tonight"><p class="dim">Dinner tonight${plan.cook ? `. ${esc(P(plan.cook).name)} is cooking` : ''}</p><p class="meal">${plan.meal_name ? esc(plan.meal_name) : 'Not decided yet'}</p><div class="five">${S.people.map(p => face(p, d)).join('')}</div></section>
    <h2>Cars</h2>${S.cars.map(c => line(esc(c.name), esc(freeLine(c)))).join('')}`
    + (due.length ? `<h2>Around the house</h2>${due.map(([h, x]) => line(esc(h.label), h.kind === 'bin' ? (x === d ? 'Collected today' : 'Put it out tonight') : x === d ? 'Here today' : 'Here tomorrow')).join('')}` : '')
    + (evs.length ? `<h2>What's on</h2>${evs.map(([x, e]) => line(esc(e.title), `${C.niceDay(x, d)}${e.start_time ? ', ' + C.niceTime(e.start_time) : ''}`)).join('')}` : '')
    + (open.length ? `<h2>Shopping</h2><p class="klist">${esc(open.slice(0, 14).map(g => g.name).join(', '))}${open.length > 14 ? ` and ${open.length - 14} more` : ''}</p>` : '') + '<button class="link" data-do="leave">Leave the kitchen screen</button>';
}
const whoList = (day) => S.people.map(p => { const [l, c] = ANS[C.dinnerStatus(S, p.id, day)]; return `<div>${dot(p.color)}<span>${esc(p.name)}</span><span class="${c}">${l}</span></div>`; }).join('');

const weekRow = (wk) => (S.weeks || []).find(w => w.week === wk) || { week: wk, meals: [], have: [], got: [] };
const mealOf = (id) => S.meals.find(m => m.id === id), inWeek = (w) => w.meals.map(mealOf).filter(Boolean);
const weekName = (wk) => wk === C.weekOf(today()) ? 'This week' : 'Next week', votesFor = (wk, id) => S.votes.filter(v => v.day === wk && v.meal_id === id);
const weekend = () => [0, 6].includes(new Date(today() + 'T00:00:00Z').getUTCDay());
const voteLine = (v) => v.length ? `${v.length === 1 ? '1 vote' : v.length + ' votes'}: ${C.listNames(v.map(x => nm(x.person)))}` : '';
function weekRecipes(d, plan) { // the recipes locked in for the week this night is in
  const w = weekRow(C.weekOf(d)), ms = inWeek(w); if (!ms.length) return '';
  const night = (m) => S.plans.find(p => p.meal_id === m.id && C.weekOf(p.day) === w.week);
  return `<h2>${weekName(w.week)}'s recipes</h2><div class="card list">${ms.map(m => { const n = night(m); return `<div class="row"><button class="itm" data-do="recipe" data-id="${m.id}"><span class="grow"><b>${esc(m.name)}</b><br><span class="dim">${n ? C.niceDay(n.day, today()) : m.quick ? 'Quick, not used yet' : 'Not used yet'}</span></span></button>${!n && !plan.meal_name ? `<button class="chip" data-do="pick" data-id="${m.id}">Pick</button>` : ''}</div>`; }).join('')}</div><button class="link" data-do="planweek" data-week="${w.week}">Change these recipes</button>`;
}
function nextDinners() { // Saturday's job: choose next week's recipes
  const nw = C.nextWeek(today()), w = weekRow(nw), ms = inWeek(w);
  if (w.locked_at && ms.length) return `<h2>Next week's dinners</h2><div class="card"><p>${esc(ms.map(m => m.name).join(', '))}</p><p class="dim">Locked in by ${esc(w.locked_by ? (isMe(w.locked_by) ? 'you' : nm(w.locked_by)) : 'someone')}. The groceries are on the shopping list.</p><div class="btns"><button class="btn alt" data-do="planweek" data-week="${nw}">Change recipes</button></div></div>`;
  const ideas = C.suggestMeals(S, nw, { skip, count: 3 });
  return `<h2>Next week's dinners</h2><div class="card ${weekend() ? 'ask' : ''}"><p>Pick 5 or 6 recipes and everything they need goes on the shopping list.</p><div class="btns"><button class="btn" data-do="planweek" data-week="${nw}">Pick the recipes</button></div></div>
    ${ideas.length ? `<p class="aisle">Vote for what you feel like</p><div class="card list">${ideas.map(m => { const v = votesFor(nw, m.id), my = v.some(x => isMe(x.person)); return `<div class="row"><button class="itm" data-do="recipe" data-id="${m.id}"><span class="grow"><b>${esc(m.name)}</b>${v.length || m.quick ? `<br><span class="dim">${esc(voteLine(v) || 'Quick')}</span>` : ''}</span></button><button class="chip" aria-pressed="${my}" data-do="vote" data-id="${m.id}" data-on="${my ? '' : 1}">${my ? 'Voted' : 'Vote'}</button></div>`; }).join('')}</div><button class="link" data-do="more">Show others</button>` : ''}`;
}
function vDinner() {
  const d = dinnerDay, t = today(), plan = planOf(d), w = weekRow(C.weekOf(d)), has = inWeek(w).length, thisWeek = w.week === C.weekOf(t), ms = has || plan.meal_name ? [] : C.suggestMeals(S, d, { quick, skip });
  const first = weekend() && !weekRow(C.nextWeek(t)).locked_at;
  return head('', '') + `<div class="ptitle"><h1>Dinner</h1></div>${first ? nextDinners() + '<h2>Each night</h2>' : ''}<div class="days">${[...Array(7)].map((_, i) => { const x = C.addDays(t, i), [wd, n] = C.niceDay(x).split(' '); return `<button data-do="dday" data-day="${x}" aria-pressed="${x === d}" aria-label="${C.niceDay(x)}">${wd}<b>${n}</b></button>`; }).join('')}</div>`
    + `<div class="card"><p class="dim">${C.niceDay(d, t)}</p><p class="big">${plan.meal_name ? esc(plan.meal_name) : 'Not decided yet'}</p><p class="dim">${plan.cook ? `${isMe(plan.cook) ? "You're" : esc(P(plan.cook).name) + ' is'} cooking` : 'No cook yet'}</p>
       ${mealOf(plan.meal_id) ? `<div class="btns"><button class="btn" data-do="recipe" data-id="${plan.meal_id}">See the recipe</button></div>` : ''}<div class="btns"><button class="btn alt" data-do="cook">${plan.cook ? 'Change cook' : "Who's cooking?"}</button>${plan.meal_name ? `<button class="btn alt" data-do="clearmeal">Change meal</button>` : ''}</div>${mealOf(plan.meal_id) && !w.meals.includes(plan.meal_id) ? `<button class="link" data-do="ingredients" data-id="${plan.meal_id}">Add ingredients to shopping</button>` : ''}</div>`
    + (plan.meal_name || has ? '' : `<h2>Ideas</h2><div class="chips" style="margin-bottom:10px"><button class="chip" data-do="quick" aria-pressed="${quick}">Quick ones only</button><button class="chip" data-do="more">Show others</button></div>
       ${ms.length ? `<div class="card list">${ms.map(m => `<div class="row"><button class="itm" data-do="recipe" data-id="${m.id}"><span class="grow"><b>${esc(m.name)}</b>${m.quick ? '<br><span class="dim">Quick</span>' : ''}</span></button><button class="chip" data-do="pick" data-id="${m.id}">Pick</button></div>`).join('')}</div>` : '<div class="card"><p>No recipes saved yet. Add a few your family likes.</p></div>'}`)
    + weekRecipes(d, plan) + (plan.meal_name ? '' : '<button class="btn alt wide" data-do="own">Something else</button>')
    + `<div class="card" style="margin-top:14px"><b>Are you home${d === t ? ' tonight' : ''}?</b>${answerBtns(d)}<div class="who" style="margin-top:16px">${whoList(d)}</div></div>`
    + (first || !thisWeek ? '' : nextDinners())
    + `<button class="link" data-do="meals">Our recipes (${S.meals.length})</button>`;
}
const forLine = (g) => { const n = [...new Set((g.for_meals || []).map(e => (mealOf(e.slice(11)) || {}).name).filter(Boolean))]; return n.length ? `<br><span class="dim">${esc(n.join(', '))}</span>` : ''; };
function drawShopping() { // the add box stays put while the list under it updates, so typing is never interrupted
  if (!$('#glist')) { lastHtml = ''; main.innerHTML = '<div id="ghead"></div><form class="addbar" id="gform"><input id="gin" placeholder="Add milk, eggs, bread" aria-label="Add to the shopping list" autocomplete="off" enterkeyhint="done" maxlength="300"><button class="btn">Add</button></form><div id="glist"></div>'; }
  const open = S.groceries.filter(g => !g.bought_at), done = S.groceries.filter(g => g.bought_at).sort((a, b) => b.bought_at.localeCompare(a.bought_at)), at = S.shop && isMe(S.shop.person);
  const reg = S.regulars.filter(r => !open.some(g => C.sameItem(g.name, r)));
  const row = (g) => `<div class="row item ${g.bought_at ? 'done' : ''}"><button class="itm" data-do="tick" data-id="${g.id}" data-on="${g.bought_at ? '' : 1}" aria-pressed="${!!g.bought_at}"><span class="tick">${g.bought_at ? '✓' : ''}</span><span class="grow">${esc(g.name)}${g.amount ? ` <b class="amt">${esc(g.amount)}</b>` : ''}${forLine(g)}</span>${g.bought_at || g.added_by ? `<span class="dim">${esc(nm(g.bought_at ? g.bought_by : g.added_by))}</span>` : ''}</button>${g.bought_at ? '' : `<button class="pic ${g.photo ? 'has' : ''}" data-do="photo" data-id="${g.id}" aria-label="${g.photo ? 'See the photo of' : 'Add a photo of'} ${esc(g.name)}">${CAMERA}</button>`}</div>`;
  const h = head('', '') + `<div class="ptitle"><h1>Shopping</h1><span class="dim">${open.length ? `${open.length} to get` : 'Nothing to get'}</span></div>` + (S.shop && !at ? `<div class="card shop"><b>${esc(P(S.shop.person).name)} is at the shops now.</b> Add what you need.</div>` : '');
  const l = AISLES().map(a => { const x = open.filter(g => g.aisle === a); return x.length ? `<p class="aisle">${a}</p><div class="card list">${x.map(row).join('')}</div>` : ''; }).join('')
    + (reg.length ? `<p class="aisle">Usuals</p><div class="chips">${reg.map(r => `<button class="chip" data-do="reg" data-n="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : '')
    + `<div class="btns" style="margin:20px 0"><button class="btn ${at ? 'alt' : ''}" data-do="shops" data-on="${at ? '' : 1}">${at ? "I've finished shopping" : "I'm at the shops"}</button></div>`
    + (done.length ? `<p class="aisle">Got it</p><div class="card list">${done.map(row).join('')}</div>` : '') + (open.length ? '<button class="link" data-do="tidy">Remove an item</button>' : '');
  for (const [q, v] of [['#ghead', h], ['#glist', l]]) { const el = $(q); if (el._h !== v) { el._h = v; el.innerHTML = v; } }
}
const AISLES = () => C.AISLES;

function vCars() {
  const now = Date.now(), t = today(), bk = S.bookings.filter(b => b.status === 'booked');
  return head('', '') + '<h1>Cars</h1><p class="dim" style="margin-bottom:14px">Claim one only if you need it at a set time. Otherwise just take it.</p>' + askCards()
    + `<button class="btn wide" data-do="bookcar" style="margin-bottom:14px">I need a car</button>`
    + S.cars.map(c => { const x = bk.filter(b => b.car === c.id), cur = x.find(b => +new Date(b.starts) <= now); return `<div class="card carcard"><div class="chead"><div><h3>${esc(c.name)}</h3><p class="${cur ? 'late' : 'yes'}">${esc(freeLine(c))}</p>${(c.usual || []).length ? `<p class="dim">Usually ${esc(C.listNames(c.usual.map(p => isMe(p) ? 'you' : nm(p))))}</p>` : ''}</div><img src="${ART}car-${esc(artOf(c))}.webp" onerror="this.remove()" alt="" width="900" height="520"></div>${x.map(b => `<div class="row">${av(P(b.person))}<span class="grow"><b>${esc(nm(b.person))}</b><br><span class="dim">${esc(C.span(b.starts, b.ends, t))}${b.note ? '. ' + esc(b.note) : ''}</span></span>${claimBtn(b)}</div>`).join('')}</div>`; }).join('');
}
function vCalendar() {
  const t = today(), first = calMonth + '-01', lead = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7, [y, m] = calMonth.split('-').map(Number), n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [...Array(n)].map((_, i) => { const x = `${calMonth}-${String(i + 1).padStart(2, '0')}`, evs = C.eventsOn(S.events, x), cs = [...new Set(evs.flatMap(e => e.people.length ? e.people.map(p => P(p).color) : ['var(--dim)']))].slice(0, 4); return `<button data-do="cday" data-day="${x}" class="${x === t ? 'today' : ''}" aria-pressed="${x === calDay}" aria-label="${C.niceDay(x)}${evs.length ? ', ' + evs.length + ' on' : ''}">${i + 1}<span class="dots">${cs.map(dot).join('')}</span></button>`; });
  const evs = C.eventsOn(S.events, calDay), bk = S.bookings.filter(b => b.status === 'booked' && C.localDay(b.starts) <= calDay && C.localDay(b.ends) >= calDay), next = [];
  for (let i = 1; i <= 60 && next.length < 6; i++) { const x = C.addDays(calDay, i); for (const e of C.eventsOn(S.events, x)) if (next.length < 6 && !evs.includes(e) && !next.some(q => q[1] === e)) next.push([x, e]); }
  return head('Calendar', '') + `<div class="card"><div class="mhead"><button class="btn alt" data-do="month" data-n="-1" aria-label="Last month">‹</button><b>${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]} ${y}</b><button class="btn alt" data-do="month" data-n="1" aria-label="Next month">›</button></div><div class="month">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<span>${d}</span>`).join('')}${'<i></i>'.repeat(lead)}${cells.join('')}</div></div>
    <h2>${C.niceDay(calDay, t)}</h2>${evs.length || bk.length ? `<div class="card list">${evs.map(evRow).join('')}${bk.map(bLine).join('')}</div>` : '<div class="card"><p>Nothing on.</p></div>'}<button class="btn wide" data-do="event">Add to calendar</button><button class="link" data-do="phonecal">Show this in my phone's calendar</button>
    ${next.length ? `<h2>Coming up</h2>${next.map(([x, e]) => `<p class="aisle">${C.niceDay(x, t)}</p><div class="card list">${evRow(e)}</div>`).join('')}` : ''}`;
}

// ---------- pop-up sheets
function open(title, body, onSubmit) {
  sheet.innerHTML = `<form class="sheet" novalidate><div class="head"><h2>${title}</h2><button type="button" class="btn alt" data-do="close">Close</button></div>${body}<p class="err" role="alert"></p></form>`;
  $('form', sheet).onsubmit = async (e) => { e.preventDefault(); if (!onSubmit) return; const b = $$('button.btn:not([type=button])', sheet); b.forEach(x => x.disabled = true); $('.err', sheet).textContent = ''; try { if (await onSubmit(new FormData(e.target)) !== false) close(); } catch (x) { $('.err', sheet).textContent = x.message; } b.forEach(x => x.disabled = false); draw(); };
  if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0;
}
const close = () => sheet.open && sheet.close();
sheet.addEventListener('click', e => { if (e.target === sheet) close(); });
const chips = (name, opts, sel, multi) => `<div class="chips" data-chips="${name}" ${multi ? 'data-multi' : ''}>${opts.map(([v, l]) => `<button type="button" class="chip" data-v="${esc(v)}" aria-pressed="${multi ? sel.includes(v) : v === sel}">${esc(l)}</button>`).join('')}</div>`;
const picked = (name) => $$(`[data-chips="${name}"] [aria-pressed=true]`, sheet).map(x => x.dataset.v);
const hourNext = (n = 1) => { const h = Math.min(23, +C.localTime().slice(0, 2) + n); return String(h).padStart(2, '0') + ':00'; };

function bookSheet(pre = {}) {
  const d = pre.day || (+C.localTime().slice(0, 2) >= 22 ? C.addDays(today(), 1) : today()), late = d !== today();
  open('I need a car', `<label for="b1">Day</label><input id="b1" type="date" name="day" value="${d}" min="${today()}" required>
    <div class="two"><div><label for="b2">From</label><input id="b2" type="time" name="from" value="${pre.from || (late ? '10:00' : hourNext(1))}" required></div><div><label for="b3">Until</label><input id="b3" type="time" name="to" value="${pre.to || (late ? '12:00' : hourNext(1) >= '22:00' ? '23:59' : hourNext(3))}" required></div></div>
    <p class="dim" id="over" style="margin-top:6px"></p><label>Which car?</label><div id="carpick"></div><label for="b4">What for? (optional)</label><input id="b4" name="note" maxlength="120" value="${esc(pre.note || '')}"><div class="btns"><button class="btn">Claim it</button></div>`,
    async (f) => {
      const w = when(f), car = picked('car')[0]; if (!w) throw new Error('Fill in the day and both times.'); if (!car) throw new Error('Pick a car.');
      const o = { id: uid(), car, starts: w.a, ends: w.b, note: f.get('note') }, j = await call('book', o); if (!j.clash) { toast('Claimed. Everyone has been told.'); return; }
      clash(o, j.clash); return false;
    });
  const when = (f) => { const a = f.get('from'), b = f.get('to'), x = f.get('day'); return a && b && x ? { a: C.toInstant(x, a).toISOString(), b: C.toInstant(b <= a ? C.addDays(x, 1) : x, b).toISOString(), over: b <= a } : null; };
  const upd = () => { const w = when(new FormData($('form', sheet))), sel = picked('car')[0]; $('#over').textContent = w && w.over ? 'Finishes the next day.' : '';
    $('#carpick').innerHTML = chips('car', S.cars.map(c => { const x = w && C.clashes(S.bookings, c.id, w.a, w.b)[0]; return [c.id, x ? `${c.name} (${nm(x.person)} has it)` : c.name]; }), sel); };
  $$('#b1,#b2,#b3', sheet).forEach(i => i.oninput = upd); upd();
}
function clash(o, hits) {
  const h = hits[0], free = S.cars.filter(c => c.id !== o.car && !C.clashes(S.bookings, c.id, o.starts, o.ends).length);
  open(`The ${esc(carName(o.car))} is already claimed`, `<div class="card"><b>${esc(nm(h.person))}</b><p class="dim">${esc(C.span(h.starts, h.ends, today()))}${h.note ? '. ' + esc(h.note) : ''}</p></div>${free.length ? `<p>Nobody has claimed these for that time:</p><div class="btns">${free.map(c => `<button type="button" class="btn" data-car="${c.id}">Claim the ${esc(c.name)}</button>`).join('')}</div>` : '<p>Every car is claimed at that time.</p>'}${isMe(h.person) ? '' : `<div class="btns"><button type="button" class="btn alt" data-do="claim" data-id="${h.id}">Tell ${esc(P(h.person).name)} you need it</button></div>`}`);
  $$('[data-car]', sheet).forEach(b => b.onclick = async () => { const n = { ...o, car: b.dataset.car, id: uid() }; try { const j = await call('book', n); if (j.clash) return clash(n, j.clash); close(); toast('Claimed. Everyone has been told.'); draw(); } catch (e) { $('.err', sheet).textContent = e.message; } });
}
function claimSheet(b) {
  if (!b) { toast('That claim is finished or cancelled'); return; }
  if (isMe(b.person)) return;
  const n = P(b.person).name, my = myNo(b);
  open(`${esc(n)} has claimed the ${esc(carName(b.car))}`, `<p class="big">${esc(C.span(b.starts, b.ends, today()))}</p>${b.note ? `<p class="dim">${esc(b.note)}</p>` : ''}${my && my.reply ? `<div class="card warn" style="margin-top:12px">${esc(n)} still needs it. Have a chat, or claim another car.</div>` : ''}<p style="margin-top:12px">If that's fine, you don't need to do anything.</p><label for="n1">If it doesn't work for you, say why (optional)</label><input id="n1" name="note" maxlength="160" placeholder="I need it for work at 3" value="${esc(my ? my.note : '')}"><div class="btns"><button type="button" class="btn alt" data-do="close">That's fine</button><button class="btn">Doesn't work for me</button></div>`,
    async (f) => { await call('object', { id: b.id, note: f.get('note') }); toast(`${n} has been told`); });
}
function eventSheet(e) {
  const x = e || { kind: 'event', title: '', people: [me], start_day: calDay, end_day: calDay, repeat: 'none' };
  open(e ? 'Edit' : 'Add to calendar', `${chips('kind', [['event', 'Event'], ['away', 'Away'], ['birthday', 'Birthday'], ['visitor', 'Visitors']], x.kind)}
    <label for="e1">What is it?</label><input id="e1" name="title" maxlength="80" value="${esc(x.title)}"><label id="wholab">Who?</label>${chips('people', S.people.map(p => [p.id, p.name]), x.people, true)}<p class="dim" id="whohint" style="margin-top:6px"></p>
    <div class="two"><div><label for="e2" id="d1lab">Day</label><input id="e2" type="date" name="start_day" value="${x.start_day}"></div><div data-hide="birthday"><label for="e3">Last day</label><input id="e3" type="date" name="end_day" value="${x.end_day}"></div></div>
    <div class="two" data-hide="birthday away"><div><label for="e4">Starts (optional)</label><input id="e4" type="time" name="start_time" value="${x.start_time || ''}"></div><div><label for="e5">Ends (optional)</label><input id="e5" type="time" name="end_time" value="${x.end_time || ''}"></div></div>
    <div data-hide="birthday away"><label>Repeats</label>${chips('repeat', [['none', 'No'], ['weekly', 'Every week'], ['yearly', 'Every year']], x.repeat)}</div>
    <label for="e6">Notes (optional)</label><textarea id="e6" name="note" maxlength="300">${esc(x.note || '')}</textarea>${e ? '' : '<label class="check" data-hide="birthday away visitor" style="margin-top:10px"><input type="checkbox" name="car">I need a car for this</label>'}
    <div class="btns"><button class="btn">Save</button>${e ? `<button type="button" class="btn bad" data-del>Delete</button>` : ''}</div>`,
    async (f) => {
      const kind = picked('kind')[0], ppl = picked('people'), names = C.listNames(ppl.map(p => P(p).name)), o = Object.fromEntries(f);
      const title = o.title.trim() || (kind === 'away' && names ? `${names} away` : kind === 'birthday' && names ? `${names}'s birthday` : ''); if (!title) throw new Error('Type what it is.');
      const wantCar = o.car && kind === 'event'; delete o.car; if (wantCar && !o.start_time) throw new Error('Add a start time so the car can be booked.');
      await call('event_save', { ...o, id: e && e.id, title, kind, people: ppl, repeat: picked('repeat')[0] || 'none' }); toast('Saved');
      if (wantCar) { bookSheet({ day: o.start_day, from: o.start_time, to: o.end_time || (o.start_time < '21:00' ? String(+o.start_time.slice(0, 2) + 2).padStart(2, '0') + o.start_time.slice(2) : '23:59'), note: title }); return false; }
    });
  const upd = () => { const k = picked('kind')[0]; $$('[data-hide]', sheet).forEach(el => el.hidden = el.dataset.hide.split(' ').includes(k)); $$('.two[data-hide]', sheet).forEach(el => el.style.display = el.hidden ? 'none' : ''); $$('label.check', sheet).forEach(el => el.style.display = el.hidden ? 'none' : ''); $('#wholab').textContent = k === 'birthday' ? 'Whose birthday? (if family)' : k === 'away' ? "Who's away?" : 'Who?'; $('#whohint').textContent = k === 'away' ? "They won't be asked about dinner while they're away." : k === 'birthday' ? "They won't get the reminder." : 'Pick nobody if it is for everyone.'; $('#d1lab').textContent = k === 'birthday' ? 'Date' : 'First day'; };
  $('[data-chips=kind]', sheet).addEventListener('click', () => { if (!e && picked('kind')[0] !== 'event' && picked('people').join() === me && !sheet._p) { sheet._p = 1; $$('[data-chips=people] .chip', sheet).forEach(c => c.setAttribute('aria-pressed', 'false')); } setTimeout(upd); });
  sheet._p = 0; $('#e2').onchange = () => { if ($('#e3').value < $('#e2').value) $('#e3').value = $('#e2').value; }; upd();
  const del = $('[data-del]', sheet); if (del) del.onclick = async () => { if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'Tap again to delete'; return; } if (await send('event_delete', { id: e.id }, 'Deleted')) close(); };
}
function houseSheet(h) {
  open(esc(h.label), `<label for="h1">Next ${h.kind === 'bin' ? 'collection' : 'visit'}</label><input id="h1" type="date" name="d" value="${C.houseNext(h, today()) || ''}"><label>How often?</label>${chips('w', [['1', 'Every week'], ['2', 'Every 2 weeks'], ['4', 'Every 4 weeks']], String(h.every_weeks))}<p class="dim" style="margin-top:10px">Everyone gets a reminder at 6pm the night before. ${h.auto ? 'The date comes from Brisbane City Council and keeps itself right. Saving your own date turns that off.' : 'Leave the date empty for no reminders.'}</p><div class="btns"><button class="btn">Save</button></div>`,
    async (f) => { await call('house_save', { id: h.id, next_day: f.get('d') || null, every_weeks: +picked('w')[0] }); toast('Saved'); });
}
function noteSheet() {
  open('Tell everyone', `<div class="chips" id="quick">${['Friends over tonight', 'Parcel coming, please listen out', 'Running late', 'Please keep it quiet'].map(t => `<button type="button" class="chip" data-t="${t}">${t}</button>`).join('')}</div><label for="t1">Message</label><input id="t1" name="text" maxlength="100" autocomplete="off"><label>Show it for</label>${chips('for', Object.entries(C.NOTE_FOR), 'today')}<p class="dim" style="margin-top:10px">Everyone gets a message, then it takes itself down.</p><div class="btns"><button class="btn">Tell everyone</button></div>`,
    async (f) => { if (!f.get('text').trim()) throw new Error('Pick one or type a message.'); await call('note_add', { id: uid(), text: f.get('text'), for: picked('for')[0] }); toast('Everyone has been told'); });
  $$('#quick button', sheet).forEach(b => b.onclick = () => { $('#t1').value = b.dataset.t; });
}
// ---------- photos on shopping items: shrunk on the phone first, so they are quick even on bad signal
async function shrink(file) {
  const u = URL.createObjectURL(file); try { const im = new Image(); im.src = u; await im.decode().catch(() => { throw new Error('That photo could not be opened. Try another one.'); });
    for (const [max, q] of [[900, .74], [800, .6], [640, .5]]) { const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k)); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height); const d = c.toDataURL('image/jpeg', q).split(',')[1]; if (d.length < 560000) return d; }
    throw new Error('That photo is too big.'); } finally { URL.revokeObjectURL(u); }
}
function takePhoto(g) {
  const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*';
  i.onchange = async () => { if (!i.files[0]) return; toast('Adding the photo'); try { const data = await shrink(i.files[0]); if (queue.length) await flush(); await call('photo_save', { id: g.id, data }); close(); toast('Photo added'); } catch (e) { toast(e.message); } draw(); }; i.click();
}
async function photoSheet(g) {
  if (!g.photo) return takePhoto(g);
  open(esc(g.name), '<div class="shot"><div class="skel"></div></div><div class="btns"><button type="button" class="btn alt" data-new>Change photo</button><button type="button" class="btn bad" data-del>Remove photo</button></div>');
  $('[data-new]', sheet).onclick = () => takePhoto(g); $('[data-del]', sheet).onclick = async () => { if (await send('photo_delete', { id: g.id }, 'Photo removed')) close(); };
  const box = $('.shot', sheet); try { const j = await call('photo', { id: g.id }); if (!j.data) throw new Error('That photo is gone.'); const im = new Image(); im.alt = g.name; im.src = 'data:image/jpeg;base64,' + j.data; box.replaceChildren(im); } catch (e) { box.textContent = e.message; }
}
async function phoneCal(fresh) {
  let j; try { j = await call('calendar_link', { fresh: !!fresh }); } catch (e) { return toast(e.message); }
  const u = API + '?cal=' + j.token;
  open("In your phone's calendar", `<p>Your family events, birthdays and car claims will show up next to everything else in your normal calendar, and stay up to date.</p><div class="btns"><a class="btn" href="${esc(u.replace(/^https:/, 'webcal:'))}">Add to iPhone calendar</a><button type="button" class="btn alt" data-copy>Copy the link</button></div><p class="dim" style="margin-top:12px">For Google Calendar, copy the link and choose "From URL" on a computer. New events can take a few hours to appear there. Keep the link to yourself: anyone who has it can see your events.</p><button type="button" class="link" data-fresh>Make a new link and stop the old one</button>`);
  $('[data-copy]', sheet).onclick = () => navigator.clipboard.writeText(u).then(() => toast('Copied'), () => toast('Could not copy')); $('[data-fresh]', sheet).onclick = () => phoneCal(true).then(() => toast('New link made. The old one has stopped.'));
}
function infoSheet(i, edit) {
  if (i && !edit) { open(esc(i.label), `<div class="card"><p class="big" style="white-space:pre-wrap">${esc(i.value)}</p></div><div class="btns"><button type="button" class="btn" data-copy>Copy</button><button type="button" class="btn alt" data-edit>Edit</button></div>`); $('[data-copy]', sheet).onclick = () => navigator.clipboard.writeText(i.value).then(() => toast('Copied'), () => toast('Hold down on the text to copy it')); $('[data-edit]', sheet).onclick = () => infoSheet(i, true); return; }
  open(i ? 'Edit' : 'Add house info', `<label for="i1">Name</label><input id="i1" name="label" maxlength="60" placeholder="Wi-Fi password" value="${esc(i ? i.label : '')}"><label for="i2">Detail</label><textarea id="i2" name="value" maxlength="500" autocapitalize="off" autocorrect="off" spellcheck="false">${esc(i ? i.value : '')}</textarea><div class="btns"><button class="btn">Save</button>${i ? '<button type="button" class="btn bad" data-del>Delete</button>' : ''}</div>`,
    async (f) => { await call('info_save', { id: i && i.id, label: f.get('label'), value: f.get('value') }); toast('Saved'); });
  const del = $('[data-del]', sheet); if (del) del.onclick = async () => { if (await send('info_delete', { id: i.id }, 'Deleted')) close(); };
}
const amountOf = (line) => { const p = C.parseLine(line); return { ...p, amount: C.addUp([p]) }; };
const tickRow = (name, val, title, amount, sub, on) => `<label class="check pick"><input type="checkbox" name="${name}" value="${esc(val)}" ${on ? 'checked' : ''}><span class="grow">${esc(title)}${amount ? ` <b class="amt">${esc(amount)}</b>` : ''}${sub ? `<br><span class="dim">${esc(sub)}</span>` : ''}</span></label>`;
function ingredientSheet(m) { // a recipe picked for one night, outside the week's list
  const list = m.ingredients.map(amountOf).filter(p => p.name), week = C.weekOf(dinnerDay); if (!list.length) return toast('No ingredients saved for this recipe');
  open('Add to shopping', `<p class="dim">Untick anything you already have.</p>${list.map((p, i) => tickRow('i', i, p.name, p.amount, '', true)).join('')}<div class="btns"><button class="btn">Add to the list</button></div>`,
    async (f) => { const on = f.getAll('i'); await call('week_add', { week, meals: [m.id], have: list.filter((_, i) => !on.includes(String(i))).map(p => C.haveKey(m.id, p.name)) }); toast(on.length ? 'On the shopping list' : 'Nothing to buy'); });
}
// Saturday: tick the recipes, untick what is in the cupboard, lock it in.
function planSheet(week, sel) {
  const t = today(), w = weekRow(week), on = new Set(sel || w.meals), last = (id) => S.plans.filter(p => p.meal_id === id && p.day < t).map(p => p.day).sort().pop() || ((S.weeks || []).some(x => x.week < week && x.meals.includes(id)) ? 'x' : '');
  const ms = [...S.meals].sort((a, b) => on.has(b.id) - on.has(a.id) || votesFor(week, b.id).length - votesFor(week, a.id).length || !!last(a.id) - !!last(b.id) || a.name.localeCompare(b.name));
  const sub = (m) => { const v = votesFor(week, m.id), l = last(m.id); return [voteLine(v), l === 'x' ? 'Had recently' : l ? `Had ${C.niceDay(l)}` : '', m.quick ? 'Quick' : ''].filter(Boolean).join('. '); };
  open('Pick the recipes', `<div class="chips">${[C.weekOf(t), C.nextWeek(t)].map(x => `<button type="button" class="chip" data-w="${x}" aria-pressed="${x === week}">${weekName(x)}</button>`).join('')}</div><p class="dim" style="margin:10px 0 4px">Monday ${C.niceDay(week).slice(4)} to Sunday ${C.niceDay(C.addDays(week, 6)).slice(4)}. Pick 5 or 6.</p>
    ${ms.map(m => tickRow('m', m.id, m.name, '', sub(m), on.has(m.id))).join('')}<button type="button" class="link" data-new>Add a new recipe</button><div class="btns stick"><button class="btn" id="pgo"></button></div>`,
    async (f) => { const ids = f.getAll('m'); if (!ids.length && !w.meals.length) throw new Error('Pick at least one recipe.'); if (!ids.length) { await call('week_save', { week, meals: [], have: [] }); toast('Cleared, and the groceries came off the list'); return; } buySheet(week, ids); return false; });
  const chosen = () => $$('input[name=m]:checked', sheet).map(x => x.value), count = () => { const n = chosen().length; $('#pgo').textContent = n ? `See the groceries for ${n}` : w.meals.length ? 'Clear the week' : 'Pick some recipes'; };
  $$('input[name=m]', sheet).forEach(x => x.onchange = count); count();
  $$('[data-w]', sheet).forEach(b => b.onclick = () => planSheet(b.dataset.w));
  $('[data-new]', sheet).onclick = () => { const ids = chosen(), had = new Set(S.meals.map(m => m.id)); mealSheet(null, () => planSheet(week, [...ids, ...S.meals.filter(m => !had.has(m.id)).map(m => m.id)])); };
}
function buySheet(week, ids) {
  const w = weekRow(week), all = C.weekNeeds(S.meals, [{ week, meals: ids, got: w.got }]), keys = (x) => x.for_meals.map(e => C.haveKey(e.slice(11), x.name)), names = (x) => x.for_meals.map(e => mealOf(e.slice(11)).name).join(', ');
  open('Groceries for the week', `<p class="dim">${all.length ? 'Untick anything you already have at home.' : 'Everything for these is already bought.'}</p>${C.AISLES.map(a => { const x = all.filter(i => i.aisle === a); return x.length ? `<p class="aisle">${a}</p>${x.map(i => tickRow('i', i.key, i.name, i.amount, names(i), !keys(i).every(k => (w.have || []).includes(k)))).join('')}` : ''; }).join('')}
    <div class="btns stick"><button type="button" class="btn alt" data-back>Back</button><button class="btn">${w.locked_at ? 'Save' : 'Lock it in'}</button></div>`,
    async (f) => { const on = f.getAll('i'); await call('week_save', { week, meals: ids, have: all.filter(x => !on.includes(x.key)).flatMap(keys) }); toast(on.length ? `Locked in. ${on.length} ${on.length === 1 ? 'thing is' : 'things are'} on the shopping list` : 'Locked in. Nothing to buy'); });
  $('[data-back]', sheet).onclick = () => planSheet(week, ids);
}
function recipeSheet(m, back) {
  if (!m) return toast('That recipe has been deleted');
  const steps = (m.method || '').split('\n').map(x => x.trim()).filter(Boolean);
  open(esc(m.name), `<p class="aisle">Ingredients${m.ingredients.some(l => amountOf(l).amount) ? ', enough for 5' : ''}</p><div class="card list">${m.ingredients.map(amountOf).map(p => `<div class="row"><span class="grow">${esc(p.name)}</span><b class="amt">${esc(p.amount || '')}</b></div>`).join('') || '<div class="row dim">None saved</div>'}</div>${steps.length ? `<p class="aisle">Method</p><ol class="steps">${steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}<div class="btns"><button type="button" class="btn alt" data-edit>Edit recipe</button></div>`);
  $('[data-edit]', sheet).onclick = () => mealSheet(m, () => recipeSheet(mealOf(m.id), back));
}
function mealSheet(m, back = mealsSheet) {
  open(m ? 'Edit recipe' : 'New recipe', `<label for="m1">Recipe</label><input id="m1" name="name" maxlength="80" value="${esc(m ? m.name : '')}"><label for="m2">Ingredients for 5, one per line</label><textarea id="m2" name="ing" style="min-height:170px" placeholder="1 kg beef mince&#10;2 onions&#10;Soy sauce">${esc(m ? m.ingredients.join('\n') : '')}</textarea><label for="m3">Method, one step per line (optional)</label><textarea id="m3" name="method" maxlength="3000" style="min-height:130px">${esc(m && m.method || '')}</textarea><label class="check" style="margin-top:8px"><input type="checkbox" name="quick" ${m && m.quick ? 'checked' : ''}>Quick to make</label><div class="btns"><button class="btn">Save</button>${m ? '<button type="button" class="btn bad" data-del>Delete</button>' : ''}</div>`,
    async (f) => { await call('meal_save', { id: m && m.id, name: f.get('name'), quick: !!f.get('quick'), method: f.get('method'), ingredients: f.get('ing').split(/[\n,]/) }); toast('Saved'); back(); return false; });
  const del = $('[data-del]', sheet); if (del) del.onclick = async () => { if (!del.dataset.sure) { del.dataset.sure = 1; del.textContent = 'Tap again'; return; } if (await send('meal_delete', { id: m.id }, 'Deleted')) mealsSheet(); };
}
function mealsSheet() { open('Our recipes', `<button type="button" class="btn wide" data-new style="margin:6px 0 12px">Add a recipe</button><div class="card list">${S.meals.map(m => `<button type="button" class="row" data-m="${m.id}"><span class="grow">${esc(m.name)}</span><span class="dim">${m.quick ? 'Quick' : ''}</span></button>`).join('')}</div>`); $('[data-new]', sheet).onclick = () => mealSheet(); $$('[data-m]', sheet).forEach(b => b.onclick = () => recipeSheet(mealOf(b.dataset.m))); }
function settingsSheet() {
  const p = mine();
  open('Your settings', `<p class="dim">Signed in as ${esc(p.name)}. Notifications are ${p.alerts ? 'on' : 'off'}.</p><div class="btns"><button type="button" class="btn alt" data-do="alerts">${p.alerts ? 'Send a test' : 'Turn on notifications'}</button></div>
    <h2 style="margin-top:22px;font-size:18px">Tell me about</h2>${Object.entries(C.TYPES).map(([k, l]) => `<label class="check"><input type="checkbox" name="t" value="${k}" ${p.off_types.includes(k) ? '' : 'checked'}>${l}</label>`).join('')}
    <h2 style="margin-top:18px;font-size:18px">Dinner</h2><label class="check"><input type="checkbox" name="ask" ${p.ask_dinner ? 'checked' : ''}>Ask me if I'm home</label>
    <h2 style="margin-top:18px;font-size:18px">Quiet hours</h2><p class="dim">Messages wait until the morning.</p><div class="two"><div><label for="q1">From</label><input id="q1" type="time" name="qf" value="${p.quiet_from || ''}"></div><div><label for="q2">Until</label><input id="q2" type="time" name="qt" value="${p.quiet_to || ''}"></div></div>
    <div class="btns"><button class="btn">Save</button></div><h2 style="margin-top:22px;font-size:18px">Who has notifications on</h2><div class="card who">${S.people.map(x => `<div>${dot(x.color)}<span>${esc(x.name)}</span><span class="${x.alerts ? 'yes' : 'no'}">${x.alerts ? 'On' : 'Off'}</span></div>`).join('')}</div><p class="dim" style="margin-top:12px">Weather from Open-Meteo.com</p><button type="button" class="link" data-do="switch">I'm not ${esc(p.name)}</button>`,
    async (f) => { const on = f.getAll('t'); await call('prefs', { ask_dinner: !!f.get('ask'), off_types: Object.keys(C.TYPES).filter(t => !on.includes(t)), quiet_from: f.get('qf'), quiet_to: f.get('qt') }); toast('Saved'); });
}

// ---------- notifications on this phone
const key = () => { const s = atob(VAPID.replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, c => c.charCodeAt(0)); };
async function alerts() {
  if (!('PushManager' in window) || !('Notification' in window)) return toast(iOS() ? 'Open this from your home screen first' : 'This browser cannot show notifications');
  if (await Notification.requestPermission() !== 'granted') { draw(); return toast('Notifications are blocked. Allow them in your phone settings.'); }
  try {
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key() });
    await call('subscribe', { subscription: sub.toJSON() }); const j = await call('test_push'); toast(j.sent ? 'On. A test is on its way.' : 'Turned on, but the test did not send. Try again.');
  } catch (e) { toast(e.message || 'That did not work. Try again.'); }
  close(); draw();
}
async function keepSub() { // phones sometimes swap the address behind notifications, so hand over the current one on each open
  try { if (Notification.permission !== 'granted') return; const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (s) await call('subscribe', { subscription: s.toJSON() }); draw(); } catch { /* next open */ }
}
async function dropSub() { try { const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (s) await call('unsubscribe', { endpoint: s.endpoint }); } catch { /* fine */ } }

// ---------- first time
function signOut() { code = null; me = null; S = null; queue = []; ['code', 'me', 'state', 'queue'].forEach(store.del); close(); setup(); }
function setup() {
  tabs.hidden = true; lastHtml = ''; lastTab = ''; world({ view: 'setup', time: C.localTime(), title: 'Family HQ', lit: true, bins: false, out: {}, tags: {} });
  if (iOS() && !standalone() && !sessionStorage.fam_browser) {
    main.innerHTML = `<div class="setup"><h1>Put this on your home screen</h1><p>It needs to be there for notifications to work.</p><ol><li>Tap the Share button (the square with an arrow).</li><li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open <b>Family HQ</b> from your home screen.</li></ol><button class="link" data-do="browser">Use it in the browser instead</button></div>`; return;
  }
  if (!code) {
    main.innerHTML = `<form class="setup" id="cform"><p>Type the family code. You only do this once.</p><label for="c1">Family code</label><input id="c1" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" required><button class="btn wide">Continue</button><p class="err" role="alert"></p></form>`;
    $('#cform').onsubmit = async (e) => { e.preventDefault(); const c = $('#c1').value.trim().toLowerCase().replace(/\s+/g, '-'), b = $('.btn', main); b.disabled = true; try { const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: c, action: 'hello' }) }), j = await r.json(); if (!r.ok) throw new Error(j.error); code = c; store.set('code', c); people = j.people; setup(); } catch (x) { $('.err', main).textContent = x instanceof TypeError ? 'No signal. Try again.' : x.message; b.disabled = false; } }; return;
  }
  const show = () => { main.innerHTML = `<div class="setup"><h1>Who are you?</h1><div class="card list" style="margin-top:16px">${people.map(p => `<button class="row" data-do="iam" data-id="${esc(p.id)}">${av(p)}<b>${esc(p.name)}</b></button>`).join('')}</div><button class="link" data-do="iam" data-id="kitchen">This is a tablet for the kitchen</button></div>`; };
  if (people.length) show(); else fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, action: 'hello' }) }).then(async r => { if (r.status === 401) return signOut(); people = (await r.json()).people || []; show(); }).catch(() => { main.innerHTML = '<div class="setup"><h1>No signal</h1><button class="btn wide" data-do="retry">Try again</button></div>'; });
}

// ---------- taps
const addItems = (t) => { const items = t.split(/[,\n]/).map(x => x.trim()).filter(Boolean).map(name => ({ id: uid(), name: (name[0].toUpperCase() + name.slice(1)).slice(0, 80) })); if (items.length) later('grocery_add', { items }); };
const go = (k) => { close(); if (k === 'answer') { dinnerDay = today(); tab = 'today'; draw(); window.scrollTo(0, 0); if (S && code && me) open('Home for dinner tonight?', `${planOf(today()).meal_name ? `<p>It's ${esc(planOf(today()).meal_name)}.</p>` : ''}${answerBtns(today())}`); return; }  if (k.startsWith('claim:')) { tab = 'cars'; draw(); window.scrollTo(0, 0); if (S && me) claimSheet(claimOf(k.slice(6))); return; }
  tab = TABN[k] ? k : 'today'; draw(); window.scrollTo(0, 0); };
const DO = {
  tab: (d) => go(d.k), close, settings: settingsSheet, alerts, browser: () => { sessionStorage.fam_browser = 1; setup(); }, retry: setup,
  iam: (d) => { me = d.id; store.set('me', me); draw(); if (kitchen()) { awake(true); refresh(); } else refresh().then(keepSub); }, switch: async () => { await dropSub(); close(); me = null; store.del('me'); people = S.people; setup(); },
  again: () => { again = true; draw(); },
  answer: (d) => { again = false; const a = S.answers.find(x => x.person === me && x.day === d.day); if (a) a.answer = d.a; else S.answers.push({ person: me, day: d.day, answer: d.a }); if (sheet.open) close(); draw(); send('dinner_answer', { day: d.day, answer: d.a }).then(j => { if (!j) refresh(); else toast({ yes: "You're in", late: "They'll save you a plate", no: 'No dinner for you' }[d.a]); }); },
  dday: (d) => { dinnerDay = d.day; skip = 0; draw(); }, quick: () => { quick = !quick; skip = 0; draw(); }, more: () => { skip++; draw(); },
  vote: (d) => send('vote', { day: C.nextWeek(today()), meal_id: d.id, on: !!d.on }), clearmeal: () => send('plan', { day: dinnerDay, meal_id: null }), meals: () => mealsSheet(), ingredients: (d) => ingredientSheet(mealOf(d.id)), recipe: (d) => recipeSheet(mealOf(d.id)), planweek: (d) => planSheet(d.week),
  pick: async (d) => { const m = S.meals.find(x => x.id === d.id); if (await send('plan', { day: dinnerDay, meal_id: m.id }) && m.ingredients.length && !weekRow(C.weekOf(dinnerDay)).meals.includes(m.id)) ingredientSheet(m); },
  own: () => open('Something else', `<label for="o1">What's for dinner?</label><input id="o1" name="n" maxlength="80" placeholder="Takeaway"><label>Or pick one of ours</label><div class="chips">${S.meals.map(m => `<button type="button" class="chip" data-m="${m.id}">${esc(m.name)}</button>`).join('')}</div><div class="btns"><button class="btn">Save</button></div>`, async (f) => { if (!f.get('n').trim()) throw new Error('Type a meal or pick one.'); await call('plan', { day: dinnerDay, meal_id: null, meal_name: f.get('n') }); }) || $$('[data-m]', sheet).forEach(b => b.onclick = () => { close(); DO.pick({ id: b.dataset.m }); }),
  cook: () => { open("Who's cooking?", `<div class="card list">${S.people.map(p => `<button type="button" class="row" data-c="${p.id}">${av(p)}<b>${esc(nm(p.id))}</b></button>`).join('')}<button type="button" class="row" data-c="">Nobody yet</button></div><p class="dim">They get a headcount at 4:30pm.</p>`); $$('[data-c]', sheet).forEach(b => b.onclick = async () => { close(); await send('plan', { day: dinnerDay, cook: b.dataset.c || null }); }); },
  tick: (d) => { later('grocery_tick', { id: d.id, on: !!d.on }); if (d.on && !S.groceries.some(g => !g.bought_at) && S.groceries.length > 2) { toast('That is everything'); import('./vendor/confetti.js').then(m => m.default({ particleCount: 90, spread: 75, startVelocity: 38, origin: { y: .75 }, colors: ['#C2412D', '#F0B92A', '#27506F', '#5C8A45'], disableForReducedMotion: true })).catch(() => {}); } }, reg: (d) => addItems(d.n), shops: (d) => send('shops', { on: !!d.on }, d.on ? 'Everyone has been told' : ''),
  tidy: () => { open('Remove an item', `<div class="card list">${S.groceries.filter(g => !g.bought_at).map(g => `<div class="row"><span class="grow">${esc(g.name)}</span><button type="button" class="link" data-r="${g.id}">Remove</button></div>`).join('')}</div>`); $$('[data-r]', sheet).forEach(b => b.onclick = async () => { if (await send('grocery_remove', { id: b.dataset.r })) b.closest('.row').remove(); }); },
  note: noteSheet, unnote: (d) => send('note_delete', { id: d.id }, 'Taken down'), photo: (d) => { const g = S.groceries.find(x => x.id === d.id); if (g) photoSheet(g); }, phonecal: () => phoneCal(),
  leave: () => { me = null; store.del('me'); document.body.classList.remove('kitchen'); awake(false); people = S ? S.people : []; setup(); },
  bookcar: () => bookSheet(), unbook: (d, el) => { if (!el.dataset.sure && el.textContent === 'Cancel') { el.dataset.sure = 1; el.textContent = 'Tap again'; return; } send('unbook', { id: d.id }, 'Done'); }, claim: (d) => claimSheet(claimOf(d.id)), release: (d) => send('unbook', { id: d.id }, 'Done, they have been told'), keep: (d) => send('keep', { id: d.id }, 'Done, they have been told'),
  event: (d) => eventSheet(d.id && S.events.find(e => e.id === d.id)), cday: (d) => { calDay = d.day; draw(); },
  month: (d) => { const [y, m] = calMonth.split('-').map(Number), x = new Date(Date.UTC(y, m - 1 + +d.n, 1)).toISOString(); calMonth = x.slice(0, 7); calDay = calMonth === today().slice(0, 7) ? today() : x.slice(0, 10); draw(); },
  house: (d) => houseSheet(S.house.find(h => h.id === d.id)), info: (d) => infoSheet(d.id && S.info.find(i => i.id === d.id)),
};
document.addEventListener('click', (e) => {
  const c = e.target.closest('[data-chips] .chip'); if (c) { const g = c.closest('[data-chips]'); if ('multi' in g.dataset) c.setAttribute('aria-pressed', c.getAttribute('aria-pressed') !== 'true'); else $$('.chip', g).forEach(x => x.setAttribute('aria-pressed', x === c)); return; }
  const b = e.target.closest('[data-do]'); if (b && DO[b.dataset.do]) DO[b.dataset.do](b.dataset, b);
});
document.addEventListener('submit', (e) => { if (e.target.id === 'gform') { e.preventDefault(); const i = $('#gin'); addItems(i.value); i.value = ''; i.focus(); } });

// ---------- start
if ('serviceWorker' in navigator) { navigator.serviceWorker.register('sw.js').catch(() => {}); navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.go) { caches.open('fam-tap').then(c => c.delete('tap')).catch(() => {}); arrive(e.data.go); } }); }
const want = new URLSearchParams(location.search).get('go'); if (want) history.replaceState(null, '', './');
if (!code || !me) setup(); else { draw(); if (want && !want.startsWith('claim:')) go(want); refresh().then(() => { if (want && want.startsWith('claim:')) go(want); if ('Notification' in window && !kitchen()) keepSub(); }); if (kitchen()) awake(true); }
// keeps the kitchen tablet's screen on
let lock = null; async function awake(on) { try { if (!on) { if (lock) await lock.release(); lock = null; } else if ('wakeLock' in navigator) lock = await navigator.wakeLock.request('screen'); } catch { /* the tablet's own settings decide */ } }
let went = 0;
const arrive = (k) => { if (Date.now() - went < 3000) return; went = Date.now(); refresh().then(() => go(k)); };
async function wake() { try { const c = await caches.open('fam-tap'), r = await c.match('tap'); if (!r) return; await c.delete('tap'); const t = await r.json(); if (Date.now() - t.at < 60000 && code && me) arrive(t.go); } catch { /* no cache here */ } }
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); wake(); if (kitchen()) awake(true); } });
// the tab bar gets out of the way of the keyboard
main.addEventListener('focusin', (e) => { if (e.target.matches('input,textarea')) tabs.classList.add('kb'); });
main.addEventListener('focusout', () => tabs.classList.remove('kb'));
window.addEventListener('online', refresh);
let beat = 0; setInterval(() => { if (kitchen()) draw(); if (!document.hidden && code && me && (tab === 'shopping' || ++beat % 3 === 0)) refresh(); }, 5000);
