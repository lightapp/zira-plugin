// Widget conditions of Data Research widgets (Zira's Condition card): a check on the widget's own
// readings picks a case, and the case changes how the widget looks. Saved in the shape Zira's editor
// keeps (zira-web widgetConditionUtils.js), calculated by Zira's data-research package, and admitted by the
// platform's widgetScope.ts validateConditional; change the lists together. Display-setting checks
// live here too, because a case's settings follow the same rules as the widget's own.

export const GAUGE_STYLES = ['classic', 'rounded', 'slim', 'marker', 'progress'];
// What a case may change. Everything that shapes the data stays on the widget's Default.
export const CASE_SETTINGS = ['multiYAxises','maxYAxises','withGauges','gaugeStyle','withColors','fontSize','isFormatTime','pieDisplay','isCenterLabel','gaugesRange','colors','formatTime','stacking','pieColors','showInLegend'];
const CASE_ITEM = ['name','label','color','hide','yAxis','timeSeriesChartType'];
// Left on every aggregation by the chart engine and the web editor; they change nothing.
export const AGGREGATION_LEFTOVERS = ['totalY','toFilter','isMissingMetric'];
const MAX_CASES = 20;

const FUNCTIONS = { '1':'AVERAGE', '2':'SUM', '4':'MAX', '5':'MIN', '6':'COUNT', '10':'DISTINCT COUNT', '11':'FIRST', '12':'LAST' };
const FUNCTIONS_OF = { numeric:['1','2','4','5','6','10','11','12'], list:['1','2','4','5','6','10','11','12'], text:['6','10','11','12'], timestamp:['1','2','4','5','6','10'], boolean:['1','2','4','5','6','10'], image:['1','2','4','5','6','10'] };
const KEEPS_TYPE = new Set(['4','5','11','12']);
const TESTS = { '1':['=','='], '2':['>','>'], '3':['>=','>='], '4':['<','<'], '5':['<=','<='], '6':['<>','<>'], '7':['IN','=ANY'], '8':['NOT IN','!=ALL'], '11':['IS NULL','IS NULL'], '12':['IS NOT EMPTY','IS NOT EMPTY'], '100':['CONTAIN','CONTAIN'] };
const TESTS_OF = { numeric:['1','2','3','4','5','6','7','8','11','12'], timestamp:['1','2','3','4','5','6','7','8','11','12'], text:['1','6','7','8','11','12','100'], list:['1','6','7','8','11','12','100'], boolean:['1'], image:['1','6','7','8','11','12'] };
const STACKING = { '0':['Side by side'], '1':['Normal','normal'], '2':['Percent','percent'], '3':['Overlap','overlap'] };
const SERIES_TYPES = { '5':['Line','line'], '2':['Column','column'] };
export const CONDITION_FUNCTIONS = ['LAST_VALUE','FIRST_VALUE','AVG','SUM','MAX','MIN','COUNT','COUNT_DISTINCT'];
const HELPERS = new Set(['text','round','floor','ceil','abs','min','max','sqrt','pow','log','exp','and','or','not','true','false','null']);

const assert = (ok, message) => { if (!ok) throw new Error(message); };
const obj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const fields = (x, allowed, where) => { assert(obj(x), `${where} must be an object`); for (const k of Object.keys(x)) assert(allowed.includes(k), `Unknown ${where} field: ${k}`); };
const choice = (x, choices, where) => assert(choices.includes(x), `Invalid ${where}: ${x}`);
const text = (x, where, max) => assert(typeof x === 'string' && x.length <= max, `${where} must be a string of at most ${max} characters`);
const hex = x => /^#[0-9a-f]{6}$/i.test(x);
const idOf = x => obj(x) ? x.id == null ? null : String(x.id) : x == null ? null : String(x);
const named = (table, key) => { const [name, value] = table[key]; return { id:key, name, ...(value ? { value } : {}) }; };

// Display settings, on the widget (nullable: a case stores null for "not set").
export function checkDisplay(s, where = '') {
  const at = where ? `${where} ` : '';
  for (const key of ['multiYAxises','withGauges','withColors','isFormatTime','isCenterLabel','showInLegend']) if (s[key] != null) assert(typeof s[key] === 'boolean', `${at}${key} must be boolean`);
  if (s.gaugeStyle != null) choice(s.gaugeStyle, GAUGE_STYLES, `${at}gaugeStyle`);
  for (const key of ['fontSize','maxYAxises']) if (s[key] != null) assert(Number.isFinite(s[key]) && s[key] >= 0, `${at}${key} must be a nonnegative number`);
  if (s.pieDisplay) assert(Array.isArray(s.pieDisplay) && s.pieDisplay.length <= 2 && s.pieDisplay.every(v => ['value','percentage'].includes(v)), `Invalid ${at}pieDisplay`);
  if (s.formatTime) { fields(s.formatTime, ['measured','display'], `${at}formatTime`); choice(s.formatTime.measured,['days','hours','minutes','seconds'],`${at}measured duration`); choice(s.formatTime.display,['days','hours','minutes','formatted'],`${at}display duration`); }
  if (s.pieColors) assert(Array.isArray(s.pieColors) && s.pieColors.length <= 100 && s.pieColors.every(hex), `Invalid ${at}pie palette`);
  if (s.colors) { fields(s.colors,['low','medium','high'],`${at}colors`); for (const band of Object.values(s.colors)) { fields(band,['from','to','color'],`${at}color range`); if (Object.keys(band).length) assert(Number.isFinite(Number(band.from)) && Number(band.to) >= Number(band.from) && hex(band.color), `Invalid ${at}color range`); } }
  // Zira's editor saves a typed bound as text ("80").
  if (s.gaugesRange) { const { min, max } = s.gaugesRange; assert([min, max].every(v => v !== '' && v != null && Number.isFinite(Number(v))) && Number(max) > Number(min), `Invalid ${at}gauge range`); }
}

const bare = exp => exp.replace(/"[^"]*"|'[^']*'/g, ' ');
const quoted = exp => [...exp.matchAll(/"([^"]*)"|'([^']*)'/g)].map(m => m[1] ?? m[2]);
function checkSyntax(exp, where) {
  text(exp, where, 2000); assert(exp.trim(), `${where} is empty`);
  const rest = bare(exp).replace(/\b\d+(?:\.\d+)?[eE][+-]?\d+\b/g, '0');
  assert(!/["'\\]/.test(rest) && !/[;{}[\]]|(?<![<>=!])=(?!=)|[A-Za-z_]\w*\s*[.]/.test(rest), `Unsupported ${where} syntax`);
  return rest.match(/[A-Za-z_][A-Za-z_0-9]*/g) ?? [];
}

// The arguments of the reading functions: "Metric name" or m<ID>. Returns the metrics and the names' ids.
function readSource(exp, metrics) {
  const used = [], refs = {};
  const calls = [...exp.matchAll(new RegExp(`\\b(${CONDITION_FUNCTIONS.join('|')})\\s*\\(\\s*(?:"([^"]*)"|'([^']*)'|m(\\d+))\\s*\\)`, 'g'))];
  assert(calls.length, `The condition expression needs a reading function such as LAST_VALUE("Work Type"); functions: ${CONDITION_FUNCTIONS.join(', ')}`);
  for (const [, fn, a, b, number] of calls) {
    const name = a ?? b;
    const found = number ? metrics.filter(m => m.id === number) : metrics.filter(m => m.name === name);
    assert(found.length, `Unknown metric ${number ? `m${number}` : `"${name}"`} in the condition expression`);
    assert(found.length === 1, `Several metrics are named "${name}"; use m<ID> in the condition expression (${found.map(m => `m${m.id}`).join(', ')})`);
    used.push({ fn, metric:found[0] });
    if (!number) refs[name] = found[0].id;
  }
  const words = checkSyntax(exp, 'condition expression');
  for (const w of words) assert(CONDITION_FUNCTIONS.includes(w) || HELPERS.has(w) || /^m\d+$/.test(w) && used.some(u => `m${u.metric.id}` === w), `Unknown symbol ${w} in the condition expression`);
  for (const fn of CONDITION_FUNCTIONS) assert((bare(exp).match(new RegExp(`\\b${fn}\\b`, 'g')) ?? []).length === used.filter(u => u.fn === fn).length, `${fn} takes one metric: ${fn}("Metric name") or ${fn}(m123)`);
  return { used, refs };
}

// Validate a condition and return it as Zira's editor saves it. IDs may be given as plain strings:
// {source:{metric:"60462",operator:"12"}, cases:[{filters:[[{operator:"1",filterValue:"WIP"}]], diff:{settings:{…}}}]}.
// `s` is the widget's validated settings (series ids included); `metrics` its readable metrics.
export function conditionSettings(conditional, s, metrics) {
  fields(conditional, ['source','cases','refs'], 'condition');
  const given = conditional.source ?? {};
  fields(given, ['type','metric','operator','exp'], 'condition source');
  const type = given.type ?? (given.exp && !given.metric ? 'expression' : 'metric');
  choice(type, ['metric','expression'], 'condition source type');
  let source, refs = {}, valueType = 'numeric', valueName = 'Result';
  if (type === 'expression') {
    const read = readSource(given.exp ?? '', metrics); refs = read.refs;
    source = { type, exp:given.exp };
    // LAST_VALUE, FIRST_VALUE, MAX and MIN alone keep the metric's own type.
    if (read.used.length === 1 && /^\s*(LAST_VALUE|FIRST_VALUE|MAX|MIN)\(\s*("[^"]*"|'[^']*'|m\d+)\s*\)\s*$/.test(given.exp)) valueType = read.used[0].metric.dataType;
  } else {
    const metric = metrics.find(m => m.id === idOf(given.metric));
    assert(metric, `Unknown condition metric ${idOf(given.metric)}`);
    const operator = idOf(given.operator) ?? '12';
    choice(operator, FUNCTIONS_OF[metric.dataType] ?? FUNCTIONS_OF.numeric, 'condition function');
    source = { type, metric:{ id:metric.id, name:metric.name ?? metric.id, type:metric.dataType }, operator:{ id:operator, name:FUNCTIONS[operator] } };
    if (KEEPS_TYPE.has(operator)) valueType = metric.dataType;
    valueName = `${FUNCTIONS[operator]} of ${source.metric.name}`;
  }
  assert(Array.isArray(conditional.cases) && conditional.cases.length >= 1 && conditional.cases.length <= MAX_CASES, `A condition needs 1–${MAX_CASES} cases`);
  const items = new Set([...(s.aggregations ?? []), ...(s.customAgg ?? [])].map(x => x.id)), ids = new Set();
  const cases = conditional.cases.map((k, i) => {
    const where = `case ${i + 1}`;
    fields(k, ['id','type','filters','exp','diff'], where);
    const id = k.id ?? `K${(i + 1).toString(16).padStart(8, '0')}`;
    text(id, `${where} id`, 80); assert(id && !ids.has(id), `Duplicate or empty case id ${id}`); ids.add(id);
    const kind = k.type ?? (k.exp && !k.filters?.length ? 'expression' : 'filter');
    choice(kind, ['filter','expression'], `${where} type`);
    let filters = [];
    if (kind === 'expression') {
      for (const w of checkSyntax(k.exp ?? '', `${where} expression`)) assert(w === 'value' || HELPERS.has(w), `Unknown symbol ${w} in ${where}; a case tests "value", the condition's result`);
    } else {
      assert(Array.isArray(k.filters) && k.filters.length && k.filters.length <= 30, `${where} needs a filter on the value, such as [[{"operator":"1","filterValue":"WIP"}]]`);
      filters = k.filters.map((group, g) => {
        assert(Array.isArray(group) && group.length && group.length <= 30, `${where}: an OR group cannot be empty`);
        return group.map((f, n) => {
          fields(f, ['id','metric','operator','filterValue','vlookupByLabel'], `${where} filter`);
          assert(f.metric == null || idOf(f.metric) === 'value', `${where} tests the condition's value, not another metric`);
          const operator = idOf(f.operator);
          choice(operator, TESTS_OF[valueType] ?? TESTS_OF.numeric, `${where} operator for a ${valueType} value`);
          const empty = ['11','12'].includes(operator), list = Array.isArray(f.filterValue) ? f.filterValue : [f.filterValue ?? ''];
          assert(empty || list.length && list.every(v => ['string','number','boolean'].includes(typeof v) && String(v).trim() && String(v).length <= 2000), `${where} needs a value to compare with`);
          if (valueType === 'numeric' && !empty) assert(list.flatMap(v => ['7','8'].includes(operator) ? String(v).split(',') : [v]).every(v => Number.isFinite(Number(v))), `${where} compares a number with "${list.join(', ')}"`);
          return { id:f.id ?? (g || n ? `f${g}_${n}` : 'first'), metric:{ id:'value', name:valueName, type:valueType }, operator:{ id:operator, name:TESTS[operator][0], symbol:TESTS[operator][1] }, filterValue:f.filterValue ?? '' };
        });
      });
    }
    const diff = k.diff ?? {}; fields(diff, ['settings','items'], `${where} changes`);
    const settings = structuredClone(diff.settings ?? {});
    assert(obj(settings), `${where} settings must be an object`);
    for (const key of Object.keys(settings)) assert(CASE_SETTINGS.includes(key), `A case cannot change ${key}; it changes display settings only (${CASE_SETTINGS.join(', ')})`);
    checkDisplay(settings, where);
    // Zira's editor keeps "Classic" in a case as null and these two as option objects.
    if (settings.gaugeStyle === 'classic') settings.gaugeStyle = null;
    if (settings.stacking != null) { choice(idOf(settings.stacking), Object.keys(STACKING), `${where} stacking`); settings.stacking = named(STACKING, idOf(settings.stacking)); }
    const changed = {};
    assert(obj(diff.items ?? {}), `${where} items must be an object`);
    for (const [key, change] of Object.entries(diff.items ?? {})) {
      assert(items.has(key), `${where} changes series ${key}, which this widget does not have`);
      const { label, ...c } = structuredClone(change);
      for (const leftover of AGGREGATION_LEFTOVERS) delete c[leftover];
      fields(c, CASE_ITEM, `${where} series`);
      if (label !== undefined) { assert(c.name === undefined || c.name === label, `${where}: use one series name`); c.name = label; }
      if (c.name != null) text(c.name, `${where} series name`, 120);
      if (c.color != null) assert(hex(c.color), `${where} series color must be a hex color`);
      if (c.hide != null) choice(c.hide, ['on','hide','off'], `${where} series visibility`);
      if (c.yAxis != null) assert(Number.isInteger(c.yAxis) && c.yAxis >= 0 && c.yAxis <= 10, `Invalid ${where} yAxis`);
      if (c.timeSeriesChartType != null) { choice(idOf(c.timeSeriesChartType), Object.keys(SERIES_TYPES), `${where} series chart type`); c.timeSeriesChartType = named(SERIES_TYPES, idOf(c.timeSeriesChartType)); }
      if (Object.keys(c).length) changed[key] = c;
    }
    return { id, type:kind, filters, exp:kind === 'expression' ? k.exp : '', diff:{ settings, items:changed } };
  });
  return { source, cases, refs };
}

const METRIC_REF = /\bm(\d+)\b/g;
const outsideQuotes = (exp, change) => exp.split(/("[^"]*"|'[^']*')/).map((part, i) => i % 2 ? part : change(part)).join('');

// Metric IDs a saved condition reads.
export function conditionMetrics(conditional) {
  if (!obj(conditional)) return [];
  const { source } = conditional, ids = new Set(Object.values(conditional.refs ?? {}).map(String));
  if (source?.type === 'expression') for (const [, id] of bare(String(source.exp ?? '')).matchAll(METRIC_REF)) ids.add(id);
  else if (idOf(source?.metric)) ids.add(idOf(source.metric));
  return [...ids];
}
// The same condition on a copy's metrics. Zira's Duplicate maps the widget's metrics, not the condition's.
export function remapCondition(conditional, mapping = {}) {
  if (!obj(conditional)) return conditional;
  const to = v => Object.hasOwn(mapping, String(v)) ? String(mapping[v]) : v, out = structuredClone(conditional);
  if (obj(out.source?.metric)) out.source.metric.id = to(out.source.metric.id);
  if (typeof out.source?.exp === 'string') out.source.exp = outsideQuotes(out.source.exp, part => part.replace(METRIC_REF, (_, id) => `m${to(id)}`));
  if (obj(out.refs)) for (const [name, id] of Object.entries(out.refs)) out.refs[name] = to(id);
  return out;
}

// Traps that leave a saved condition on Default without any error. Warnings never block a save.
export function conditionWarnings(w, { metrics, devices, old }) {
  const s = w.settings, c = s.conditional, out = [], warn = (code, message) => out.push({ key:w.key, name:s.name, code, message:`"${s.name}" ${message}` });
  const before = old?.components?.[0]?.arguments?.[0]?.nextGenWidgetSettings;
  if (before?.conditional?.cases?.length && !c) warn('condition_removed', 'has a condition in Zira and the new settings have none, so saving removes it. Copy conditional from the current settings unless the user asked to remove it.');
  if (before?.gaugeStyle && s.withGauges && !s.gaugeStyle) warn('gauge_style_removed', `has the ${before.gaugeStyle} gauge style and the new settings have none, so saving returns it to Classic. Copy gaugeStyle unless the user asked for Classic.`);
  if (!c) return out;
  const read = conditionMetrics(c).map(id => metrics.find(m => m.id === id)).filter(Boolean);
  const label = m => `"${m.name ?? m.id}"`;
  // The data sources whose readings pass the widget's own data source filter, in the dashboard's order.
  const rows = (s.filters ?? []).reduce((left, group) => group.every(f => f.metric === 'meter_id' && ['1','7'].includes(f.operator))
    ? left.filter(d => group.some(f => f.filterValue.split(',').map(v => v.trim()).includes(d))) : left, devices);
  const fns = c.source.type === 'expression' ? c.source.exp : { '11':'FIRST_VALUE', '12':'LAST_VALUE' }[c.source.operator.id] ?? '';
  for (const [fn, at, word] of [['LAST_VALUE', rows.at(-1), 'last'], ['FIRST_VALUE', rows[0], 'first']])
    if (rows.length > 1 && bare(fns).includes(fn)) for (const m of read.filter(m => !m.deviceIds?.includes(at)))
      warn('condition_order', `checks the ${word} reading of ${label(m)}, and Zira takes the ${word} row of the list, which belongs to data source ${at}, not the latest by time. ${label(m)} is not on that data source, so the condition finds no value and always shows Default. Data sources are read in the dashboard's order: put the one with ${label(m)} ${word}, filter the widget to it, or use MAX when that is right.`);
  // A widget filter on a metric the condition's data source lacks removes the condition's own readings.
  for (const group of s.filters ?? []) {
    if (group.some(f => ['6','8','11'].includes(f.operator))) continue;
    const on = group.map(f => metrics.find(m => m.id === f.metric));
    if (!on.length || on.some(m => !m)) continue;
    for (const m of read) if (!on.some(x => x.deviceIds?.some(d => m.deviceIds?.includes(d))))
      warn('condition_filtered', `filters on ${on.map(label).join(' or ')}, which the readings with ${label(m)} do not have, so the condition never sees them and always shows Default. Move that filter from the widget to its aggregations.`);
  }
  c.cases.forEach((k, i) => { if (!Object.keys(k.diff.settings).length && !Object.keys(k.diff.items).length) warn('condition_case_unchanged', `case ${i + 1} changes nothing, so it looks like Default.`); });
  const only = c.source.type === 'metric' && KEEPS_TYPE.has(c.source.operator.id) ? read[0] : null, allowed = only?.allowedValues;
  if (Array.isArray(allowed) && allowed.length && allowed.every(v => ['string','number'].includes(typeof v))) {
    const unknown = c.cases.flatMap(k => k.filters.flat()).filter(f => ['1','6','7','8'].includes(f.operator.id))
      .flatMap(f => [f.filterValue].flat().flatMap(v => ['7','8'].includes(f.operator.id) ? String(v).split(',') : [String(v)])).filter(v => !allowed.map(String).includes(v.trim()));
    if (unknown.length) warn('condition_value', `tests ${label(only)} for ${[...new Set(unknown)].join(', ')}, which is not one of its values (${allowed.slice(0, 20).join(', ')}).`);
  }
  return out;
}
