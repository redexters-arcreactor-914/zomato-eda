import { createEngine, parse, label, areaGroups } from './engine.js';

const $ = (id) => document.getElementById(id);
const rupees = (n) => '₹' + n.toLocaleString('en-IN');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const STEPS = [100, 200, 300, 400, 500, 600, 800, 1000, 1200, 1500, 2000, 3000, Infinity];
const PAGE = 9;

// build elements with textContent only: names and addresses come from a scraped file
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in e ? (e[k] = v) : e.setAttribute(k, v);
  e.append(...kids.filter((k) => k !== null && k !== undefined));
  return e;
}
function fill(list, items) {
  items.forEach((it, i) => it.style.setProperty('--i', Math.min(i, 9)));
  list.replaceChildren(...items);
  list.classList.remove('fresh');
  void list.offsetWidth; // restart the entrance
  list.classList.add('fresh');
}
const option = (value, text = value) => new Option(text, value);
const joined = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1));

// ------------------------------------------------------------ scenery
document.documentElement.classList.add('js');
{
  const video = $('street'), hero = $('home'), pitch = hero.querySelector('.pitch'), road = $('road'), auto = $('auto');
  const stops = [...road.querySelectorAll('a')], targets = stops.map((a) => document.querySelector(a.hash));
  let visible = true, queued = false;

  const play = () => {
    if (calm.matches || navigator.connection?.saveData) { video.pause(); return; }
    if (!video.src) video.src = 'media/street.mp4';
    if (visible && !document.hidden) video.play().catch(() => {}); else video.pause();
  };
  const heroEye = new IntersectionObserver(([e]) => { visible = e.isIntersecting; play(); });
  heroEye.observe(hero);
  document.addEventListener('visibilitychange', play);

  function draw() {
    queued = false;
    const y = scrollY, h = hero.offsetHeight;
    $('top').classList.toggle('solid', y > h * 0.55);
    road.classList.toggle('on', y > h * 0.35);
    if (!calm.matches && y < h) {
      video.style.transform = `translateY(${y * 0.22}px) scale(${1 + (y / h) * 0.08})`;
      pitch.style.transform = `translateY(${y * 0.3}px)`;
      pitch.style.opacity = Math.max(0, 1 - y / (h * 0.42));
    }
    // the auto is at stop i when section i reaches the top, and drives in between
    const tops = targets.map((t) => t.getBoundingClientRect().top + y - 90);
    const end = document.documentElement.scrollHeight - innerHeight;
    let pos = 0;
    if (y >= tops.at(-1)) pos = stops.length - 1 + 0.35 * Math.min(1, (y - tops.at(-1)) / Math.max(1, end - tops.at(-1)));
    else for (let i = 0; i < tops.length - 1; i++) if (y >= tops[i]) pos = i + (y - tops[i]) / (tops[i + 1] - tops[i]);
    if (y < tops[0]) pos = -0.5 * (1 - y / Math.max(1, tops[0]));
    const w = road.firstElementChild.clientWidth / stops.length;
    const x = Math.min((pos + 0.5) * w - 38, w * stops.length - 80);
    auto.style.transform = `translateX(${x}px)`;
    if (!calm.matches) auto.style.setProperty('--spin', x * 6 + 'deg');
    stops.forEach((a, i) => (Math.abs(pos - i) < 0.5 ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
  }
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  const sizeEye = new ResizeObserver(queue);
  sizeEye.observe(document.body);
  calm.addEventListener('change', () => { video.style.transform = pitch.style.transform = pitch.style.opacity = ''; play(); queue(); });

  const riseEye = new IntersectionObserver((list) => list.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('seen'); riseEye.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
  document.querySelectorAll('.rise').forEach((e) => riseEye.observe(e));
}

// --------------------------------------------------------------- data
const load = (f) => fetch('data/' + f).then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.json(); });
Promise.all([load('restaurants.json'), load('model.json')])
  .then(([data, model]) => start(createEngine(data, model)))
  .catch((err) => { console.error(err); $('count').textContent = 'The restaurant list did not load. Check your connection and reload the page.'; });

function start(engine) {
  const area = (p) => label(engine.locations[p.loc]);
  const foods = (p) => p.cuisines.map((c) => label(engine.cuisines[c]));
  const star = (p) => el('span', { className: p.rated ? 'star' : 'star new', title: p.rated ? 'Rating out of 5' : 'Not rated yet. This is the model\'s guess.' }, (p.rated ? '' : '~') + p.rate.toFixed(1));
  const votes = (p) => (p.rated ? `${p.votes.toLocaleString('en-IN')} votes` : 'New, rating predicted');
  const realAreas = engine.locations.filter((l) => l !== 'Unknown');
  const groups = areaGroups(engine.locations);
  const count = (key) => { const m = new Map(); engine.places.forEach((p) => p[key].forEach((c) => m.set(c, (m.get(c) || 0) + 1))); return [...m].sort((a, b) => b[1] - a[1]); };
  const topCuisines = count('cuisines').filter(([c, n]) => n >= 5 && engine.cuisines[c] !== 'Unknown').map(([c]) => engine.cuisines[c]).sort();
  const topTypes = count('types').filter(([t, n]) => n >= 20 && engine.types[t] !== 'Unknown').map(([t]) => engine.types[t]);

  // ---------------------------------------------------------- finder
  const F = { cuisine: $('f-cuisine'), area: $('f-area'), type: $('f-type'), cost: $('f-cost'), online: $('f-online'), table: $('f-table') };
  F.cuisine.append(option('', 'Anything'), ...topCuisines.map((c) => option(c, label(c))));
  F.area.append(option('', 'All of Bangalore'), ...groups.map((g) => option('all:' + g.name, `${g.name}, all blocks`)), ...realAreas.map((a) => option(a, label(a))));
  F.type.append(option('', 'Any'), ...topTypes.map((t) => option(t)));
  let extra = [], cap = null, shown = PAGE, found = []; // extra: more cuisines typed; cap: exact typed budget

  const areasOf = (v) => (v.startsWith('all:') ? groups.find((g) => 'all:' + g.name === v).parts : v ? [v] : []);
  const maxCost = () => cap ?? STEPS[F.cost.value];
  const wanted = () => ({
    cuisines: [F.cuisine.value, ...extra].filter(Boolean), types: F.type.value ? [F.type.value] : [],
    areas: areasOf(F.area.value), maxCost: maxCost(), online: F.online.checked, table: F.table.checked,
  });

  function card({ place: p }, want) {
    const hits = p.cuisines.map((c) => engine.cuisines[c]).filter((c) => want.cuisines.includes(c)).map(label);
    const reasons = [];
    if (hits.length) reasons.push('Serves ' + joined(hits));
    if (want.maxCost < Infinity && want.maxCost > p.cost) reasons.push(`${rupees(want.maxCost - p.cost)} under budget`);
    if (p.rated && p.votes >= 1000) reasons.push('a crowd favourite');
    else if (p.rated && p.rate >= 4.3) reasons.push('loved by a smaller crowd');
    const why = reasons.join(', ');
    return el('li', { className: 'card' },
      el('div', { className: 'line' }, el('h3', {}, p.name), star(p)),
      el('p', {}, area(p)),
      why ? el('p', { className: 'why' }, why[0].toUpperCase() + why.slice(1)) : null,
      el('p', {}, foods(p).slice(0, 4).join(', ')),
      el('p', {}, `${rupees(p.cost)} for two · ${votes(p)}`),
      el('div', { className: 'end' }, el('button', { type: 'button', className: 'link', ariaLabel: 'More places like ' + p.name, onclick: () => { like(p.id); $('like').scrollIntoView(); } }, 'More like this')));
  }

  function find({ note = '', keep = false } = {}) {
    const want = wanted();
    $('cost-out').textContent = maxCost() === Infinity ? 'any' : 'to ' + rupees(maxCost());
    if (!keep) shown = PAGE;
    found = engine.search(want);
    const bits = [];
    if (want.cuisines.length) bits.push(joined(want.cuisines.map(label)));
    if (want.types.length) bits.push(want.types[0]);
    const where = F.area.value.startsWith('all:') ? F.area.value.slice(4) : label(F.area.value || 'Bangalore');
    $('count').replaceChildren(el('b', {}, `${found.length.toLocaleString('en-IN')} ${found.length === 1 ? 'place' : 'places'}`),
      ` for ${bits.join(', ') || 'any food'} in ${where}${maxCost() < Infinity ? ' under ' + rupees(maxCost()) : ''}. Best matches first.${note ? ' ' + note : ''}`);
    fill($('cards'), found.length ? found.slice(0, shown).map((r) => card(r, want)) : [el('li', { className: 'empty' }, 'Nothing fits all of that. Try a bigger budget or a wider area.')]);
    $('more').hidden = found.length <= shown;
    try { sessionStorage.setItem('oota', JSON.stringify({ q: $('q').value, cuisine: F.cuisine.value, extra, area: F.area.value, type: F.type.value, cost: F.cost.value, cap, online: F.online.checked, table: F.table.checked })); } catch { /* private mode */ }
  }

  function setBudget(max) {
    const i = STEPS.findIndex((s) => s >= max);
    F.cost.value = i;
    cap = STEPS[i] === max ? null : max;
  }
  function choose(select, value) {
    if (value && ![...select.options].some((o) => o.value === value)) select.append(option(value, label(value)));
    select.value = value;
  }
  function byWords(text) {
    const got = parse(text, engine);
    const empty = !got.cuisines.length && !got.types.length && !got.area && got.maxCost === Infinity && !got.online && !got.table;
    // not a craving? maybe it is the name of a restaurant
    const name = text.trim().toLowerCase();
    const named = got.rest && name.length > 2 && (named1(name) || (empty && named1(name, true)));
    if (named) { like(named.id); $('like').scrollIntoView(); $('count').textContent = `${named.name} is a restaurant, so we found places like it below.`; return; }
    choose(F.cuisine, got.cuisines[0] || ''); extra = got.cuisines.slice(1);
    choose(F.type, got.types[0] || ''); choose(F.area, got.area);
    setBudget(got.maxCost); F.online.checked = got.online; F.table.checked = got.table;
    find({ note: got.rest ? `We didn't understand "${got.rest}".` : '' });
  }
  const byVotes = [...engine.places].sort((a, b) => b.votes - a.votes);
  const named1 = (s, loose) => byVotes.find((p) => p.name.toLowerCase() === s) || (loose ? byVotes.find((p) => p.name.toLowerCase().includes(s)) : null);

  $('ask').addEventListener('submit', (e) => { e.preventDefault(); if (timer) { stopTyping(); $('q').value = hello; } byWords($('q').value); if (innerWidth < 860) { $('q').blur(); $('count').scrollIntoView({ block: 'center' }); } });
  $('filters').addEventListener('submit', (e) => e.preventDefault());
  $('filters').addEventListener('input', (e) => {
    stopTyping(); $('q').value = '';
    if (e.target === F.cuisine) extra = [];
    if (e.target === F.cost) cap = null;
    find();
  });
  $('reset').onclick = () => { stopTyping(); $('q').value = ''; byWords(''); };
  $('more').onclick = () => {
    const at = shown; shown += PAGE;
    const want = wanted();
    $('cards').classList.remove('fresh');
    $('cards').append(...found.slice(at, shown).map((r) => card(r, want)));
    $('more').hidden = found.length <= shown;
    $('cards').children[at]?.querySelector('button').focus({ preventScroll: true });
  };

  // the first search types itself, until the visitor takes over
  let timer = 0;
  const stopTyping = () => { clearTimeout(timer); timer = 0; };
  $('q').addEventListener('pointerdown', () => { if (timer) { stopTyping(); $('q').value = ''; } });
  $('q').addEventListener('keydown', () => { if (timer) { stopTyping(); $('q').value = ''; } });
  const hello = 'biryani in Koramangala under ₹600';
  let old = null;
  try { old = JSON.parse(sessionStorage.getItem('oota')); } catch { /* none */ }
  if (old && 'cuisine' in old) {
    $('q').value = old.q; choose(F.cuisine, old.cuisine); extra = old.extra; choose(F.area, old.area); choose(F.type, old.type);
    F.cost.value = old.cost; cap = old.cap; F.online.checked = old.online; F.table.checked = old.table; find();
  } else {
    byWords(hello);
    if (!calm.matches) {
      const eye = new IntersectionObserver(([e]) => {
        if (!e.isIntersecting) return;
        eye.disconnect();
        if ($('q').value || document.activeElement === $('q')) return;
        let i = 0;
        const next = () => { $('q').value = hello.slice(0, ++i); timer = i < hello.length ? setTimeout(next, 38 + (hello[i] === ' ' ? 60 : 0)) : 0; };
        timer = setTimeout(next, 300);
      }, { threshold: 0.6 });
      eye.observe($('ask'));
    } else $('q').value = hello;
  }

  // -------------------------------------------------- more like this
  let liked = null;
  function like(id) {
    liked = id;
    const p = engine.places[id];
    $('place').value = p.name; close();
    $('liked').replaceChildren(
      el('div', {}, el('p', {}, 'Because you love'), el('h3', {}, p.name), el('p', {}, area(p))),
      el('div', {}, el('p', { className: 'huge' }, (p.rated ? '' : '~') + p.rate.toFixed(1)), el('p', {}, `${foods(p).join(', ')}. ${rupees(p.cost)} for two.`)));
    const got = engine.similar(id, { sameArea: $('same').checked }).slice(0, 6);
    fill($('cousins'), got.length ? got.map(({ place: c, sim }) => el('li', {},
      el('h3', {}, c.name), star(c),
      el('p', {}, `${area(c)} · ${foods(c).slice(0, 3).join(', ')}`), el('p', { className: 'match' }, `${Math.round(sim * 100)}% alike`))) : [el('li', {}, el('p', {}, 'No close match here. Try all areas.'))]);
  }
  $('same').onchange = () => like(liked);

  let hot = -1, hints = [];
  const list = $('place-list'), box = $('place');
  function close() { list.hidden = true; box.setAttribute('aria-expanded', 'false'); box.removeAttribute('aria-activedescendant'); hot = -1; }
  function mark(i) {
    hot = i;
    [...list.children].forEach((li, k) => li.setAttribute('aria-selected', String(k === i)));
    if (i >= 0) { box.setAttribute('aria-activedescendant', 'opt' + i); list.children[i].scrollIntoView({ block: 'nearest' }); }
  }
  box.addEventListener('input', () => {
    const s = box.value.trim().toLowerCase();
    if (!s) return close();
    const seen = new Set();
    hints = [...byVotes.filter((p) => p.name.toLowerCase().startsWith(s)), ...byVotes.filter((p) => p.name.toLowerCase().includes(s))]
      .filter((p) => !seen.has(p.name) && seen.add(p.name)).slice(0, 7);
    if (!hints.length) return close();
    list.replaceChildren(...hints.map((p, i) => el('li', { id: 'opt' + i, role: 'option', ariaSelected: 'false', onpointerdown: (e) => { e.preventDefault(); like(p.id); } }, p.name, el('small', {}, `${area(p)} · ${foods(p).slice(0, 2).join(', ')}`))));
    list.hidden = false; box.setAttribute('aria-expanded', 'true'); hot = -1;
  });
  box.addEventListener('focus', () => box.select());
  box.addEventListener('blur', () => { close(); if (liked !== null) box.value = engine.places[liked].name; });
  box.addEventListener('keydown', (e) => {
    if (list.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mark((hot + (e.key === 'ArrowDown' ? 1 : hot < 0 ? 0 : -1) + hints.length) % hints.length); }
    if (e.key === 'Enter') { e.preventDefault(); like(hints[Math.max(0, hot)].id); }
    if (e.key === 'Escape') close();
  });
  like(named1('vidyarthi bhavan').id);

  // ----------------------------------------------------------- areas
  const stats = realAreas.map((name) => {
    const loc = engine.locations.indexOf(name), all = engine.places.filter((p) => p.loc === loc), rated = all.filter((p) => p.rated);
    return { name, n: all.length, cost: all.reduce((s, p) => s + p.cost, 0) / all.length, great: rated.filter((p) => p.rate >= 4).length / (rated.length || 1), best: all.reduce((a, b) => (b.quality > a.quality ? b : a)) };
  }).filter((a) => a.n >= 100);
  function showAreas(key) {
    document.querySelectorAll('.sorts button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sort === key)));
    const keyText = { great: (a) => `${Math.round(a.great * 100)}% rated 4 or higher`, cost: (a) => `${rupees(Math.round(a.cost / 10) * 10)} for two on average`, n: (a) => `${a.n} places` }[key];
    fill($('area-list'), [...stats].sort((a, b) => (key === 'cost' ? a.cost - b.cost : b[key] - a[key])).slice(0, 12).map((a) => el('li', {}, el('button', {
      type: 'button', onclick: () => { stopTyping(); $('q').value = ''; byWords(''); choose(F.area, a.name); find(); $('find').scrollIntoView(); },
    }, el('b', {}, label(a.name)), el('span', { className: 'key' }, keyText(a)), el('span', {}, `Top pick: ${a.best.name}`)))));
  }
  document.querySelector('.sorts').onclick = (e) => { if (e.target.dataset.sort) showAreas(e.target.dataset.sort); };
  showAreas('great');

  // ------------------------------------------------------------ idea
  const I = { area: $('i-area'), type: $('i-type'), c1: $('i-c1'), c2: $('i-c2'), cost: $('i-cost'), online: $('i-online'), table: $('i-table') };
  const modelCuisines = count('cuisines').filter(([c, n]) => n >= 20 && engine.cuisines[c] !== 'Unknown').map(([c]) => engine.cuisines[c]).sort();
  I.area.append(...realAreas.filter((a) => engine.places.filter((p) => engine.locations[p.loc] === a).length >= 20).map((a) => option(a, label(a))));
  I.type.append(...topTypes.map((t) => option(t)));
  I.c1.append(...modelCuisines.map((c) => option(c, label(c))));
  I.c2.append(option('', 'None'), ...modelCuisines.map((c) => option(c, label(c))));
  Object.assign(I.area, { value: 'Indiranagar' }); I.type.value = 'Cafe'; I.c1.value = 'Cafe'; I.c2.value = 'Italian'; I.cost.value = 6; I.table.checked = true;

  // the model also knows which Zomato pages a place is listed on; take it from the kind of place
  const mealsFor = (type, online) => {
    const m = { Cafe: ['Cafes', 'Dine-Out'], Bar: ['Dine-Out', 'Drinks & Nightlife'], Pub: ['Dine-Out', 'Drinks & Nightlife', 'Pubs And Bars'], Microbrewery: ['Dine-Out', 'Drinks & Nightlife', 'Pubs And Bars'], Lounge: ['Dine-Out', 'Drinks & Nightlife'], 'Dessert Parlor': ['Desserts'], Bakery: ['Desserts'], 'Sweet Shop': ['Desserts'], Delivery: [], Takeaway: [] }[type] || ['Dine-Out'];
    return online || !m.length ? [...m, 'Delivery'] : m;
  };
  function guess(change = {}) {
    const v = { area: I.area.value, type: I.type.value, c1: I.c1.value, c2: I.c2.value, cost: STEPS[I.cost.value - 1], online: I.online.checked, table: I.table.checked, ...change };
    return engine.predict({ area: v.area, cuisines: [...new Set([v.c1, v.c2].filter(Boolean))], types: [v.type], meals: mealsFor(v.type, v.online), cost: v.cost, online: v.online, table: v.table });
  }
  let shownRate = 0, ticking = 0;
  function rateIdea() {
    $('i-cost-out').textContent = rupees(STEPS[I.cost.value - 1]);
    const r = Math.min(5, guess()), pc = engine.percentile(r);
    cancelAnimationFrame(ticking);
    const from = shownRate, t0 = performance.now();
    const tick = (t) => { const k = calm.matches ? 1 : Math.min(1, Math.max(0, t - t0) / 500); shownRate = from + (r - from) * (1 - (1 - k) ** 3); $('rate').textContent = shownRate.toFixed(1); if (k < 1) ticking = requestAnimationFrame(tick); };
    tick(t0);
    $('rank').textContent = `Higher than about ${pc}% of rated restaurants in Bangalore.`;
    const i = +I.cost.value - 1, tries = [
      [I.table.checked ? 'Stop taking table bookings' : 'Take table bookings', { table: !I.table.checked }],
      [I.online.checked ? 'Stop delivering online' : 'Deliver online', { online: !I.online.checked }],
    ];
    if (i < 11) tries.push([`Charge ${rupees(STEPS[Math.min(11, i + 2)])} for two`, { cost: STEPS[Math.min(11, i + 2)] }]);
    if (i > 1) tries.push([`Charge ${rupees(STEPS[i - 2])} for two`, { cost: STEPS[i - 2] }]);
    if (I.c2.value) tries.push([`Serve only ${label(I.c1.value)}`, { c2: '' }]);
    const base = guess();
    const moves = tries.map(([t, c]) => [t, guess(c) - base]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4);
    $('moves').replaceChildren(...moves.map(([t, d]) => el('li', {}, t, el('b', {}, Math.abs(d) < 0.005 ? 'no change' : `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(2)}`))));
  }
  $('plan').addEventListener('input', rateIdea);
  $('plan').addEventListener('submit', (e) => e.preventDefault());
  rateIdea();
}
