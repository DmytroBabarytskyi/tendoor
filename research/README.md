# Research materials

Materials of the paper *Comparability-Aware Screening of Unit Prices in Public Procurement: A Decision Support
System for Auditors* (an earlier version, under the title *Explainable Detection of Anomalous Unit Prices in Public
Procurement: Robust Screening and Learned Ranking on Annotated Verdicts*, is
[arXiv:2611.41551](https://arxiv.org/abs/2611.41551)).

```
paper/         LaTeX source (main.tex, refs.bib)
annotation/    annotation protocol, cards and labels of 400 CPV 15 items
  isolated/      isolated re-annotation by three models (Opus, Sonnet, Haiku 5.5) and majority labels
  expand15/      extended CPV 15 sample: with the first 400 items, 2,122 items labelled by the same procedure
  cpv03/         200 annotated items of the held-out CPV 03 (same isolated procedure)
  comparability/ pack-size and comparable-pair tasks for the comparability layer
data/          snapshot of both selections (CSV.gz) so that all experiments run without a database
experiments/   experiment code and result tables
```

## Annotation

The reference selection is CPV division 15 (food products), items published 1 August – 30 September 2026
(16,103 items with price and quantity). The sample of 400 items is stratified by the decision of the first
system version (`strata.json`: 50 highest-risk flagged, 100 other flagged, 250 unflagged; population sizes
for Horvitz–Thompson weights are included).

| Files | Round | What the annotator saw |
|---|---|---|
| `review_cards*.json`, `decisions*.json` | sighted | item record and the v1 decision and risk score |
| `blind_cards.json`, `blind_decisions_*.json` | blind | item record and neutral reference prices only (`blind_protocol.md`, English: `blind_protocol_en.md`) |
| `human_sample.json`, `human_labels.json` | human check | 80 blind cards, annotation hidden |
| `isolated/*.json` | isolated | the same blind cards in a text file with role and protocol; nothing else |

The sighted and blind rounds were annotated by a large language model (Claude, Anthropic) under the written
protocol in a working session that knew the project; the human check was performed by a non-expert annotator.
The isolated round (`isolated/`) was produced by separate model instances, one per batch of 100 cards
(`make_batches.py`), each of which could only read its batch file and write its answer; `collect.py` merges
the answers into per-model files and the majority (`consensus.json`), `audit.py` checks from the tool-call
logs that no instance used anything else (`tool_audit.json`; the logs themselves are not published).
The 80 human-check items were sampled by the blind-session label (30 of 54 confirmed, 50 of 337 not), so
they are analysed with two-phase weights. Labels: `confirmed`, `not_anomaly`
(`false_positive` in the sighted round), `needs_review` (cannot judge, excluded from evaluation). Each label
carries a reason code and a short comment in Ukrainian.

Scripts: `blind_cards.py` builds blind cards from the database, `blind_compare.py` compares the sighted and
blind rounds, `human_check.py` builds the offline page for the human check, `human_agreement.py` computes
agreement.

Item records are taken from the public Prozorro API; they contain names of procuring entities (public
organisations); e-mail addresses that occurred in item descriptions were removed from the cards. After annotation, the names of military and security bodies in 105 cards were replaced with "прихований замовник" (hidden buyer); labels and other fields are unchanged. Annotation data are licensed under CC BY 4.0.

## Experiments

Run from `backend/` with the application environment. By default the scripts read the snapshot in
`data/` (written by `experiments/snapshot.py`); set `TENDOOR_FROM_DB=1` to read the databases populated by
the synchronisation job instead. No database is needed, so the experiments also run on a hosted notebook
(e.g. Kaggle) after `pip install -e backend`.

```bash
cd backend
uv run python ../research/experiments/train_blind.py isolated   # ranking model on isolated labels (also: blind)
uv run python ../research/experiments/exp_labels.py isolated    # annotated quality (also: blind, sighted, adjusted)
uv run python ../research/experiments/exp_extended.py           # baselines, feature ablation, human two-phase, refit bootstrap
uv run python ../research/experiments/exp_transfer.py           # annotated CPV 03 transfer and temporal split
uv run python ../research/experiments/exp_comparability.py eval # pack parser and group comparability
uv run python ../research/experiments/exp_comparability.py grid # sensitivity of the semantic split
uv run --with sentence-transformers python ../research/experiments/exp_comparability.py embed
uv run python ../research/experiments/exp_synthetic.py          # injected errors, CPV 15 and 03
uv run --with shap python ../research/experiments/exp_explain.py  # Shapley explanation quality, TreeSHAP
```

`adjusted` denotes the blind labels with the 80 human labels substituted. Results are written to
`experiments/results/`. `calibrator_deployed_old.joblib` is the calibrator trained on the sighted round
(the system's earlier default); `calibrator_blind.joblib` is the monotone calibrator trained on the blind
round; `calibrator_isolated.joblib` is trained on the isolated majority labels of the first 400 items;
`calibrator_large.joblib` is trained on the 2,122 items and is identical to
`backend/src/tendoor/ml/models/calibrator_v2.joblib` (the deployed model). ("Calibrator" is the code name of
what the paper calls the ranking model.)
