export const bugHuntUrl = "https://bughunt.productcompass.pm/data/benchmark.json";
export const bugHuntPageUrl = "https://bughunt.productcompass.pm/";
export const codeReviewBenchUrl = "https://codereviewbench.com/api/leaderboard.json";
export const codeReviewBenchPageUrl = "https://codereviewbench.com/leaderboard";

const percent = (value) => Number.isFinite(value) && value >= 0 && value <= 100;
const EFFORT_ORDER = { max: 5, xhigh: 4, high: 3, medium: 2, low: 1, minimal: 0, off: -1, default: 0, none: -1 };

function effortRank(value) {
  const key = String(value ?? "").toLowerCase().trim();
  return Object.hasOwn(EFFORT_ORDER, key) ? EFFORT_ORDER[key] : 0;
}

export function parseBugHunt(data) {
  const plantedTotal = Number(data?.meta?.planted_total);
  const updated = String(data?.meta?.updated ?? "").trim();
  if (!Number.isFinite(plantedTotal) || plantedTotal <= 0 || !Array.isArray(data?.runs) || !data.runs.length) {
    throw Error("Invalid Bug Hunt Bench payload");
  }
  const rows = [];
  for (const run of data.runs) {
    if (run?.superseded) continue;
    const model = String(run?.model ?? "").trim();
    const harness = String(run?.harness ?? "").trim();
    const effort = String(run?.effort ?? "default").trim();
    const fixed = Number(run?.fixed);
    const nRuns = Number(run?.n_runs ?? 1);
    const fp = Number(run?.false_positive_fixes ?? 0);
    if (!model || !harness || !Number.isFinite(fixed) || fixed < 0 || fixed > plantedTotal || !Number.isInteger(nRuns) || nRuns < 1) {
      throw Error("Invalid Bug Hunt Bench row for " + (model || "unknown"));
    }
    rows.push({
      id: String(run?.id ?? model).trim(),
      model,
      vendor: String(run?.vendor ?? "").trim(),
      effort,
      harness,
      fixed,
      score: Math.round(((fixed / plantedTotal) * 100) * 1e6) / 1e6,
      nRuns,
      falsePositiveFixes: Number.isFinite(fp) ? fp : 0,
      date: String(run?.date ?? updated).trim(),
    });
  }
  if (!rows.length) throw Error("No active Bug Hunt Bench rows");
  return { updated, plantedTotal, rows };
}

export function parseCodeReviewBench(data) {
  const confirmedBugs = Number(data?.measuredOn?.confirmedBugs);
  const generatedAt = String(data?.generatedAt ?? "").trim();
  if (!Number.isFinite(confirmedBugs) || confirmedBugs <= 0 || !Array.isArray(data?.models) || !data.models.length) {
    throw Error("Invalid CodeReviewBench payload");
  }
  const rows = [];
  for (const row of data.models) {
    const mode = String(row?.mode ?? "").trim();
    if (mode !== "balanced") continue;
    const id = String(row?.id ?? "").trim();
    const name = String(row?.name ?? "").trim();
    const f2 = Number(row?.f2);
    const recall = Number(row?.recall);
    const precision = Number(row?.precision);
    const bugsFound = Number(row?.bugsFound);
    if (!id || !name || !percent(f2) || !percent(recall) || !percent(precision) || !Number.isFinite(bugsFound)) {
      throw Error("Invalid CodeReviewBench row for " + (name || id || "unknown"));
    }
    const expectedF2 = recall && precision ? (5 * precision * recall) / (4 * precision + recall) : 0;
    if (Math.abs(f2 - expectedF2) > 0.25) {
      throw Error("Inconsistent CodeReviewBench F2 for " + name);
    }
    rows.push({
      id,
      name,
      provider: String(row?.provider ?? "").trim(),
      mode,
      score: f2,
      recall,
      precision,
      bugsFound,
      bugsTotal: Number(row?.bugsTotal ?? confirmedBugs),
      url: String(row?.url ?? codeReviewBenchPageUrl).trim(),
      runAt: String(row?.runAt ?? generatedAt).trim(),
      harness: "Kodus balanced",
    });
  }
  if (!rows.length) throw Error("No balanced CodeReviewBench rows");
  return { generatedAt, confirmedBugs, rows };
}

export function indexCodeReviewBoard(board, source) {
  if (!Number.isFinite(Date.parse(board?.capturedAt)) || !Array.isArray(board.rows) || !board.rows.length) {
    throw Error("Missing " + source + " code review board");
  }
  if (source === "bughunt") {
    if (!Number.isFinite(board.plantedTotal) || board.plantedTotal <= 0) {
      throw Error("Missing Bug Hunt Bench plantedTotal");
    }
    const best = new Map();
    const tuple = (r) => [effortRank(r.effort), r.nRuns >= 2 ? 1 : 0, r.nRuns, r.fixed];
    const isBetter = (a, b) => {
      const ta = tuple(a), tb = tuple(b);
      for (let i = 0; i < ta.length; i++) if (ta[i] !== tb[i]) return ta[i] > tb[i];
      return false;
    };
    for (const row of board.rows) {
      if (!row?.model || !percent(row.score)) throw Error("Invalid Bug Hunt Bench indexed row");
      const prev = best.get(row.model);
      if (!prev || isBetter(row, prev)) best.set(row.model, row);
    }
    return best;
  }
  if (source === "codereviewbench") {
    const rows = new Map();
    for (const row of board.rows) {
      if (!row?.name || !percent(row.score) || rows.has(row.name)) {
        throw Error("Invalid or duplicate CodeReviewBench row for " + row?.name);
      }
      rows.set(row.name, row);
    }
    return rows;
  }
  throw Error("Unknown code review board source: " + source);
}

async function readJsonBoard(request, url, parse) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await request(url, { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw Error("HTTP " + response.status);
      const data = parse(await response.json());
      return { ...data, capturedAt: new Date().toISOString() };
    } catch (error) {
      if (attempt) throw Error("Code review board " + url + " unavailable: " + error.message);
    }
  }
}

export async function collectCodeReviewBoards(request = fetch) {
  const [bughunt, codereviewbench] = await Promise.all([
    readJsonBoard(request, bugHuntUrl, parseBugHunt),
    readJsonBoard(request, codeReviewBenchUrl, parseCodeReviewBench),
  ]);
  indexCodeReviewBoard(bughunt, "bughunt");
  indexCodeReviewBoard(codereviewbench, "codereviewbench");
  return { bughunt, codereviewbench };
}
