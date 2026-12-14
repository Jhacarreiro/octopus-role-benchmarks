# Profile estimates, 14 December 2026

Run `node scripts/validate-profile-estimates.mjs data/2026-12-14.json` with network access. The snapshot fixes the 18 complete production references. The script fetches live Artificial Analysis directories, so subsequent results may differ. The measurements below are from 14 December. Historical models and alternate reasoning settings are validation targets only. They never add candidates or peers.

Join by model UUID and check slug consistency. Mask the target component, require two other measured weighted components and select the three nearest references by mean absolute distance. Compare excluding the identity, the whole release or the entire vendor. The release test averages absolute errors within each release first, giving every release equal weight. The other tests weight each identity equally. All pairs show mean absolute error in points, minimum → median.

## Full directories

| Component | Measured | Usable | Identity excluded | Releases | Release excluded | Vendor excluded |
|---|---:|---:|---:|---:|---:|---:|
| Briefcase |323|316|9.914 → 17.940|192|11.251 → 23.352|10.914 → 18.169|
| GDP PDF All Pass |317|317|5.375 → 6.766|193|4.577 → 8.217|5.669 → 7.102|
| LCR |597|248|11.766 → 12.453|160|15.638 → 16.577|11.868 → 12.404|
| HLE Diamond |229|229|7.186 → 6.949|134|5.671 → 7.481|8.686 → 7.751|
| Automation |317|316|10.389 → 19.349|192|9.958 → 25.274|11.533 → 20.656|
| Omniscience |203|203|6.635 → 7.340|111|7.406 → 8.780|6.950 → 7.584|
| Terminal Bench |289|289|6.546 → 8.514|180|4.815 → 7.944|6.933 → 10.674|
| SciCode |253|246|6.345 → 6.261|158|6.923 → 7.617|6.461 → 6.965|
| Security review percentile |46|45|23.781 → 18.766|36|20.640 → 18.422|26.253 → 22.624|

## Active AA identities

Use AA feature identities for this validation, including models measured by a secondary security source. The security sample has the 40 AA directory configurations and six additional reviewed results with AA feature identities. One of the 46 lacks two shared features. Of the 26 distinct active review measurements, 24 have AA feature identities. The remaining two enter coverage and scoring only. The previous snapshot-based analysis also included Kaggle fallbacks for LCR and SciCode. The samples overlap.

| Component | Identities | Identity excluded | Vendor excluded | Profile rule |
|---|---:|---:|---:|---|
| Briefcase |46|8.534 → 7.303|9.651 → 7.715|median|
| GDP PDF All Pass |46|5.361 → 4.270|5.652 → 4.687|median|
| LCR |33|3.687 → 3.323|3.889 → 3.303|median|
| HLE Diamond |43|10.670 → 7.095|11.791 → 8.037|median|
| Automation |46|10.072 → 11.865|10.192 → 12.676|minimum|
| Omniscience |39|5.661 → 6.232|5.473 → 5.855|median|
| Terminal Bench |42|10.089 → 10.510|10.726 → 11.279|minimum|
| SciCode |33|6.459 → 4.708|6.205 → 4.546|median|
| Security review percentile |24|20.961 → 18.085|19.398 → 21.320|minimum|

## Code Reviewer

The same 74 eligible offers went from 29 to **33 fully measured Code Reviewer scores (44.59%)**. The other 41 contain estimates. Counting distinct AA model IDs gives 29 measured configurations, up from 27. Variants with different prices can use one capability measurement. The weights and the eligibility rules are unchanged.

| Offer | Setting | Terminal Bench 4.0 (35%) | SciCode (30%) | AA-LCR (20%) | AA-Omniscience (15%) | Code Reviewer |
|---|---|---:|---:|---:|---:|---:|
| [DeepSeek V4.1 Flash Ultrafast](https://artificialanalysis.ai/models/deepseek-v4-1-flash-1017) | Max | 33.84 | 55.90 | 82.67 | 50.45 | 52.72 |
| [MiMo V2.6 Pro](https://artificialanalysis.ai/models/mimo-v2-6-pro) and [Pro UltraSpeed](https://commandcode.ai/models/mimo-v2-6-pro-ultraspeed) | High | 34.85 | 60.88 | 86.33 | 47.77 | 54.89 |
| [MiMo V2.6 Flash](https://artificialanalysis.ai/models/mimo-v2-6-flash) | High | 22.73 | 51.27 | 74.33 | 44.58 | 44.89 |

All inputs use the published scoring scale after normalization to 0–100. The table rounds for display. AA-Omniscience maps its original −100 to 100 range to 0–100.

- [Command Code](https://www.linkedin.com/posts/commandcodeai_last-week-in-command-code-a-quick-recap-activity-7525584532977111040-J52k) identifies Ultrafast as release 1017. The route and the AA UUID are pinned to this release. The other two 1017 routes already use that Max result.
- [Xiaomi](https://mimo.mi.com/docs/en-US/api/chat/responses-post) documents one enabled reasoning mode for all three MiMo V2.6 routes. [Tencent](https://cloud.tencent.com/document/product/1823/131208) documents High as the only enabled mode for Hy4. When AA omits the level, the route ID must match the provider, High must be the maximum, and the same release and UUID must show reasoning enabled with positive [AA-Omniscience reasoning tokens](https://artificialanalysis.ai/api/evaluations/omniscience/models). The snapshot retains the null source effort separately from the verified mode in `aaModel.effortEvidence`. An unsupported identity or inconclusive evidence leaves the estimate in place.
- For this publication we independently checked the AA directories for all eight weighted inputs. All 30 available results across these four AA identities matched the source scores and included reasoning tokens. [Hy4](https://artificialanalysis.ai/models/tencent-hy4) has Terminal Bench and Omniscience but lacks SciCode and AA-LCR. Its Code Reviewer score remains half estimated by weight. Its Strategist score is fully measured.

The four additional offers gained seven fully measured roles each. The extra Strategist result for Hy4 brings the total gain to 29 role scores. Security Reviewer already used the matching release evidence and stays at 30/74. The lineup choices and plan-adjusted costs did not change.

## Security Reviewer

Run `node scripts/validate-review-sources.mjs data/2026-12-14.json` offline to reproduce the source counts and matched comparisons. The [coverage table](https://benchmark.gallivanter.biz/methodology.html#coverage) counts each eligible catalogue offer once. On 14 December the eight roles have 293/592 fully measured scores (49.5%). The mean observed contribution is 62.0% when also counting observed parts of mixed scores.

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
- The [Command Code announcement](https://x.com/CommandCodeAI/status/2118824521314783243) and [weekly recap](https://www.linkedin.com/posts/commandcodeai_last-week-in-command-code-a-quick-recap-activity-7525584532977111040-J52k) identify [Ultrafast](https://commandcode.ai/models/deepseek-v4-1-flash-ultrafast) as release 1017. Its maximum effort matches the AA measurement. The same release supplies the weighted measurements listed under Code Reviewer.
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

For other inputs we retain the rules selected on active models, the population used in lineups. The wider results limit generalization. In particular, the minimum performs better for Briefcase, GDP PDF All Pass and LCR across the full directory. SciCode has mixed results. With the new reference pool, both active Omniscience holdouts now favor the minimum. Flag this for a separate review of the weighted inputs. The coverage update keeps the existing weighted-input rules. Reassess before expanding the eligible population. This is a policy review, not an automatic rule switch.

With two peers keep the minimum throughout. Reviewed recipes and whole-role diagnostics keep their specific methods. The sample informed the choice of rule. It cannot establish future accuracy or performance for models missing several inputs.

HLE Diamond replaces text-only HLE at unchanged weights (Architect 10%, Implementer 15%, Researcher 20%). Diamond covers 47 of 74 eligible offers. Legacy HLE covers 41. Legacy HLE may support evidence checks or matching when fewer than two weighted observations exist. It never counts as a Diamond measurement. Only Haiku 4.5 needs this matching fallback in the active sample.

Ranking uses point estimates. Estimated weight is the sum of missing input weights. Downside is the distance from the point estimate to the heuristic lower bound. For profile estimates, that bound uses the lowest peer value less the margin, clipped at zero, with measured terms preserved. Applied penalty is zero. Portfolio Intelligence eligibility retains its own policy.
