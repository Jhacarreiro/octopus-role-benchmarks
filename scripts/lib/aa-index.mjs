// Current AA pages declare their composite and publish its inputs on each model/effort.
const components = new Map([
  ['AA-Briefcase v1.1', ['aa-briefcase', 'briefcaseElo', 0, 10000]],
  ['AutomationBench-AA', ['automationbench-aa', 'automationBenchPartialScore', 0, 1]],
  ['GDP.pdf', ['gdp-pdf', 'gdpPdfAllPass', 0, 1]],
  ['FrontierCode-AA 2.0', ['frontiercode-2-0', 'frontierCode20', 0, 1]],
  ['Terminal-Bench-Science 0.1', ['terminal-bench-science', 'terminalBenchScience', 0, 1]],
  ['CritPt v2 (Hard Subset)', ['critpt-v2-hard', 'critptAgenticHard', 0, 1]],
  ['AA-Omniscience v1.1', ['omniscience', 'omniscience', -100, 100]],
  ['HLE-Diamond', ['hle-diamond', 'hleDiamond', 0, 1]],
]);

export function compatibleIndexFamily(version) {
  return typeof version === 'string' && /^5\.(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*))?$/.test(version);
}

const historicalRevision = version => version === '5.0' || version === '5.0.1';
const historicalSlugs = [...components.values()].map(([slug]) => slug).concat('terminalbench-4-0');

export function declaredSuite(description, version) {
  if (!compatibleIndexFamily(version) || typeof description !== 'string') return null;
  const match = /^Artificial Analysis Intelligence Index v(\S+) incorporates (\d+) evaluations:\s*(.+?)[.]?$/.exec(description);
  if (!match || match[1] !== version) return null;
  const names = match[3].split(/,\s*/).map(name => name.replace(/^and\s+/, '').trim());
  if (Number(match[2]) !== names.length || names.length !== components.size + 1) return null;
  const suite = [];
  let terminalCount = 0;
  for (const name of names) {
    const terminal = /^Terminal-Bench 4\.(0|[1-9]\d*)$/.exec(name);
    if (terminal) {
      terminalCount++;
      suite.push(['terminalbench-4-' + terminal[1], 'terminalBench4' + terminal[1], 0, 1]);
    } else {
      const component = components.get(name);
      if (!component) return null;
      suite.push(component);
    }
  }
  if (terminalCount !== 1 || new Set(suite.map(([slug]) => slug)).size !== suite.length) return null;
  return suite.sort(([a], [b]) => a.localeCompare(b));
}

export function intelligenceEvidence(source) {
  const version = source.intelligenceIndexVersion;
  if (!Number.isFinite(source.intelligenceIndex) || !compatibleIndexFamily(version) ||
      (source.intelligenceIndexIsEstimated != null && source.intelligenceIndexIsEstimated !== false)) return null;
  const description = source.intelligenceIndexDescription;
  const suite = declaredSuite(description, version);
  // Only previously validated source formats may omit the component declaration.
  const legacy = description == null && historicalRevision(version);
  if (!suite && !legacy) return null;
  if (legacy && source.intelligenceIndexIsEstimated === false) return 'explicit-source-observed-flag';
  if (source.intelligenceIndexRevisionSource !== 'explicit-page-title') return null;
  const evaluations = source.intelligenceIndexEvaluations;
  const expected = suite ? suite.map(([slug]) => slug) : historicalSlugs;
  if (!Array.isArray(evaluations) || evaluations.length !== expected.length) return null;
  const bySlug = new Map(evaluations.map(e => [e?.slug, e]));
  if (!expected.every(slug => Number.isFinite(bySlug.get(slug)?.score))) return null;
  if (suite && !suite.every(([slug, field, min, max]) => {
    const value = bySlug.get(slug);
    return value.sourceField == null || (value.sourceField === field && value.score >= min && value.score <= max);
  })) return null;
  return 'versioned-source-complete-suite';
}
