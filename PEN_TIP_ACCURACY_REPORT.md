# PEN_TIP_ACCURACY_REPORT.md — GestureLink 6.1

Status: **IMPLEMENTED (estimator) — AUTOMATED TESTS PASSED**. Accuracy: **NOT MEASURED**.

## What the estimator does

- Fits an oriented bar to the segmented pen body from second moments.
- Chooses the writing end relative to the hand grip, using the end selected
  during calibration (`far` or `near`). Without a hand it preserves the previous
  endpoint assignment so the tip cannot swap mid-stroke.
- Reports the raw endpoint and the One Euro-filtered endpoint separately.
- Classifies every tip as `detected`, `estimated` (barrel leaves the frame),
  `uncertain` (weak score, no hand, or stale frame) or `lost`.
- The drawing authorizer accepts ink only for `detected`, non-stale tips.

## Why no accuracy figure is reported

Accuracy requires manually annotated webcam frames: tip x/y in pixels for each
sample. No reproduction video and no camera were available in this session, so
there is no ground truth to compare against. Reporting a number here would be
invented.

## Dataset and model status

- Local dataset collection: **NOT STARTED** (no webcam).
- Annotation of pen box, tip keypoint and opposite endpoint: **NOT STARTED**.
- Train/validation/test split by recording (not by adjacent frame): **NOT STARTED**.
- Model training: **NOT STARTED**. No model is claimed as trained.
- Classical baseline is implemented and unit tested; a learned model is only
  warranted if the baseline fails on the recorded dataset.

## Required measurements still pending

On labelled test recordings: detection precision/recall, tip localisation mean
error and a percentile, false positives on blue objects, reacquisition time,
tracking continuity. On the target laptop: cursor latency, tracking fps,
rendering fps, CPU and memory. None of these were measured; none are claimed.

## Acceptance target policy

Targets will be set after the baseline is measured on the actual camera and
resolution. A target chosen before that measurement would be arbitrary.
