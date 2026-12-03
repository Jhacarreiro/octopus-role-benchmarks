// Public Kaggle Benchmarks observations for the same SciCode task family as AA.
export const kaggleBoard = 'https://www.kaggle.com/benchmarks/open-benchmarks/scicode';
const taskPath = '/benchmarks/open-benchmarks/scicode-subproblem-with-background';
const api = 'https://api.kaggle.com/v1/benchmarks.BenchmarksApiService/GetBenchmarkLeaderboard';
const taskPattern = /^\/benchmarks\/open-benchmarks\/scicode-subproblem-with-background\/versions\/[1-9]\d*$/;
const effortSuffix = /(?:[\s_-]+|\s*\()(off|minimal|low|medium|high|xhigh|max|default)\)?$/i;
const identity = name => name.toLowerCase().replace(/[\s._-]+/g, '-').trim();
const splitEffort = name => {
  const match = name.match(effortSuffix);
  return {name: match ? name.slice(0, match.index) : name, effort: match?.[1].toLowerCase()};
};
const fraction = n => Number.isFinite(n) && n >= 0 && n <= 1;

export function parseKaggleSciCode(payload, capturedAt) {
  if (!Array.isArray(payload?.rows)) throw Error('Kaggle SciCode leaderboard schema changed');
  const observations = [];
  for (const row of payload.rows) {
    if (row.candidateClass !== 'BENCHMARK_CANDIDATE_CLASS_MODEL_VERSION') continue;
    const tasks = row.taskResults?.filter(t => taskPattern.test(t.benchmarkTaskSlug));
    if (!tasks?.length) continue;
    if (tasks.length !== 1) throw Error('Ambiguous Kaggle SciCode task for ' + row.modelVersionSlug);
    const [task] = tasks;
    if (!task.result?.numericResult) continue;
    const modelSlug = row.modelVersionSlug, modelName = row.modelVersionName ?? null;
    const {value, confidenceInterval = null} = task.result.numericResult;
    const evaluationDate = task.result.evaluationDate ?? null;
    if (typeof modelSlug !== 'string' || !modelSlug || (modelName !== null && typeof modelName !== 'string') ||
        task.displayType !== 'PERCENTAGES' || !Number.isInteger(task.taskVersion) || task.taskVersion < 1 ||
        !fraction(value) || (confidenceInterval !== null && !fraction(confidenceInterval)) || (evaluationDate !== null && !Number.isFinite(Date.parse(evaluationDate)))) {
      throw Error('Invalid Kaggle SciCode observation for ' + modelSlug);
    }
    const declared = [row.reasoningEffort, row.modelVersionReasoningEffort, task.reasoningEffort, task.result.reasoningEffort,
      splitEffort(modelSlug).effort, splitEffort(modelName ?? '').effort]
      .filter(x => x != null).map(x => String(x).toLowerCase()).filter(x => x !== 'default');
    if (new Set(declared).size > 1) throw Error('Conflicting Kaggle effort for ' + modelSlug);
    observations.push({modelSlug, modelName, declaredEffort: declared[0] ?? null, taskSlug: task.benchmarkTaskSlug,
      taskVersion: task.taskVersion, evaluationDate, value, confidenceInterval});
  }
  if (!observations.length || !Number.isFinite(Date.parse(capturedAt))) throw Error('Empty or undated Kaggle SciCode leaderboard');
  return {version: 1, sourceUrl: kaggleBoard, capturedAt, observations};
}

export async function collectKaggleSciCode(capturedAt) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const result = await fetch(api, {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ownerSlug: 'open-benchmarks', benchmarkSlug: 'scicode'}), signal: AbortSignal.timeout(12000)});
      if (!result.ok) throw Error('HTTP ' + result.status);
      return parseKaggleSciCode(await result.json(), capturedAt);
    } catch (error) {
      if (attempt === 2) throw Error('Kaggle SciCode collection failed: ' + error.message);
    }
  }
}

export function selectKaggleSciCode(offer, board, providerId) {
  if (!board || !offer.routeCapabilities || !providerId || offer.mapping?.identityStatus === 'external_verified_noncomparable') return null;
  if (board.version !== 1 || board.sourceUrl !== kaggleBoard || !Array.isArray(board.observations) ||
      !Number.isFinite(Date.parse(board.capturedAt))) throw Error('Invalid Kaggle SciCode capture');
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
  if (!taskPattern.test(row.taskSlug) || !fraction(row.value) || !Number.isInteger(row.taskVersion) || row.taskVersion < 1 ||
      (row.evaluationDate !== null && !Number.isFinite(Date.parse(row.evaluationDate))) || (row.confidenceInterval !== null && !fraction(row.confidenceInterval))) {
    throw Error('Invalid selected Kaggle SciCode source for ' + offer.name);
  }
  return {status: 'legacy', measurementKind: 'observed', lifecycle: 'legacy', implementation: 'Kaggle Benchmarks',
    metricVersion: 'Kaggle task v' + row.taskVersion, sourceUrl: 'https://www.kaggle.com' + taskPath,
    taskSlug: row.taskSlug, taskVersion: row.taskVersion, modelVersionSlug: row.modelSlug, modelVersionName: row.modelName,
    rawValue: row.value, rawScale: [0, 1], normalization: 'linear', confidenceInterval: row.confidenceInterval,
    effort: target ?? null, declaredEffort: row.declaredEffort, effortBasis: row.declaredEffort ? 'declared' : target ? 'assumed-route-maximum' : 'fixed-route',
    evaluatedAt: row.evaluationDate, capturedAt: board.capturedAt};
}
