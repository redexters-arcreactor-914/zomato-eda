// The recommender (notebook 05) and rating model (notebook 04), running in the browser.
// No DOM in here, so tests/ can check it against the python results.

const token = (s) => s.trim().toLowerCase().replaceAll(' ', '_').replaceAll('&', 'and').replaceAll('-', '_').replaceAll('.', '');
const priceName = (c) => (c <= 200 ? 'budget' : c <= 500 ? 'affordable' : c <= 1000 ? 'mid_range' : c <= 1500 ? 'premium' : 'luxury');
const priceLevel = (c) => (c <= 200 ? 0 : c <= 500 ? 1 : c <= 1000 ? 2 : c <= 1500 ? 3 : 4);

export function createEngine(data, model) {
  const { locations, cuisines, types, meals } = data;
  const places = data.rows.map((row, id) => {
    const p = { id };
    data.fields.forEach((f, i) => { p[f] = row[i]; });
    return p;
  });
  const n = places.length;

  // --- TF-IDF, same formula as sklearn's TfidfVectorizer ---
  const vocab = new Map();
  const idOf = (t) => { if (!vocab.has(t)) vocab.set(t, vocab.size); return vocab.get(t); };
  const docs = places.map((p) => [...new Set([
    ...p.cuisines.map((c) => idOf(token(cuisines[c]))),
    ...p.types.map((t) => idOf('rt_' + token(types[t]))),
    ...p.meals.map((m) => idOf('meal_' + token(meals[m]))),
    idOf('price_' + priceName(p.cost)),
    idOf('loc_' + token(locations[p.loc])),
  ])]);
  const df = new Float64Array(vocab.size);
  docs.forEach((d) => d.forEach((t) => { df[t] += 1; }));
  const idf = df.map((f) => Math.log((1 + n) / (1 + f)) + 1);
  const norm = (d) => Math.sqrt(d.reduce((s, t) => s + idf[t] ** 2, 0));
  const norms = docs.map(norm);

  function similarityTo(tokens) {
    const w = new Float64Array(vocab.size);
    const len = norm(tokens);
    if (len) tokens.forEach((t) => { w[t] = idf[t] / len; });
    return docs.map((d, i) => d.reduce((s, t) => s + w[t] * idf[t], 0) / norms[i]);
  }

  let lo = Infinity, hi = -Infinity;
  places.forEach((p) => { lo = Math.min(lo, p.quality); hi = Math.max(hi, p.quality); });
  places.forEach((p) => { p.q = (p.quality - lo) / (hi - lo); });

  // best first, and only the best outlet of each chain
  function rank(list) {
    list.sort((a, b) => b.score - a.score || b.place.votes - a.place.votes);
    const seen = new Set();
    return list.filter(({ place }) => !seen.has(place.name) && seen.add(place.name));
  }

  function similar(id, { alpha = 0.7, minSim = 0.3, sameArea = false, maxCost = Infinity } = {}) {
    const me = places[id];
    const sim = similarityTo(docs[id]);
    return rank(places
      .filter((p) => p.name !== me.name && sim[p.id] >= minSim && p.cost <= maxCost && (!sameArea || p.loc === me.loc))
      .map((p) => ({ place: p, sim: sim[p.id], score: alpha * sim[p.id] + (1 - alpha) * p.q })));
  }

  // cuisines/types: names. areas: list of names (several = "all of Koramangala").
  function search({ cuisines: cs = [], types: ts = [], areas = [], maxCost = Infinity, online = false, table = false, alpha = 0.6 } = {}) {
    const names = [...cs.map(token), ...ts.map((t) => 'rt_' + token(t))];
    const wanted = names.length > 0;
    if (wanted && areas.length === 1) names.push('loc_' + token(areas[0]));
    const sim = wanted ? similarityTo(names.filter((t) => vocab.has(t)).map((t) => vocab.get(t))) : null;
    // unlike the notebook, a place must serve what was asked for: matching only the area is not enough
    const wantC = new Set(cs.map((c) => cuisines.indexOf(c))), wantT = new Set(ts.map((t) => types.indexOf(t)));
    const serves = (p) => (!wantC.size || p.cuisines.some((c) => wantC.has(c))) && (!wantT.size || p.types.some((t) => wantT.has(t)));
    const locs = new Set(areas.map((a) => locations.indexOf(a)));
    return rank(places
      .filter((p) => p.cost <= maxCost && (!locs.size || locs.has(p.loc)) && (!online || p.online) && (!table || p.table) && serves(p))
      .map((p) => ({ place: p, sim: sim ? sim[p.id] : 0, score: sim ? alpha * sim[p.id] + (1 - alpha) * p.q : p.q })));
  }

  // --- rating model ---
  const outlets = new Map();
  places.forEach((p) => outlets.set(p.name, (outlets.get(p.name) || 0) + 1));
  const column = new Map(model.features.map((f, i) => [f, i]));

  function predict({ area, cuisines: cs, types: ts, meals: ms, cost, online, table, outlets: size = 1 }) {
    const x = new Float64Array(model.features.length);
    const set = (name, v) => { if (column.has(name)) x[column.get(name)] = v; };
    const [count, avg] = model.locStats[area];
    set('online_order', +online); set('book_table', +table); set('is_chain', +(size > 1));
    set('log_cost', Math.log1p(cost)); set('price_level', priceLevel(cost));
    set('num_cuisines', cs.length); set('num_meal_types', ms.length); set('chain_size', size);
    set('loc_rest_count', count); set('loc_avg_cost', avg);
    cs.forEach((c) => set('cuisine_' + c, 1));
    ts.forEach((t) => set('rtype_' + t, 1));
    ms.forEach((m) => set('meal_' + m, 1));
    set('loc_' + (count >= 20 ? area : 'Other'), 1);
    let sum = model.baseline;
    for (const [feature, value, left, right] of model.trees) {
      let i = 0;
      while (feature[i] >= 0) i = x[feature[i]] <= value[i] ? left[i] : right[i];
      sum += value[i];
    }
    return sum;
  }
  const predictPlace = (p) => predict({
    area: locations[p.loc], cuisines: p.cuisines.map((c) => cuisines[c]), types: p.types.map((t) => types[t]),
    meals: p.meals.map((m) => meals[m]), cost: p.cost, online: p.online, table: p.table, outlets: outlets.get(p.name),
  });
  const percentile = (rate) => { const i = model.percentiles.findIndex((q) => q > rate); return i < 0 ? 100 : i; };

  return { places, locations, cuisines, types, meals, similar, search, predict, predictPlace, percentile };
}

// ------------------------------------------------------------------ words

const UPPER = /\b(Btm|Hsr|Jp|Mg|Rt|Cv|Hbr|Kr|Itpl|Bbq|Mtr|Ctr)\b/g;
export const label = (s) => s.replace(UPPER, (m) => m.toUpperCase()).replace(/(\d)(St|Nd|Rd|Th)\b/g, (m, d, t) => d + t.toLowerCase());

const DISHES = {
  'South Indian': ['dosa', 'dose', 'idli', 'idly', 'vada', 'filter coffee', 'uttapam', 'pongal'],
  'North Indian': ['paneer', 'butter chicken', 'naan', 'roti', 'thali', 'dal'],
  Chinese: ['noodles', 'fried rice', 'manchurian'], Biryani: ['biriyani', 'biriani', 'briyani'],
  'Ice Cream': ['icecream', 'gelato'], Desserts: ['dessert', 'sweet tooth', 'cake', 'waffle', 'waffles', 'brownie'],
  Mithai: ['sweets'], Burger: ['burgers'], Pizza: ['pizzas'], Momos: ['momo'], Italian: ['pasta'], Cafe: ['coffee', 'cafes'],
  'Street Food': ['chaat', 'pani puri', 'golgappa', 'vada pav', 'pav bhaji'], Kebab: ['kebabs', 'kabab'], Bbq: ['barbecue', 'barbeque', 'grill'],
  Rolls: ['roll', 'kathi'], Japanese: ['sushi', 'ramen'], Mexican: ['tacos', 'burrito'], Arabian: ['shawarma', 'mandi'],
  Seafood: ['fish', 'prawn', 'prawns', 'crab'], Juices: ['juice'], Tea: ['chai'], Salad: ['salads'], Sandwich: ['sandwiches'],
};
const KINDS = { Microbrewery: ['brewery', 'craft beer', 'microbreweries'], Pub: ['pubs', 'beer'], Bar: ['bars', 'drinks', 'cocktails'], 'Fine Dining': ['fancy'], Bakery: ['bakeries'], 'Dessert Parlor': [], 'Food Truck': [], Dhaba: [] };

// "biryani in Koramangala under 600" -> filters. `rest` is what we did not understand.
export function parse(text, engine) {
  let s = ' ' + text.toLowerCase().replace(/(\d),(\d)/g, '$1$2').replace(/[^\p{L}\p{N}&. ]+/gu, ' ').replace(/\s+/g, ' ') + ' ';
  const out = { cuisines: [], types: [], area: '', maxCost: Infinity, online: false, table: false };
  const take = (phrase) => {
    const i = s.indexOf(' ' + phrase + ' ');
    if (i < 0) return false;
    s = s.slice(0, i) + ' ' + s.slice(i + phrase.length + 1);
    return true;
  };
  s = s.replace(/ (?:(?:under|below|within|upto|up to|less than|max|budget) )?(?:of )?(?:rs\.? ?|inr ?)?(\d{2,5})(?: ?(?:rs|rupees|bucks))? /, (m, d) => { out.maxCost = +d; return ' '; });
  if (out.maxCost === Infinity && (take('cheap') || take('budget'))) out.maxCost = 300;
  if (take('home delivery') || take('delivery') || take('online')) out.online = true;
  if (take('book a table') || take('table booking') || take('reservation')) out.table = true;

  const groups = areaGroups(engine.locations);
  const areas = [...groups.map((g) => [g.name.toLowerCase(), 'all:' + g.name]), ...engine.locations.filter((l) => l !== 'Unknown').map((l) => [l.toLowerCase().replaceAll(',', ''), l])]
    .sort((a, b) => b[0].length - a[0].length);
  for (const [name, value] of areas) if (take(name)) { out.area = value; break; }

  const words = [];
  engine.cuisines.forEach((c) => words.push([c.toLowerCase(), 'cuisines', c]));
  Object.entries(DISHES).forEach(([c, list]) => { if (engine.cuisines.includes(c)) list.forEach((w) => words.push([w, 'cuisines', c])); });
  Object.entries(KINDS).forEach(([k, list]) => { if (engine.types.includes(k)) [k.toLowerCase(), ...list].forEach((w) => words.push([w, 'types', k])); });
  words.sort((a, b) => b[0].length - a[0].length);
  for (const [w, field, value] of words) if (take(w) && !out[field].includes(value)) out[field].push(value);

  out.rest = s
    .replace(/ (?:in|at|near|for|two|the|a|an|and|or|with|some|good|best|food|places?|restaurants?|me|i|want|find|around|to|eat|something|rs|under|please|show)(?= )/g, ' ').trim();
  return out;
}

// neighbourhoods the data splits in pieces (Koramangala 1st..8th block)
export function areaGroups(locations) {
  const parts = locations.filter((l) => l.startsWith('Koramangala'));
  return parts.length > 1 ? [{ name: 'Koramangala', parts }] : [];
}
