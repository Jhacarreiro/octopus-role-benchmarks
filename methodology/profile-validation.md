# Profile estimates, 14 December 2026

Run `node scripts/validate-profile-estimates.mjs data/2026-12-14.json` with network access. The snapshot fixes the 17 complete production references. The script fetches live Artificial Analysis directories, so subsequent results may differ. The measurements below are from 14 December. Historical models and alternate reasoning settings are validation targets only. They never add candidates or peers.

Join by model UUID and check slug consistency. Mask the target component, require two other measured weighted components and select the three nearest references by mean absolute distance. Compare excluding the identity, the whole release or the entire vendor. The release test averages absolute errors within each release first, giving every release equal weight. The other tests weight each identity equally. All pairs show mean absolute error in points, minimum → median.

## Full directories

| Component | Measured | Usable | Identity excluded | Releases | Release excluded | Vendor excluded |
|---|---:|---:|---:|---:|---:|---:|
| Briefcase |323|316|9.911 → 17.921|192|11.225 → 23.302|10.928 → 18.133|
| GDP PDF All Pass |317|317|5.341 → 6.705|193|4.489 → 8.117|5.662 → 7.059|
| LCR |597|248|11.800 → 12.414|160|15.652 → 16.544|11.910 → 12.357|
| HLE Diamond |229|229|7.047 → 7.000|134|5.581 → 7.598|8.532 → 7.842|
| Automation |317|316|10.416 → 19.416|192|9.972 → 25.366|11.731 → 20.735|
| Omniscience |203|203|6.580 → 7.418|111|7.348 → 8.962|6.802 → 7.776|
| Terminal Bench |289|289|6.650 → 8.381|180|4.893 → 7.923|6.877 → 10.617|
| SciCode |253|246|6.297 → 6.145|158|6.905 → 7.552|6.504 → 6.911|
| Security review percentile |46|45|23.432 → 17.920|36|20.219 → 17.477|25.845 → 21.501|

## Active AA identities

Use AA feature identities for this validation, including models measured by a secondary security source. The security sample has the 40 AA directory configurations and six additional reviewed results with AA feature identities. One of the 46 lacks two shared features. Of the 26 distinct active review measurements, 22 have AA feature identities. The remaining four enter coverage and scoring only. The previous snapshot-based analysis also included Kaggle fallbacks for LCR and SciCode. The samples overlap.

| Component | Identities | Identity excluded | Vendor excluded | Profile rule |
|---|---:|---:|---:|---|
| Briefcase |43|8.670 → 7.828|9.927 → 8.206|median|
| GDP PDF All Pass |43|5.158 → 4.102|5.567 → 4.544|median|
| LCR |31|3.634 → 2.957|3.839 → 2.968|median|
| HLE Diamond |40|10.135 → 7.390|11.540 → 8.192|median|
| Automation |43|10.125 → 12.710|10.528 → 13.413|minimum|
| Omniscience |36|5.479 → 6.120|5.201 → 6.266|median|
| Terminal Bench |39|10.710 → 10.477|10.813 → 11.914|minimum|
| SciCode |31|6.550 → 4.463|6.373 → 4.492|median|
| Security review percentile |22|19.385 → 16.975|17.558 → 19.939|minimum|

## Security Reviewer

Run `node scripts/validate-review-sources.mjs data/2026-12-14.json` offline to reproduce the source counts and matched comparisons. The [coverage table](https://benchmark.gallivanter.biz/methodology.html#coverage) counts each eligible catalogue offer once. On 14 December the eight roles have 264/592 fully measured scores (44.6%). The mean observed contribution is 56.4% when also counting observed parts of mixed scores.

### Source selection

Use one published result per offer. First look for the exact release and reasoning setting in [DeepsecBench-AA](https://artificialanalysis.ai/evaluations/deepsecbench-aa). Next use reviewed matches in [Vercel DeepsecBench](https://vercel.com/ai-gateway/leaderboards/deepsecbench). For the two remaining verified matches use the [CWE-bench v2](https://cwe-bench.com/) combined public and held-out leaderboard. AA and Vercel report F2 in different environments. CWE-bench also requires repair and reports Pass@1 on 250 tasks. Raw values stay in the published units in `benchmarkProvenance.securityReview`. The table below expresses all original results on a 0–100 scale.

The first source covers 22 offers, the second adds six and the third adds two. This yields **30/74 (40.54%)**, up from 18/74. The other 44 use labeled estimates. The 30 offers represent 26 distinct measured configurations. Faster serving routes can share the same model measurement. No separate performance evaluation of those speeds is implied. The narrower AA identity column counts only offers with an AA feature profile and collapses aliases.

| Newly measured offer | Effort | Source | F2 or Pass@1 | Review percentile |
|---|---|---|---:|---:|
| DeepSeek V4.1 Flash Ultrafast | max | DeepsecBench-AA | 24.93 | 31.82 |
| MiMo V2.6 Pro | high | DeepsecBench-AA | 26.24 | 53.35 |
| MiMo V2.6 Pro UltraSpeed | high | DeepsecBench-AA | 26.24 | 53.35 |
| Tencent Hy4 | high | DeepsecBench-AA | 25.59 | 40.91 |
| Claude Sonnet 5 | max | Vercel | 14.94 | 18.22 |
| Claude Sonnet 5.5 | max | Vercel | 37.50 | 79.58 |
| Gemini 4 Carbon | high | Vercel | 35.19 | 72.73 |
| GLM-5.4 | max | Vercel | 22.31 | 34.86 |
| Grok 4.6 | xhigh | Vercel | 16.10 | 19.53 |
| Qwen 3.8 Max | xhigh | Vercel | 16.41 | 19.88 |
| Gemini 4 Argon | high | CWE-bench v2 | 65.00 | 66.37 |
| Tencent Hy4 Preview | high | CWE-bench v2 | 47.30 | 32.50 |

- [Tencent](https://cloud.tencent.com/document/product/1823/131208) documents high as the sole enabled Hy4 setting. [Xiaomi](https://mimo.mi.com/docs/en-US/api/chat/responses-post) maps enabled efforts to a single thinking mode. Both [MiMo Pro](https://commandcode.ai/models/mimo-v2-6-pro) and [UltraSpeed](https://commandcode.ai/models/mimo-v2-6-pro-ultraspeed) offer off or high. The [AA directory](https://artificialanalysis.ai/api/evaluations/deepsecbench-aa/models) reports 543,927 reasoning tokens for Hy4 and 408,145 for MiMo. Require positive reasoning tokens and matching release and UUID. An unspecified setting alone never qualifies.
- The [Command Code announcement](https://x.com/CommandCodeAI/status/2118824521314783243) and [weekly recap](https://www.linkedin.com/posts/commandcodeai_last-week-in-command-code-a-quick-recap-activity-7525584532977111040-J52k) identify [Ultrafast](https://commandcode.ai/models/deepseek-v4-1-flash-ultrafast) as release 1017. Its maximum effort matches the AA measurement. No other benchmark fields are inferred from that announcement.
- [Qwen 3.8 Max](https://vercel.com/ai-gateway/models/alibaba/qwen3.8-max) matches the [original route](https://commandcode.ai/models/qwen3-8-max). The 0902, Prime and open-weight variants stay separate. The [Hy4 Preview](https://huggingface.co/tencent/Hy4-preview) score uses the explicit Preview row. CWE-bench specifies high effort. We exclude MiniMax M3.1 Flash because its individual max label conflicts with that setting. We also exclude unverified defaults and effort mismatches, including Inkling.

### Normalization and limits

AA explicitly cautions against comparing its F2 directly with Vercel's. An earlier attempt to predict AA F2 from Vercel worsened the vendor holdout error from 5.000 to 8.988 points on 11 shared configurations. We use within-source percentiles instead. Every measured percentile requires the target's own published result. No score is predicted for an unreported protocol.

The [reference list](../scripts/lib/security-review.mjs) fixes configurations measured at the same effort by at least two sources. Each source uses its own scores exclusively. AA has 15 reference settings over 11 releases, Vercel 16 over 11, and CWE-bench 9 over 9. Divide 100 equally among releases, then divide each release's weight equally among its settings. At each distinct reference value, add the weight below it and half the weight tied with it. Linearly interpolate between those points, with endpoints (0, 0) and (100, 100). This preserves the ordering below the lowest reference and avoids giving extra votes to releases with many effort variants. The score is a relative position, not a probability of success.

For each matched configuration, withhold the entire release from the reference distribution on each side before comparing its percentiles. Correlations use the observed scores. Gaps are mean absolute differences in percentile points.

| Source pair | Settings | Releases | Spearman | Held-out gap |
|---|---:|---:|---:|---:|
| AA / Vercel | 11 | 9 | 0.873 | 12.811 |
| AA / CWE-bench | 4 | 4 | 0.800 | 14.354 |
| Vercel / CWE-bench | 5 | 5 | 0.500 | 20.442 |

These small samples and different evaluation environments limit cross-source precision. No configuration spans all three. Prefer the review-specific sources. Show the original score and protocol alongside each measured percentile. Treat close ranks from different sources cautiously.

On the new scale, the three-peer median lowers error in the wider directory. On active identities it helps with identity exclusion but loses with vendor exclusion. Retain the existing minimum for missing security inputs pending stronger active evidence. Neither estimator contributes to direct coverage.

## Other profile inputs and uncertainty

For other inputs we retain the rules selected on active models, the population used in lineups. The wider results limit generalization. In particular, the minimum performs better for Briefcase, GDP PDF All Pass and LCR across the full directory. SciCode has mixed results. With the new reference pool, both active Omniscience holdouts now favor the minimum. Flag this for a separate review of the weighted inputs. This security change keeps the existing weighted-input rules. Reassess before expanding the eligible population. This is a policy review, not an automatic rule switch.

With two peers keep the minimum throughout. Reviewed recipes and whole-role diagnostics keep their specific methods. The sample informed the choice of rule. It cannot establish future accuracy or performance for models missing several inputs.

HLE Diamond replaces text-only HLE at unchanged weights (Architect 10%, Implementer 15%, Researcher 20%). Measured coverage increases from 37 to 42 of 74 eligible offers. Legacy HLE may support evidence checks or matching when fewer than two weighted observations exist. It never counts as a Diamond measurement. Only Haiku 4.5 needs this matching fallback in the active sample.

Ranking uses point estimates. Estimated weight is the sum of missing input weights. Downside is the distance from the point estimate to the heuristic lower bound. For profile estimates, that bound uses the lowest peer value less the margin, clipped at zero, with measured terms preserved. Applied penalty is zero. Portfolio Intelligence eligibility retains its own policy.
