// The house at the top of every screen. It shows what is true right now: time of day, weather, whether dinner is decided, which cars are out, bin night.
import { CARS, STEP, COLS, spot, pose, lamps, route, at, edge } from './drive.js';
// The pictures are made ahead of time (see README), so the phone only moves and fades them.
const el = document.getElementById('world'), VW = 2000, VH = 1700;
const BOX = { kitchen: [211, 572, 701, 679], bins: [940, 1068, 180, 180], binsg: [940, 1068, 180, 180] };
const IDS = Object.keys(CARS);
// camera for each tab: point to look at (0 to 1 across the picture), zoom, height of the window, and where that point sits in it
const CAM = { today: [.5, .53, 1.07, 384, .62], setup: [.5, .53, 1.07, 340, .58], dinner: [.33, .46, 2.05, 236, .55], cars: [.6, .67, 1.35, 246, .56], shopping: [.43, .56, 2, 170, .5], calendar: [.47, .4, 1.13, 236, .82], kitchen: [.5, .53, 1.05, 0, .56] };
const pct = ([x, y, w, h]) => `left:${x / VW * 100}%;top:${y / VH * 100}%;width:${w / VW * 100}%;height:${h / VH * 100}%`;
const star = (i) => `<i style="left:${(i * 61.8) % 100}%;top:${(i * 37.7) % 62}%;${i % 4 ? '' : 'width:3px;height:3px;'}animation-delay:${-(i * 1.3) % 5}s"></i>`;
el.innerHTML = `<div class="sky"><div class="stars">${[...Array(34)].map((_, i) => star(i)).join('')}</div><div class="orb"></div><svg class="cloud a" viewBox="0 -14 120 54"><path d="M18 38a14 14 0 0 1 2-28 22 22 0 0 1 40-3 17 17 0 0 1 29 9 11 11 0 0 1 9 22z"/></svg><svg class="cloud b" viewBox="0 -14 120 54"><path d="M18 38a14 14 0 0 1 2-28 22 22 0 0 1 40-3 17 17 0 0 1 29 9 11 11 0 0 1 9 22z"/></svg></div>
<div class="cam"><img class="base" alt="">${Object.entries(BOX).map(([k, b]) => `<img class="lay" data-l="${k}" style="${pct(b)}" alt="">`).join('')}<div class="road">${IDS.map(id => { const [w, h] = CARS[id].cell; return `<div class="auto" data-car="${id}" style="width:${w / VW * 100}%;height:${h / VH * 100}%"><img alt=""><i></i></div>`; }).join('')}${'<b class="lamp"></b>'.repeat(3)}</div>
<button class="hot" data-do="tab" data-k="dinner" style="left:10%;top:33%;width:36%;height:21%" aria-label="Dinner"></button><button class="hot" data-do="tab" data-k="cars" style="left:28%;top:54%;width:66%;height:36%" aria-label="Cars"></button>
${IDS.map(k => { const [x, y] = spot(CARS[k].x, 1.75, CARS[k].z); return `<span class="tag" data-t="${k}" style="left:${x / VW * 100}%;top:${y / VH * 100}%"></span>`; }).join('')}</div><div class="rain">${[...Array(26)].map((_, i) => `<i style="left:${(i * 23.7) % 100}%;animation-delay:${-(i * .5563) % .9}s"></i>`).join('')}</div><div id="wtop"></div>`;
export const ART = new URL('art/', import.meta.url).href;
const cam = el.querySelector('.cam'), base = el.querySelector('.base'), lay = (k) => el.querySelector(`[data-l="${k}"]`), top = el.querySelector('#wtop');
let phase = '', view = 'today', first = true;

// ---- weather: one small free forecast for the city, no account and nothing about the family sent
const HERE = 'latitude=-27.5&longitude=153&timezone=Australia%2FBrisbane';
let wx = null; try { wx = JSON.parse(localStorage.getItem('fam_wx')); } catch { /* none saved */ }
export async function weather(done) {
  if (wx && Date.now() - wx.at < 1800000) return;
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?${HERE}&current=temperature_2m,precipitation,cloud_cover&hourly=precipitation_probability&daily=sunrise,sunset,temperature_2m_max&forecast_days=2`, { signal: AbortSignal.timeout(9000), referrerPolicy: 'no-referrer' }), j = await r.json();
    if (!r.ok || !j.current) return;
    wx = { at: Date.now(), temp: Math.round(j.current.temperature_2m), rain: j.current.precipitation, cloud: j.current.cloud_cover, max: j.daily.temperature_2m_max.map(Math.round), up: j.daily.sunrise[0].slice(11), down: j.daily.sunset[0].slice(11), day: j.daily.sunrise[0].slice(0, 10), hours: j.hourly.precipitation_probability };
    try { localStorage.setItem('fam_wx', JSON.stringify(wx)); } catch { /* storage full */ } done();
  } catch { /* no signal: the sky still works from the clock */ }
}
const h12 = (h) => `${h % 12 || 12}${h % 24 < 12 ? 'am' : 'pm'}`;
export function weatherLine(day, time) { // short and useful: how hot, and when to get the washing in
  if (!wx || wx.day !== day || Date.now() - wx.at > 10800000) return '';
  const h = +time.slice(0, 2), wet = wx.hours.slice(0, 24).findIndex((p, i) => i >= h && p >= 55);
  return `${wx.temp}° now${h < 15 && wx.max[0] > wx.temp ? `, ${wx.max[0]}° later` : ''}. ${wx.rain > .1 ? 'Raining.' : wet < 0 ? (h < 18 ? 'No rain expected.' : '') : wet === h ? 'Rain likely this hour.' : `Rain likely from ${h12(wet)}.`}`.trim();
}
const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
function sky(time) { const n = mins(time), up = mins((wx && wx.up) || '05:00'), dn = mins((wx && wx.down) || '18:30'); return { p: n < up - 25 || n > dn + 30 ? 'night' : n < up + 40 || n > dn - 45 ? 'dusk' : 'day', arc: n >= up && n <= dn ? (n - up) / (dn - up) : ((n - dn + 1440) % 1440) / ((up - dn + 1440) % 1440 || 1) }; }

function aim() {
  const wall = view === 'kitchen'; if (wall) el.style.height = '';
  const W = el.clientWidth, [fx, fy, z0, H, at] = CAM[view], safe = parseFloat(getComputedStyle(el).paddingTop) || 0, w = W, h = w * VH / VW, tall = wall ? el.clientHeight : H * Math.min(1.35, Math.max(.94, W / 390)) + safe, z = wall ? Math.min(1.12, tall * .84 / h) : z0;
  el.style.height = wall ? '' : tall + 'px'; cam.style.height = h + 'px';
  cam.style.transform = `translate(${W / 2 - fx * w * z}px,${safe + (tall - safe) * at - fy * h * z}px) scale(${z})`; cam.style.setProperty('--z', 1 / z);
}
const src = (img, u, then) => { if (img.dataset.u === u) return then && then(); img.dataset.u = u; img.onload = () => { img.style.visibility = ''; if (then) then(); }; img.onerror = () => { img.style.visibility = 'hidden'; }; img.src = u; };

// ---- cars coming and going, one at a time so they never meet
const auto = (k) => el.querySelector(`[data-car="${k}"]`), road = el.querySelector('.road'), lamp = [...el.querySelectorAll('.lamp')], want = {}, sheet = {}, calm = matchMedia('(prefers-reduced-motion:reduce)');
let isOut = null, busy = false; { const e = edge(), m = `linear-gradient(${e.deg}deg,transparent ${e.left - 2.5}%,#000 ${e.left + .5}%,#000 ${e.right + .3}%,transparent ${e.right + 1.7}%)`; road.style.webkitMaskImage = m; road.style.maskImage = m; }
const put = (k, x, z, yaw, moving) => { const c = CARS[k], a = auto(k), p = pose(k, x, z, yaw), [w, h] = c.cell; a.style.transform = `translate(${(p.x / w - .5) * 100}%,${(p.y / h - .5) * 100}%) scale(${p.scale})`; a.classList.toggle('go', !!moving);
  if (moving) { const rows = Math.ceil((c.k[1] - c.k[0] + 1) / COLS); a.lastChild.style.backgroundPosition = `${p.i % COLS / (COLS - 1) * 100}% ${Math.floor(p.i / COLS) / (rows - 1) * 100}%`; } };
const park = (k) => { put(k, CARS[k].x, CARS[k].z, CARS[k].yaw * Math.PI / 180); auto(k).classList.toggle('away', !!isOut[k]); };
async function load(k) { const u = `${ART}drive-${phase}-${k}.webp`; if (sheet[k] !== u) { const im = new Image(); im.src = u; await im.decode(); const a = auto(k).lastChild, c = CARS[k]; a.style.backgroundImage = `url("${u}")`; a.style.backgroundSize = `${COLS * 100}% ${Math.ceil((c.k[1] - c.k[0] + 1) / COLS) * 100}%`; sheet[k] = u; } }
let idle; const sheets = () => { clearTimeout(idle); idle = setTimeout(() => IDS.forEach(k => load(k).catch(() => {})), 2500); }; // fetched after everything else, so the first screen stays quick
const frame = () => new Promise(requestAnimationFrame);
async function drive(k, out) {
  await Promise.race([load(k), new Promise((_, no) => setTimeout(no, 5000))]); const a = auto(k); a.classList.add('front'); a.classList.remove('away'); const from = performance.now();
  for (const g of route(k, out)) { const T = g.pts[g.pts.length - 1][0], wait = (g.wait || 0) * 1000, t0 = performance.now(), back = g.wait && g.stop;
    for (;;) { const now = await frame(), t = Math.max(0, Math.min(1, (now - t0 - wait) / g.sec / 1000)), e = back ? t * t * (3 - 2 * t) : g.stop ? 1 - (1 - t) ** 1.8 : t ** 1.8, [, x, z, yaw] = at(g.pts, e * T); put(k, x, z, yaw, true);
      const on = g.blink && (g.stop || t < .72) && (now - from) % 640 < 360, L = lamps(k, x, z, yaw, g.blink || 'left'); lamp.forEach((b, i) => { b.style.opacity = on && L[i].on ? 1 : 0; b.style.transform = `translate(${L[i].x / 20 * 100}%,${L[i].y / 20 * 100}%) translate(-50%,-50%)`; });
      if (t >= 1) break; } }
}
async function cars() {
  if (!isOut) { try { isOut = JSON.parse(localStorage.getItem('fam_drove')); } catch { /* first time */ } if (!isOut || calm.matches || !IDS.every(k => k in isOut)) isOut = { ...want }; IDS.forEach(park); }
  if (busy) return; busy = true;
  try { for (;;) {
    const k = ['corolla', 'lancer', 'mini'].find(x => isOut[x] !== want[x]); if (!k) break; const to = want[k];
    if (!calm.matches && !document.hidden) { try { if (!el.classList.contains('settled')) { await new Promise(z => setTimeout(z, 1100)); el.classList.add('settled'); } await drive(k, to); } catch { /* pictures not here yet: just switch */ } }
    lamp.forEach(b => { b.style.opacity = 0; }); isOut[k] = to; park(k); auto(k).classList.remove('front'); try { localStorage.setItem('fam_drove', JSON.stringify(isOut)); } catch { /* storage full */ }
  } } finally { busy = false; }
}
// o: { view, time, title, sub, right, lit, bins, out: { car: text }, tags: { car: text } }
export function world(o) {
  const s = sky(o.time), moved = o.view !== view; view = o.view; el.hidden = false;
  if (s.p !== phase) { phase = s.p; document.documentElement.dataset.sky = phase; src(base, `${ART}${phase}-base.webp`, () => el.classList.add('up')); for (const k in BOX) src(lay(k), `${ART}${phase}-${k}.webp`); for (const k of IDS) src(auto(k).firstChild, `${ART}${phase}-${k}.webp`); sheets(); const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = getComputedStyle(el).getPropertyValue('--sky').trim(); }
  el.style.setProperty('--ox', 50 + s.arc * 38 + '%'); el.style.setProperty('--oy', 60 - Math.sin(s.arc * Math.PI) * 28 + '%');
  el.classList.toggle('wet', !!wx && wx.rain > .1 && Date.now() - wx.at < 5400000); el.classList.toggle('grey', !!wx && wx.cloud > 60);
  lay('kitchen').classList.toggle('on', !!o.lit); lay('bins').classList.toggle('on', o.bins === 'yellow'); lay('binsg').classList.toggle('on', o.bins === 'green');
  for (const k of IDS) {
    const t = el.querySelector(`[data-t="${k}"]`), txt = (o.tags && o.tags[k]) || ''; want[k] = !!(o.out && k in o.out);
    if (t.textContent !== txt) t.textContent = txt; t.classList.toggle('on', !!txt);
  }
  if (o.view !== 'setup') cars(); else if (!isOut) IDS.forEach(k => put(k, CARS[k].x, CARS[k].z, CARS[k].yaw * Math.PI / 180)); // signing in: just parked
  const h = `<div class="wt">${o.title ? `<h1>${o.title}</h1>` : ''}${o.sub ? `<p>${o.sub}</p>` : ''}</div>${o.right || ''}`; if (top._h !== h) { top._h = h; top.innerHTML = h; }
  if (first || moved) { el.classList.toggle('jump', first); aim(); if (first) requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('jump'))); first = false; }
  el.dataset.view = view;
}
addEventListener('resize', () => { el.classList.add('jump'); aim(); requestAnimationFrame(() => el.classList.remove('jump')); });
