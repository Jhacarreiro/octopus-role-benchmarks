import { reviewPercentile } from "./security-review.mjs";
import { bugHuntPageUrl, codeReviewBenchPageUrl, indexCodeReviewBoard } from "./code-review-boards.mjs";

export const codeReviewVersion = "matched-release-percentile-v1";

const sources = {
  bughunt: { url: bugHuntPageUrl, label: "Bug Hunt Bench", metric: "fixed / planted bugs" },
  codereviewbench: { url: codeReviewBenchPageUrl, label: "CodeReviewBench (Kodus)", metric: "balanced F2" },
};

function normName(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/\s*\(ex-[^)]+\)\s*/g, " ")
    .replace(/\b1\.0\b/g, "")
    .replace(/^(?:anthropic|openai|google|amazon|meta|deepseek|moonshot|zai|z\.ai|alibaba|xai|xiaomi|minimax)\s+/g, "")
    .replace(/^claude\s+/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

// Serving variants whose benchmark identity is not directly proven on external
// code review boards stay on profile/recipe completion instead of inheriting a
// different serving route measurement.
const UNPROVEN_VARIANT = /\b(?:fast|ultrafast|ultraspeed|highspeed|contributor|vision|prime|omni)\b/i;
const DIFFERENT_MODALITY = /\b(?:vision|omni)\b/i;

// Explicit release-name bindings for offers whose catalog label differs from
// published leaderboard names.
const EXPLICIT_NAMES = new Map([
  ["DeepSeek V4.1 Flash (latest)", []],
  ["DeepSeek V4 Pro (latest)", ["DeepSeek V4-Pro", "DeepSeek V4 Pro"]],
  ["DeepSeek V4 Flash (latest)", ["DeepSeek V4-Flash", "DeepSeek V4 Flash"]],
  ["Muse Wonder", ["Muse Wonder Full 1.0", "Muse Wonder 1.0"]],
  ["Ergo 1.0", ["Ergo 1.0", "Amazon Ergo 1.0"]],
  ["Qwen 3.8 Max", ["Qwen3.8-Max", "Qwen3.8 Max"]],
  ["Qwen 3.8 Flash", ["Qwen3.8-Flash", "Qwen3.8 Flash"]],
  ["Qwen 3.8 27B", ["Qwen3.8-27B", "Qwen3.8 27B"]],
  ["MiMo V2.6 Pro", ["MiMo-V2.6-Pro", "MiMo V2.6 Pro"]],
  ["MiMo V2.6 Flash", ["MiMo-V2.6-Flash", "MiMo V2.6 Flash"]],
]);

export function prepareCodeReview(boards) {
  const bh = indexCodeReviewBoard(boards?.bughunt, "bughunt");
  const crb = indexCodeReviewBoard(boards?.codereviewbench, "codereviewbench");

  const bhByNorm = new Map();
  for (const row of bh.values()) bhByNorm.set(normName(row.model), row);
  const crbByNorm = new Map();
  for (const row of crb.values()) crbByNorm.set(normName(row.name), row);

  const panels = { bughunt: new Map(), codereviewbench: new Map() };
  const pairs = [];
  for (const [key, crbRow] of crbByNorm) {
    const bhRow = bhByNorm.get(key);
    if (!bhRow) continue;
    panels.bughunt.set(key, [bhRow.score]);
    panels.codereviewbench.set(key, [crbRow.score]);
    pairs.push({ id: key, bughunt: bhRow.model, codereviewbench: crbRow.name, x: bhRow.score, y: crbRow.score });
  }
  if (pairs.length < 8) {
    throw Error("Insufficient shared code review reference pairs: " + pairs.length);
  }

  function latestNumberedDeepSeek(board, getDate, getRowName) {
    const capturedMs = Date.parse(board?.capturedAt);
    let best = null;
    for (const row of board?.rows ?? []) {
      const name = getRowName(row);
      if (!/^DeepSeek V4\.1 Flash \d{4}$/i.test(name)) continue;
      const ms = Date.parse(getDate(row));
      if (!Number.isFinite(ms) || capturedMs - ms < 86400000) continue;
      if (!best || ms > best.ms) best = { ms, row };
    }
    return best?.row ?? null;
  }

  const latestDeepSeekBySource = {
    bughunt: latestNumberedDeepSeek(boards?.bughunt, (r) => r.date, (r) => r.model),
    codereviewbench: latestNumberedDeepSeek(boards?.codereviewbench, (r) => r.runAt, (r) => r.name),
  };

  function lookupBoard(boardByNorm, offer, source) {
    if (DIFFERENT_MODALITY.test(offer.name)) return null;
    if (UNPROVEN_VARIANT.test(offer.name) && !offer.aaModel) return null;
    const isRollingDeepSeek =
      /^DeepSeek V4\.1 Flash(?:\s+(?:Fast|Ultrafast))?\s*(?:\(latest\))?$/i.test(offer.name) ||
      (offer.mapping?.latestCatalogResolved && offer.aaModel?.release === "deepseek-v4-1-flash");
    if (isRollingDeepSeek && latestDeepSeekBySource[source]) {
      return latestDeepSeekBySource[source];
    }
    // Prefer dated AA release match when latest catalog alias resolved to a dated release
    const candidates = [];
    const aaRelease = offer.aaModel?.release || offer.mapping?.slug || "";
    let dateTag = aaRelease.match(/deepseek-v4-1-flash-(\d{4})$/i)?.[1];
    if (!dateTag && aaRelease === "deepseek-v4-1-flash" && /^\d{4}-\d{2}-\d{2}$/.test(offer.mapping?.releaseDate ?? "")) {
      dateTag = offer.mapping.releaseDate.slice(5).replace("-", "");
    }
    if (dateTag) {
      candidates.push("DeepSeek V4.1 Flash " + dateTag);
      if (dateTag === "1017") candidates.push("DeepSeek V4.1 Flash");
    }
    const explicit = EXPLICIT_NAMES.get(offer.name);
    if (explicit) candidates.push(...explicit);
    if (offer.aaModel?.release) {
      candidates.push(offer.aaModel.release.replace(/-/g, " "));
    }
    candidates.push(offer.name);
    if (offer.rawName && offer.rawName !== offer.name) candidates.push(offer.rawName);
    for (const name of candidates) {
      const row = boardByNorm.get(normName(name));
      if (row) return row;
    }
    return null;
  }

  function componentEvidence(source, row) {
    const meta = sources[source];
    const capture = boards[source];
    const percentile = reviewPercentile(row.score, panels[source]);
    return {
      source,
      implementation: meta.label,
      sourceUrl: source === "codereviewbench" ? row.url || meta.url : meta.url,
      sourceField: meta.metric,
      publishedId: source === "bughunt" ? row.model : row.id,
      rawValue: source === "bughunt" ? row.fixed : row.score,
      rawScale: source === "bughunt" ? [0, capture.plantedTotal] : [0, 100],
      percentile,
      effort: source === "bughunt" ? row.effort : "vendor-default",
      harness: row.harness,
      ...(source === "bughunt" ? { runs: row.nRuns, falsePositiveFixes: row.falsePositiveFixes } : { recall: row.recall, precision: row.precision, bugsFound: row.bugsFound, bugsTotal: row.bugsTotal }),
      capturedAt: capture.capturedAt,
    };
  }

  function select(m) {
    const bhRow = lookupBoard(bhByNorm, m, "bughunt");
    const crbRow = lookupBoard(crbByNorm, m, "codereviewbench");
    if (!bhRow && !crbRow) return null;

    if (bhRow && crbRow) {
      const cBh = componentEvidence("bughunt", bhRow);
      const cCrb = componentEvidence("codereviewbench", crbRow);
      const score = Math.round(((cBh.percentile + cCrb.percentile) / 2) * 1e6) / 1e6;
      const record = {
        status: "observed",
        measurementKind: "observed",
        metricVersion: codeReviewVersion,
        implementation: "Bug Hunt Bench + CodeReviewBench",
        source: "combined",
        sourceUrl: bugHuntPageUrl,
        sourceField: "matched-release percentile mean (Bug Hunt + CodeReviewBench)",
        rawValue: score,
        rawScale: [0, 100],
        normalization: codeReviewVersion,
        referenceReleases: panels.bughunt.size,
        publishedId: cBh.publishedId + " + " + cCrb.publishedId,
        effort: cBh.effort,
        harness: cBh.harness + " / " + cCrb.harness,
        capturedAt: boards.bughunt.capturedAt,
        components: [cBh, cCrb],
        identitySources: [cBh.sourceUrl, cCrb.sourceUrl],
      };
      return { score, record };
    }

    const source = bhRow ? "bughunt" : "codereviewbench";
    const comp = componentEvidence(source, bhRow ?? crbRow);
    const record = {
      status: "observed",
      measurementKind: "observed",
      metricVersion: codeReviewVersion,
      implementation: comp.implementation,
      source,
      sourceUrl: comp.sourceUrl,
      sourceField: comp.sourceField,
      rawValue: comp.rawValue,
      rawScale: comp.rawScale,
      normalization: codeReviewVersion,
      referenceReleases: panels[source].size,
      publishedId: comp.publishedId,
      effort: comp.effort,
      harness: comp.harness,
      ...(source === "bughunt" ? { runs: comp.runs, falsePositiveFixes: comp.falsePositiveFixes } : { recall: comp.recall, precision: comp.precision }),
      capturedAt: comp.capturedAt,
    };
    return { score: comp.percentile, record };
  }

  return { select, panels, pairs };
}
