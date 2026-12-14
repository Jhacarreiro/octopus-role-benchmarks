# Profile estimates, 14 December 2026

Run `node scripts/validate-profile-estimates.mjs data/2026-12-14.json` with network access. The snapshot fixes the 13 complete production references. The script fetches live Artificial Analysis directories, so subsequent results may differ. The measurements below are from 14 December. Historical models and alternate reasoning settings are validation targets only. They never add candidates or peers.

Join by model UUID and check slug consistency. Mask the target component, require two other measured weighted components and select the three nearest references by mean absolute distance. Compare excluding the identity, the whole release or the entire vendor. The release test averages absolute errors within each release first, giving every release equal weight. The other tests weight each identity equally. All pairs show mean absolute error in points, minimum → median.

## Full AA directories

| Component | Measured | Usable | Identity excluded | Releases | Release excluded | Vendor excluded |
|---|---:|---:|---:|---:|---:|---:|
| Briefcase |323|316|9.842 → 16.544|192|11.107 → 21.483|10.737 → 16.804|
| GDP PDF All Pass |317|317|5.109 → 6.681|193|4.379 → 8.096|5.587 → 6.991|
| LCR |597|248|11.938 → 12.505|160|15.772 → 16.563|11.965 → 12.521|
| HLE Diamond |229|229|7.844 → 7.605|134|6.104 → 7.946|9.741 → 8.081|
| Automation |317|316|10.798 → 19.204|192|10.350 → 25.060|11.698 → 20.202|
| Omniscience |203|203|6.852 → 6.934|111|7.527 → 8.299|7.679 → 7.395|
| Terminal Bench |289|289|6.882 → 8.670|180|5.045 → 7.953|7.452 → 10.466|
| SciCode |253|246|6.498 → 6.302|158|7.058 → 7.628|6.668 → 7.077|
| [Cyber Index](https://artificialanalysis.ai/evaluations/artificial-analysis-cyber-index) |38|37|14.896 → 9.980|28|16.030 → 11.194|14.809 → 10.462|

## Active AA identities

This subset uses AA directory measurements only. The previous snapshot-based analysis also included Kaggle fallbacks for LCR and SciCode. The two samples overlap and should never be added together.

| Component | Identities | Identity excluded | Vendor excluded | Profile rule |
|---|---:|---:|---:|---|
| Briefcase |43|8.124 → 7.667|9.227 → 7.800|median|
| GDP PDF All Pass |43|4.884 → 4.633|5.242 → 4.805|median|
| LCR |31|3.849 → 2.817|3.688 → 3.065|median|
| HLE Diamond |40|11.270 → 7.850|12.548 → 8.380|median|
| Automation |43|10.927 → 11.840|11.005 → 12.398|minimum|
| Omniscience |36|5.675 → 5.352|6.319 → 6.221|median|
| Terminal Bench |39|10.490 → 10.243|10.399 → 11.538|minimum|
| SciCode |31|6.553 → 4.343|6.231 → 4.697|median|
| Cyber Index (external role) |15|15.733 → 12.578|16.057 → 12.642|median|

Security Reviewer now uses the median of three measured peers. The median reduced error across all five comparisons. One of 38 published identities lacked enough matching features. Among the 13 additional releases outside the active sample, excluding the vendor reduced the error from 15.173 to 8.967 when switching to the median.

For other inputs we retain the rules selected on active models, the population used in lineups. The wider results limit generalization. In particular, the minimum performs better for Briefcase, GDP PDF All Pass and LCR across the full directory. Omniscience and SciCode have mixed results. Reassess before expanding the eligible population. This is a policy review, not an automatic rule switch.

With two peers keep the minimum throughout. Reviewed recipes and whole-role diagnostics keep their specific methods. The sample informed the choice of rule. It cannot establish future accuracy or performance for models missing several inputs.

HLE Diamond replaces text-only HLE at unchanged weights (Architect 10%, Implementer 15%, Researcher 20%). Measured coverage increases from 37 to 42 of 74 eligible offers. Legacy HLE may support evidence checks or matching when fewer than two weighted observations exist. It never counts as a Diamond measurement. Only Haiku 4.5 needs this matching fallback in the active sample.

Ranking uses point estimates. Estimated weight is the sum of missing input weights. Downside is the distance from the point estimate to the heuristic lower bound. For profile estimates, that bound uses the lowest peer value less the margin, clipped at zero, with measured terms preserved. Applied penalty is zero. Portfolio Intelligence eligibility retains its own policy.
