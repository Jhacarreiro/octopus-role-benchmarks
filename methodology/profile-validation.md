# Profile estimates, 14 December 2026

Run `node scripts/validate-profile-estimates.mjs data/2026-12-14.json`. Deduplicate active AA identities by UUID. Hide one measured component, require at least two other measured weighted components, then select three of the 13 fully measured references by mean absolute distance. Exclude the target identity in one pass and its entire vendor in the other. The table shows mean absolute error in points (minimum → median). Both passes have the same sample size here.

| Component | Identities | Identity excluded | Vendor excluded | Profile rule |
|---|---:|---:|---:|---|
| Briefcase |43|8.124 → 7.667|9.227 → 7.800|median|
| GDP PDF All Pass |43|4.884 → 4.633|5.242 → 4.805|median|
| LCR |35|3.790 → 2.981|3.562 → 3.181|median|
| HLE Diamond |40|11.938 → 7.850|13.215 → 8.380|median|
| Automation |43|10.927 → 11.840|11.005 → 12.398|minimum|
| Omniscience |36|5.675 → 5.352|6.319 → 6.221|median|
| Terminal Bench |39|10.490 → 10.243|10.399 → 11.538|minimum|
| SciCode |34|6.348 → 4.729|6.396 → 5.052|median|
| Cyber Index (external role) |15|15.733 → 12.578|16.057 → 12.642|minimum|

For weighted components we switch only when both passes improve. Security Reviewer is a separate single-source role. The median looks promising there but only 15 identities have usable labels, including 13 reference identities. Keep its existing conservative rule pending broader coverage. With two peers keep the minimum throughout. Reviewed recipes and whole-role diagnostics keep their specific methods. The sample informed the choice of rule. It cannot establish future accuracy or performance for models missing several inputs.

HLE Diamond replaces text-only HLE at unchanged weights (Architect 10%, Implementer 15%, Researcher 20%). Measured coverage increases from 37 to 42 of 74 eligible offers. Legacy HLE may support evidence checks or matching when fewer than two weighted observations exist. It never counts as a Diamond measurement. Only Haiku 4.5 needs this matching fallback in the active sample.

Ranking uses point estimates. Estimated weight is the sum of missing input weights. Downside is the distance from the point estimate to the heuristic lower bound. For profile estimates, that bound uses the lowest peer value less the margin, clipped at zero, with measured terms preserved. Applied penalty is zero. Portfolio Intelligence eligibility retains its own policy.
