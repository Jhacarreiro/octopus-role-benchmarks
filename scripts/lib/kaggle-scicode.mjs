// Versioned Kaggle measurements for role metrics missing from the primary source.
export const kaggleBoard = 'https://www.kaggle.com/benchmarks/open-benchmarks/scicode';
const taskPath = '/benchmarks/open-benchmarks/scicode-subproblem-with-background';
const api = 'https://api.kaggle.com/v1/benchmarks.BenchmarksApiService/GetBenchmarkLeaderboard';
const taskPattern = /^\/benchmarks\/open-benchmarks\/scicode-subproblem-with-background\/versions\/[1-9]\d*$/;
const effortSuffix = /(?:[\s_-]+|\s*\()(off|minimal|low|medium|high|xhigh|max|default)\)?$/i;
const identity = name => name.toLowerCase().replace(/[\s._-]+/g, '-').trim();
const splitEffort = name => {
  if (/^qwen[\s.-]*\d+(?:[.-]\d+)*[\s-]+max$/i.test(name)) return {name};
  const match = name.match(effortSuffix);
  return {name: match ? name.slice(0, match.index) : name, effort: match?.[1].toLowerCase()};
};
const configEffort = value => String(value ?? '').match(/(?:^|[- (])(minimal|low|medium|high|xhigh|max)(?:[- ]reasoning)?\)?$/i)?.[1]?.toLowerCase();
const fraction = n => Number.isFinite(n) && n >= 0 && n <= 1;

const sciCode = {label:'SciCode', url:kaggleBoard, owner:'open-benchmarks', slug:'scicode', taskPath, taskPattern};
const lcr = {label:'AA-LCR', url:'https://www.kaggle.com/benchmarks/artificial-analysis/aa-lcr/versions/1',
  owner:'artificial-analysis', slug:'aa-lcr', taskPath:'/benchmarks/artificial-analysis/aa-lcr/versions/1',
  taskPattern:/^\/benchmarks\/artificial-analysis\/aa-lcr\/versions\/1$/};

function parseLeaderboard(payload, capturedAt, spec) {
  if (!Array.isArray(payload?.rows)) throw Error('Kaggle '+spec.label+' leaderboard schema changed');
  const observations = [];
  for (const row of payload.rows) {
    const configured = row.candidateClass === 'BENCHMARK_CANDIDATE_CLASS_MODEL_VERSION_CONFIG';
    if (row.candidateClass !== 'BENCHMARK_CANDIDATE_CLASS_MODEL_VERSION' && !(spec === lcr && configured)) continue;
    const settings = configured ? [row.modelVersionConfigName, row.modelVersionConfigSlug].map(configEffort).filter(Boolean) : [];
    if (configured && !settings.length) continue;
    const tasks = row.taskResults?.filter(t => spec === lcr ? (t.benchmarkTaskName === '(Overall)' || t.benchmarkTaskName === 'Overall Score') : spec.taskPattern.test(t.benchmarkTaskSlug));
    if (!tasks?.length) continue;
    if (tasks.length !== 1) throw Error('Ambiguous Kaggle '+spec.label+' task for ' + row.modelVersionSlug);
    const [task] = tasks;
    if (!task.result?.numericResult) continue;
    const modelSlug = row.modelVersionSlug, modelName = row.modelVersionName ?? null;
    if (spec === lcr) {
      const tasks = row.taskResults.filter(t => /^aa-lcr\/task-\d{3}$/.test(t.benchmarkTaskName));
      const names = new Set(tasks.map(t => t.benchmarkTaskName));
      if (task.taskVersion !== 1) continue;
      if (tasks.length !== 100 || names.size !== 100 ||
          !Array.from({length:100}, (_,i) => names.has('aa-lcr/task-'+String(i+1).padStart(3,'0'))).every(Boolean) ||
          tasks.some(t => !t.result?.numericResult || t.displayType !== 'PERCENTAGES' || (t.result.numericResult.value != null && !fraction(t.result.numericResult.value)))) continue;
    }
    const {value, confidenceInterval = null} = task.result.numericResult;
    const evaluationDate = task.result.evaluationDate ?? null;
    if (typeof modelSlug !== 'string' || !modelSlug || (modelName !== null && typeof modelName !== 'string') ||
        task.displayType !== 'PERCENTAGES' || !Number.isInteger(task.taskVersion) || task.taskVersion < 1 ||
        !fraction(value) || (confidenceInterval !== null && !fraction(confidenceInterval)) || (evaluationDate !== null && !Number.isFinite(Date.parse(evaluationDate)))) {
      throw Error('Invalid Kaggle '+spec.label+' observation for ' + modelSlug);
    }
    const declared = [...settings, row.reasoningEffort, row.modelVersionReasoningEffort, task.reasoningEffort, task.result.reasoningEffort,
      splitEffort(modelSlug).effort, splitEffort(modelName ?? '').effort]
      .filter(x => x != null).map(x => String(x).toLowerCase()).filter(x => x !== 'default');
    if (new Set(declared).size > 1) throw Error('Conflicting Kaggle effort for ' + modelSlug);
    observations.push({modelSlug, modelName, declaredEffort: declared[0] ?? null, taskSlug: spec === lcr ? spec.taskPath : task.benchmarkTaskSlug,
      ...(configured ? {configSlug:row.modelVersionConfigSlug,configName:row.modelVersionConfigName} : {}),
      taskVersion: task.taskVersion, evaluationDate, value, confidenceInterval});
  }
  if (!observations.length || !Number.isFinite(Date.parse(capturedAt))) throw Error('Empty or undated Kaggle '+spec.label+' leaderboard');
  return {version: 1, sourceUrl: spec.url, capturedAt, observations};
}

async function collectBoard(capturedAt, spec) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const result = await fetch(api, {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ownerSlug: spec.owner, benchmarkSlug: spec.slug}), signal: AbortSignal.timeout(12000)});
      if (!result.ok) throw Error('HTTP ' + result.status);
      return parseLeaderboard(await result.json(), capturedAt, spec);
    } catch (error) {
      if (attempt === 2) throw Error('Kaggle '+spec.label+' collection failed: ' + error.message);
    }
  }
}

function selectMeasurement(offer, board, providerId, spec) {
  if (!board || !offer.routeCapabilities || !providerId || offer.mapping?.identityStatus === 'external_verified_noncomparable') return null;
  if (board.version !== 1 || board.sourceUrl !== spec.url || !Array.isArray(board.observations) ||
      !Number.isFinite(Date.parse(board.capturedAt))) throw Error('Invalid Kaggle '+spec.label+' capture');
  const routeId = offer.routeCapabilities.id.split('/').at(-1);
  const providerName = providerId.split('/').at(-1);
  const routeIds = new Set([routeId, providerName].map(identity));
  const names = new Set([...routeIds, identity(offer.name)]);
  const target = offer.targetReasoningEffort;
  const matches = board.observations.filter(row => {
    const slug = splitEffort(row.modelSlug).name, name = splitEffort(row.modelName ?? '').name;
    return routeIds.has(identity(slug)) && (!name || names.has(identity(name))) &&
      (row.declaredEffort === null || (target && row.declaredEffort === target));
  });
  const explicit = matches.filter(row => row.declaredEffort !== null);
  const choices = explicit.length ? explicit : matches;
  if (choices.length !== 1) return null;
  const [row] = choices;
  if (!spec.taskPattern.test(row.taskSlug) || !fraction(row.value) || !Number.isInteger(row.taskVersion) || row.taskVersion < 1 ||
      (row.evaluationDate !== null && !Number.isFinite(Date.parse(row.evaluationDate))) || (row.confidenceInterval !== null && !fraction(row.confidenceInterval))) {
    throw Error('Invalid selected Kaggle '+spec.label+' source for ' + offer.name);
  }
  return {status: 'legacy', measurementKind: 'observed', lifecycle: 'legacy', implementation: 'Kaggle Benchmarks',
    metricVersion: spec === lcr ? '1.1' : 'Kaggle task v' + row.taskVersion, sourceUrl: 'https://www.kaggle.com' + spec.taskPath,
    ...(row.configSlug ? {configSlug:row.configSlug,configName:row.configName} : {}),
    taskSlug: row.taskSlug, taskVersion: row.taskVersion, modelVersionSlug: row.modelSlug, modelVersionName: row.modelName,
    rawValue: row.value, rawScale: [0, 1], normalization: 'linear', confidenceInterval: row.confidenceInterval,
    effort: target ?? null, declaredEffort: row.declaredEffort, effortBasis: row.declaredEffort ? 'declared' : target ? 'assumed-route-maximum' : 'fixed-route',
    evaluatedAt: row.evaluationDate, capturedAt: board.capturedAt};
}

export const parseKaggleSciCode = (payload,time) => parseLeaderboard(payload,time,sciCode);
export const parseKaggleLcr = (payload,time) => parseLeaderboard(payload,time,lcr);
export const collectKaggleSciCode = time => collectBoard(time,sciCode);
export const collectKaggleLcr = time => collectBoard(time,lcr);
export const selectKaggleSciCode = (offer,board,id) => selectMeasurement(offer,board,id,sciCode);
export const selectKaggleLcr = (offer,board,id) => selectMeasurement(offer,board,id,lcr);
