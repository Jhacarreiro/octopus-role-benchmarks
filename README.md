# Octopus Role Benchmarks

Compare AI models across eight Octopus roles and build Quality, Balanced and Budget lineups on the [public benchmark](https://benchmark.gallivanter.biz/).

We use [Command Code Max 10× subscription rates](https://commandcode.ai/docs/plans/max) for all cost estimates. We think the plan currently offers the best value for the mix of models we use across eight roles. The benchmark compares models within that plan. Other subscriptions and direct API rates can give different results.

## Add a pricing source

We welcome improvements to the project. Thanks for helping us cover more subscriptions, pay-as-you-go rates and automatic price updates.

- **Suggest a plan or report a price change.** [Open a pricing issue](https://github.com/Jhacarreiro/octopus-role-benchmarks/issues/new?title=Add%20pricing%20for%20%5Bprovider%20and%20plan%5D&body=Provider%20and%20plan%0A%0APublic%20pricing%20URL%20or%20API%20documentation%0A%0ACurrency%2C%20rates%20and%20billing%20units%0A%0AIncluded%20usage%2C%20limits%20or%20promotions%20%28if%20any%29%0A%0AExample%20cost%20for%20a%20model%20or%20task%20%28optional%29%0A) with the provider, plan and a public link to its rates. Include the billing units, allowances or promotion dates if you know them.
- **Contribute code.** Fork the repository and [open a pull request](https://github.com/Jhacarreiro/octopus-role-benchmarks/compare) with a way to refresh rates from a public source. Include a small example that checks the cost of the same model and task under the new tariff.

The [Command Code collector](opencli/clis/commandcode/max.js) reads model rates and promotions. [Task pricing](scripts/lib/benchmark-task-cost.mjs) uses input, cache read, cache write and output token counts. [Plan economics](scripts/lib/plan-economics.mjs) converts usage to an estimated dollar cost using the [plan allowances](config/lineup-policy.json). Keep each plan’s rates and limits separate so comparisons use the same workload.

This repository contains the static site, source data and GitHub Pages deployment. You can run it without private infrastructure.

## Active methodology

Methodology **v10** is active through `config/active-methodology.json` and `config/roles-v10.json`.

- Complete measured roles use versioned AA-Briefcase, GDP.pdf, Terminal-Bench 4.0 and explicitly labeled legacy evidence.
- Every eligible model has all eight role scores. Missing contributions use [profile estimates with separate uncertainty](methodology/profile-validation.md); uncovered active models receive a comparative diagnostic before publication. Raw missing measurements remain absent.
- Documented analogies have separate provenance, conservative policy values and evidence expiry; partially measured targets keep every observed contribution.
- Only the two newest distinct catalog generations per series enter active rankings. Claude tiers are separate series, and unscored new releases still advance the window.
- Statistical Intelligence and CAI estimators remain disabled. [Security Reviewer](methodology/profile-validation.md#security-reviewer) uses within-source percentiles for measured DeepsecBench-AA, Vercel DeepsecBench and CWE-bench v2 results, in that order, and Code Reviewer uses matched-release percentiles across [Bug Hunt Bench](https://bughunt.productcompass.pm/) and [CodeReviewBench](https://codereviewbench.com/leaderboard). The original source and score are available on every measured offer. [Role coverage](https://benchmark.gallivanter.biz/methodology.html#coverage) reports both fully measured scores and the mean weight of observed inputs.
- Portfolios use point estimates for role quality and report separate Intelligence evidence, with separate uncertainty ranges and independent coding roles.

[Complete profile policy](methodology/complete-profiles-2026-10-28.md), [initial v10 design](methodology/selective-v10.md), [migration comparison](methodology/migration-validation-2026-10-28.md), [six-model source investigation](methodology/coverage-followup-2026-10-28.md), and [activation validation](methodology/activation-2026-10-28.md).

## Source revision and whole-catalogue coverage

Each snapshot uses one Artificial Analysis Intelligence Index revision. Stable v5 revisions can be collected automatically when AA declares the component suite and publishes the index and all nine component scores for the exact model and reasoning effort. The collector reads nested evaluation scores or the matching named model fields, including the precise Terminal-Bench 4.x revision declared by the source. It uses AA's published composite value. Historical v5.0 and v5.0.1 snapshots also support their original evidence formats. Estimates, missing component scores and unrecognized index families are ineligible. A conflicting revision or an unrecognized component declaration stops publication and preserves the previous snapshot. Role metrics retain their independently configured benchmark versions.

For a new Balanced selection without a configured execution identity, the routing recommendation uses a unique, exact display name and the case-sensitive model ID from the [Command Code provider catalogue](https://api.commandcode.ai/provider/v1/models) captured with that snapshot. Ambiguous names and missing routes require review.

Every refresh publishes [`catalogue-assessment.json`](https://benchmark.gallivanter.biz/data/catalogue-assessment.json), accounting for every raw offer and all eight roles as observed, estimated or unavailable. Complete profiles with analogies remain distinct from complete observations. Historical generations also receive complete labeled profiles where evidence suffices, and can supply directly measured evidence for reviewed analogies while remaining outside current rankings; decision models are non-comparable; a paid duplicate superseded by a free offer is recorded explicitly. Full catalogue assessment does not mean every offer has eight measured benchmark results.

Published role inputs include measured and estimated contributions covering the full weight of each role. Missing AA-LCR v1.1 results can use the [Artificial Analysis Kaggle board](https://www.kaggle.com/benchmarks/artificial-analysis/aa-lcr/versions/1) using the overall score from the complete task suite.

When Artificial Analysis has no SciCode result for a route, the refresh checks Kaggle's [SciCode Subproblem With Background](https://www.kaggle.com/benchmarks/open-benchmarks/scicode-subproblem-with-background). An explicit maximum-effort observation takes precedence over an unspecified run. For an unspecified run on a configurable route, the ranking assumes the route's highest reasoning effort. The dashboard identifies this assumption. Fixed routes keep their fixed setting. The snapshot records the Kaggle model, task revision, evaluation date and original result alongside the missing primary observation. An ambiguous model, a different task or an explicit lower setting cannot supply the fallback.

If the initial 16-task diagnostic ties an uncovered model with both measured references on every answer, the same three routes receive a second, versioned set of 16 tasks at their original settings. Each follow-up task is sent separately with a 4,096-token output budget. A provider-confirmed token cap counts as unanswered and is flagged by task number. Transport failures abort the evaluation. The grader stores correctness bits and token-cap flags. An unresolved second tie blocks the catalogue update.

The source contract and reviewed coverage additions are documented in [the November repair](methodology/source-contract-2026-11-10.md).

## Quality and cost

The table offers pure Quality, 75%/25% Balanced and 40%/60% Budget views. All three lineups start by maximizing total role quality. Balanced and Budget then apply their score/price exchanges. Estimated rows do not change measured percentile reference populations.

Each model uses its own Artificial Analysis Intelligence Index task consumption at the selected reasoning effort. Reprice the input, cache read, cache write and output quantities using CommandCode rates and plan allowances. Read each evaluation's public model directory and match UUID, release and reasoning effort across all nine tests. Check that the input split sums to the input total and the answer and reasoning tokens sum to the output total. Apply each evaluation's weight and task count. Preserve every measured bucket. For missing quantities, prefer another effort of the same release, a reviewed adjacent edition or documented base, then same-mode family or comparison models. Cohort medians use one observed variant per release. A failed source check preserves the previous publication. Estimates and their source models are identified in the snapshot and the dashboard. Older snapshots preserve their original cost basis.

## Portfolios

Every active general-purpose model enters the comparison for each of the eight roles after the applicable price exclusions. Quality has no price filter. Balanced excludes the highest distinct plan-adjusted task-price level and Budget excludes the two highest levels, including ties at six-decimal USD precision. Each mode calculates the mean and population standard deviation of its remaining prices, including free offers. Balanced excludes prices more than two standard deviations above its mean. Budget excludes prices more than one standard deviation above its mean. The historical generation window applies once across all roles. The initial portfolio maximizes total role quality. For lineup diversity, a family is the company listed as the vendor in the Command Code directory. Quality needs at least four distinct companies, Balanced at least five and Budget at least six. All three can use eight. Each company can fill up to two roles across all its models and routes. Both the initial selection and every cost-saving exchange must meet these limits. The Code Reviewer must come from a different company than either worker and beat both by two Reviewer points. Heavy must improve on the Implementer by two Implementer points. Estimated roles compete for all seats. See `config/lineup-policy.json`.

Recommendations are published in `site/data/lineups.json`. The machine-readable intended Balanced identities are in `site/data/octopus-routing.json`; generating that artifact does not apply runtime configuration or execute any models.

Balanced and Budget compare their eligible models again to minimize cost against the fixed initial selections. Each point lost on the 0–100 role-quality scale requires at least 25% savings for that role in Balanced or 10% in Budget. Fractional points scale continuously. A free initial role can only be replaced by a free model of equal or higher quality. Estimates use their point values in both passes. Portfolio composition constraints apply throughout. A bounded cost search preserves the initial portfolio if it cannot finish. The public lineup records the candidates for each role, initial selections and individual exchanges.

## Refresh and validate

```sh
npm ci
npm run update
npm run update-lineups
npm run check:all
npm run build:octopus-routing
npm run check:octopus-routing
```

`npm run update` follows the active v10 configuration, collects public sources, builds the complete snapshot/portfolios/routing in ignored staging storage, validates them, and then promotes the coherent artifact set with backups. Infrastructure-wide extraction failures or infeasible portfolios preserve the preceding publication. Core artifact and source hashes are saved in `data/deployment-validation.json`. Only the fallback diagnostic for an uncovered active model requires model inference.

The existing deterministic scheduler invokes `scripts/run-scheduled-weekly.sh`. The manual GitHub Actions fallback is `.github/workflows/weekly.yml`; Pages deploys `site/` after eligible pushes to main. Refresh status and weekly-review artifacts distinguish partial evidence coverage from a terminal collection failure. No new scheduled job is introduced by v10.

For a source collection without publication:

```sh
node scripts/update.mjs --methodology-v10 --output-dir tmp/selective-collection
```

For reproducible historical comparisons:

```sh
npm run compare:methodologies -- --output-dir tmp/migration-comparison
```

That comparison reads the frozen v9 baseline in `methodology/fixtures/` and separates methodology, observed coverage and analogy effects. `config/roles.json` and legacy estimator-validation artifacts are retained for historical inspection; they are not the active v10 configuration.

## Integrity and rollback

Versioned source provenance records exact AA identity, effort, raw scale, implementation and metric version. Missing evidence is never silently relabeled observed. Published snapshot/portfolio generations must match; mixed versions are hidden by the UI.

Before publication run `npm run check:all`, `npm run audit:public` and `git diff --check`. Revert an activation publication as one coherent code/data/frontend change and redeploy Pages; preserve the prior revision and manifest hashes. Do not repair a failed refresh by weakening estimator, identity or portfolio constraints.

See [the data contract](docs/data-contract.md) and [architecture](docs/architecture.md).

DeepSeek V4.1 Flash, Fast and Ultrafast share the newest measured V4.1 Flash release at each route’s maximum reasoning effort. Their prices stay separate. We assume these Command Code routes track the same release. The model info button identifies the revision we scored. We compare full Artificial Analysis release dates because the four-digit suffix omits the year. If DeepSeek announces a newer revision before comparable results appear, the weekly report identifies both revisions. The announcement alone never changes a score.

### Current catalog admission

The weekly refresh checks the priced Max offers against the provider API. For each offered release it inspects the individual Artificial Analysis reasoning variants and the route's supported settings. A dated provider API identifier can identify a directory alias. A discontinued AA listing can still supply an exact measurement for an actively sold release. Every configurable route is compared at its highest advertised reasoning effort. A lower effort with a published composite cannot displace an incomplete maximum-effort observation. When the source has no observation at the target, a different or unspecified setting of the same release can supply a labeled analogy. The target's observed fields stay empty in that case. Fixed-effort routes use their published setting. Selected efforts and separate historical provider indices appear in the snapshot. Only an observed compatible revision enters the direct Intelligence field.

The [Code Reviewer source checks](methodology/profile-validation.md#code-reviewer) explain how the published release and reasoning mode apply across roles. A documented single enabled mode requires a matching route, model UUID and measured reasoning tokens. The original source effort stays visible.

Every current general-purpose offer must have eight rankable roles and a cost before price, diversity and role constraints run. Each catalog series keeps its two newest distinct generations. A named GPT, Gemini or Qwen tier ages out with its generation even if it has no newer release under that tier name. Offers without a reliably ordered generation remain available for identity and evidence review. An uncovered successor blocks publication, keeping the previous validated lineup available. Public catalog assessments distinguish consideration from actual selection.

When direct observations are missing, the collector rechecks specific source claims for reviewed comparisons. For incomplete measured profiles a lower policy input may use the minimum observed Intelligence of nearby measured references, minus a 25-point haircut (40 for external profiles). These are uncalibrated analogies. Raw observations stay empty. Role rankings use the point estimate with a separately published range. An unresolved new offer triggers a bounded comparison of sixteen short text tasks against two observed models through the provider API. This diagnostic is deliberately low-confidence. A second diagnostic resolves initial ties. A completed second tie supplies an explicitly provisional reference estimate. Provider errors and invalid captures still stop publication. Weekly review JSON identifies new, recovered, lost and removed models with a reason.
