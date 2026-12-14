# Profile estimates, 14 December 2026

Run `node scripts/validate-profile-estimates.mjs data/2026-12-14.json` with network access. The snapshot fixes the 14 complete production references. The script fetches live Artificial Analysis directories, so subsequent results may differ. The measurements below are from 14 December. Historical models and alternate reasoning settings are validation targets only. They never add candidates or peers.

Join by model UUID and check slug consistency. Mask the target component, require two other measured weighted components and select the three nearest references by mean absolute distance. Compare excluding the identity, the whole release or the entire vendor. The release test averages absolute errors within each release first, giving every release equal weight. The other tests weight each identity equally. All pairs show mean absolute error in points, minimum → median.

## Full AA directories

| Component | Measured | Usable | Identity excluded | Releases | Release excluded | Vendor excluded |
|---|---:|---:|---:|---:|---:|---:|
| Briefcase |323|316|9.791 → 16.574|192|11.087 → 21.498|10.779 → 16.846|
| GDP PDF All Pass |317|317|5.252 → 6.642|193|4.483 → 8.090|5.656 → 6.987|
| LCR |597|248|11.929 → 12.477|160|15.746 → 16.584|11.910 → 12.517|
| HLE Diamond |229|229|7.331 → 7.211|134|5.861 → 7.758|9.339 → 7.729|
| Automation |317|316|10.911 → 19.413|192|10.416 → 25.390|11.998 → 20.909|
| Omniscience |203|203|6.589 → 6.794|111|7.408 → 8.267|7.454 → 7.340|
| Terminal Bench |289|289|6.842 → 8.270|180|5.029 → 7.858|7.252 → 10.561|
| SciCode |253|246|6.425 → 6.110|158|7.015 → 7.567|6.516 → 7.032|
| DeepsecBench-AA |40|39|10.922 → 9.560|30|7.881 → 8.121|11.783 → 11.530|

## Active AA identities

This subset uses AA directory measurements only. The previous snapshot-based analysis also included Kaggle fallbacks for LCR and SciCode. The two samples overlap and should never be added together.

| Component | Identities | Identity excluded | Vendor excluded | Profile rule |
|---|---:|---:|---:|---|
| Briefcase |43|8.076 → 7.506|9.178 → 7.652|median|
| GDP PDF All Pass |43|5.205 → 4.595|5.456 → 4.851|median|
| LCR |31|4.000 → 2.935|3.763 → 3.183|median|
| HLE Diamond |40|11.075 → 7.790|12.415 → 8.215|median|
| Automation |43|10.964 → 12.851|11.343 → 13.922|minimum|
| Omniscience |36|5.663 → 5.351|6.269 → 6.378|median|
| Terminal Bench |39|10.295 → 10.231|10.321 → 11.746|minimum|
| SciCode |31|6.553 → 4.254|6.231 → 4.697|median|
| DeepsecBench-AA |16|7.761 → 9.112|9.215 → 10.967|minimum|

## Security Reviewer

Use [DeepsecBench-AA](https://artificialanalysis.ai/evaluations/deepsecbench-aa) median F2 × 100 for direct scores. Match the AA UUID, slug, release and reasoning setting. The published median across runs is distinct from the rule for estimating a missing result from three peers.

The minimum has lower error for both active holdouts and the release-balanced comparison. The median performs better across the wider directory when holding out individual identities or vendors. We use the minimum for this role on the active population. With only 16 measured active identities, revisit the rule as the sample grows. The previous Cyber Index calibration applies only to older snapshots.

The [original Vercel leaderboard](https://vercel.com/ai-gateway/leaderboards/deepsecbench) uses a different evaluation environment. We checked 11 overlapping configurations at matching published effort levels, seven of them active. For each held-out group we predicted AA points using the raw Vercel value, an offset fitted to the median residual, or a least-squares line fitted to the remaining groups. These are configuration-level mean absolute errors.

| Sample | Group excluded | Raw | Offset | Linear |
|---|---|---:|---:|---:|
| All 11 | release | 5.000 | 5.157 | 5.006 |
| All 11 | vendor | 5.000 | 5.271 | 8.988 |
| Active 7 | release | 5.941 | 7.091 | 4.629 |
| Active 7 | vendor | 5.941 | 7.842 | 5.127 |

The improvement on seven configurations does not hold across the larger sample. We leave the Vercel results out of both scoring and coverage. The 14 December collection has 18 measured Security Reviewer offers out of 74, compared with 17 for Cyber Index. Claude Opus 5 is the additional measured offer. Across all eight roles, 252/592 scores are fully measured (42.6%). The mean observed contribution is 54.4% when also counting observed parts of mixed scores. Each eligible offer has equal weight in each role.

## Other profile inputs and uncertainty

For other inputs we retain the rules selected on active models, the population used in lineups. The wider results limit generalization. In particular, the minimum performs better for Briefcase, GDP PDF All Pass and LCR across the full directory. Omniscience and SciCode have mixed results. The active Omniscience vendor holdout now slightly favors the minimum while the identity holdout still favors the median. Reassess before expanding the eligible population. This is a policy review, not an automatic rule switch.

With two peers keep the minimum throughout. Reviewed recipes and whole-role diagnostics keep their specific methods. The sample informed the choice of rule. It cannot establish future accuracy or performance for models missing several inputs.

HLE Diamond replaces text-only HLE at unchanged weights (Architect 10%, Implementer 15%, Researcher 20%). Measured coverage increases from 37 to 42 of 74 eligible offers. Legacy HLE may support evidence checks or matching when fewer than two weighted observations exist. It never counts as a Diamond measurement. Only Haiku 4.5 needs this matching fallback in the active sample.

Ranking uses point estimates. Estimated weight is the sum of missing input weights. Downside is the distance from the point estimate to the heuristic lower bound. For profile estimates, that bound uses the lowest peer value less the margin, clipped at zero, with measured terms preserved. Applied penalty is zero. Portfolio Intelligence eligibility retains its own policy.
