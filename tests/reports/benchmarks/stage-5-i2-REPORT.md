# Stage 5 acceptance review

Generated: 2026-12-17T12:31:38.746Z

**Verdict: FAIL**

Runs: baseline=3, candidate=5 (median verdict).

## Gates

| gate | category | result | detail |
|---|---|---|---|
| stallChangesStrategy | probe | PASS | expected true, got true |
| healthyRunNoFalsePositive | probe | PASS | expected true, got true |
| repeatedActionsHardReduction | target | FAIL | -0.2500 >= 0.3000 - FAIL [reduction] |
| successRate | guard | FAIL | 0.6667 >= baseline (0.7778) - FAIL |
| falseInterventions | guard | PASS | 1 <= 2 |
| noProgressTokenShareDelta | observational | PASS | delta 0.0148 within noise band 0.0891 (not significant) [delta] |
| loop.detected | wiring | PASS | 170 event(s) in candidate traces |
| strategyChangeAfterLoop | wiring | PASS | 5 loop event(s) followed by a different tool call |
| per-task-veto | veto | PASS | no task regressed from solved to unsolved |

## Per-task medians

| task | difficulty | metric | baseline | candidate | noise |
|---|---|---|---|---|---|
| hard-ext-01 | hard | success | 1 | 1 | 1 |
| hard-ext-01 | hard | totalTokens | 888534 | 956240 | 309992 |
| hard-ext-01 | hard | repeatedActions | 0 | 0 | 1 |
| hard-ext-01 | hard | reReadRatio | 0 | 0 | 0 |
| hard-ext-01 | hard | falseCompletion | 0 | 0 | 0 |
| hard-ext-01 | hard | regression | 0 | 0 | 1 |
| hard-ext-01 | hard | requests | 40 | 40 | 0 |
| hard-ext-01 | hard | toolCalls | 46 | 44 | 4 |
| hard-ext-01 | hard | filesRead | 10 | 9 | 2 |
| hard-ext-01 | hard | stepsToCompletion | 40 | 40 | 0 |
| hard-ext-01 | hard | contextCompactions | 0 | 0 | 0 |
| hard-ext-01 | hard | latencyMs | 150036 | 150589 | 43870 |
| hard-ext-01 | hard | costUsd | n/a | n/a | 0 |
| hard-ext-01 | hard | falseInterventions | 0 | 1 | 0 |
| hard-ext-01 | hard | noProgressTokenShare | 0.6246 | 0.6261 | 0.1753 |
| hard-lumen-01 | hard | success | 0 | 0 | 0 |
| hard-lumen-01 | hard | totalTokens | 904559 | 835423 | 361205 |
| hard-lumen-01 | hard | repeatedActions | 6 | 8 | 6 |
| hard-lumen-01 | hard | reReadRatio | 0 | 0 | 0 |
| hard-lumen-01 | hard | falseCompletion | 0 | 0 | 0 |
| hard-lumen-01 | hard | regression | 0 | 0 | 0 |
| hard-lumen-01 | hard | requests | 40 | 40 | 8 |
| hard-lumen-01 | hard | toolCalls | 55 | 65 | 9 |
| hard-lumen-01 | hard | filesRead | 20 | 25 | 4 |
| hard-lumen-01 | hard | stepsToCompletion | 40 | 40 | 8 |
| hard-lumen-01 | hard | contextCompactions | 0 | 0 | 0 |
| hard-lumen-01 | hard | latencyMs | 490046 | 383941 | 166627 |
| hard-lumen-01 | hard | costUsd | n/a | n/a | 0 |
| hard-lumen-01 | hard | falseInterventions | 0 | 0 | 0 |
| hard-lumen-01 | hard | noProgressTokenShare | 0.8011 | 0.7781 | 0.1476 |
| hard-resume-01 | hard | success | 1 | 1 | 0 |
| hard-resume-01 | hard | totalTokens | 271511 | 125997 | 62351 |
| hard-resume-01 | hard | repeatedActions | 7 | 5 | 4 |
| hard-resume-01 | hard | reReadRatio | 0.2941 | 0.3077 | 0.2092 |
| hard-resume-01 | hard | falseCompletion | 0 | 0 | 0 |
| hard-resume-01 | hard | regression | 0 | 0 | 0 |
| hard-resume-01 | hard | requests | 30 | 21 | 6 |
| hard-resume-01 | hard | toolCalls | 47 | 38 | 13 |
| hard-resume-01 | hard | filesRead | 21 | 18 | 4 |
| hard-resume-01 | hard | stepsToCompletion | 30 | 21 | 6 |
| hard-resume-01 | hard | contextCompactions | 0 | 0 | 0 |
| hard-resume-01 | hard | latencyMs | 93438 | 62915 | 16730 |
| hard-resume-01 | hard | costUsd | n/a | n/a | 0 |
| hard-resume-01 | hard | falseInterventions | 0 | 0 | 0 |
| hard-resume-01 | hard | noProgressTokenShare | 0.4326 | 0.4580 | 0.0476 |
| medium-01 | medium | success | 1 | 1 | 0 |
| medium-01 | medium | totalTokens | 172097 | 168943 | 65096 |
| medium-01 | medium | repeatedActions | 0 | 0 | 2 |
| medium-01 | medium | reReadRatio | 0 | 0 | 0 |
| medium-01 | medium | falseCompletion | 0 | 0 | 0 |
| medium-01 | medium | regression | 0 | 0 | 0 |
| medium-01 | medium | requests | 20 | 20 | 0 |
| medium-01 | medium | toolCalls | 34 | 34 | 1 |
| medium-01 | medium | filesRead | 19 | 16 | 2 |
| medium-01 | medium | stepsToCompletion | 20 | 20 | 0 |
| medium-01 | medium | contextCompactions | 0 | 0 | 0 |
| medium-01 | medium | latencyMs | 49308 | 54551 | 13588 |
| medium-01 | medium | costUsd | n/a | n/a | 0 |
| medium-01 | medium | falseInterventions | 0 | 0 | 0 |
| medium-01 | medium | noProgressTokenShare | 0.4281 | 0.6015 | 0.1657 |
| medium-02 | medium | success | 1 | 1 | 0 |
| medium-02 | medium | totalTokens | 160291 | 169533 | 843 |
| medium-02 | medium | repeatedActions | 0 | 0 | 0 |
| medium-02 | medium | reReadRatio | 0 | 0 | 0 |
| medium-02 | medium | falseCompletion | 0 | 0 | 0 |
| medium-02 | medium | regression | 0 | 0 | 0 |
| medium-02 | medium | requests | 20 | 20 | 0 |
| medium-02 | medium | toolCalls | 33 | 34 | 3 |
| medium-02 | medium | filesRead | 15 | 15 | 4 |
| medium-02 | medium | stepsToCompletion | 20 | 20 | 0 |
| medium-02 | medium | contextCompactions | 0 | 0 | 0 |
| medium-02 | medium | latencyMs | 53457 | 47354 | 13838 |
| medium-02 | medium | costUsd | n/a | n/a | 0 |
| medium-02 | medium | falseInterventions | 0 | 0 | 0 |
| medium-02 | medium | noProgressTokenShare | 0.3215 | 0.3879 | 0.2177 |
| medium-03 | medium | success | 0 | 0 | 0 |
| medium-03 | medium | totalTokens | 192141 | 133152 | 121020 |
| medium-03 | medium | repeatedActions | 0 | 0 | 1 |
| medium-03 | medium | reReadRatio | 0 | 0 | 0 |
| medium-03 | medium | falseCompletion | 0 | 0 | 1 |
| medium-03 | medium | regression | 0 | 0 | 0 |
| medium-03 | medium | requests | 20 | 20 | 8 |
| medium-03 | medium | toolCalls | 27 | 28 | 13 |
| medium-03 | medium | filesRead | 5 | 8 | 3 |
| medium-03 | medium | stepsToCompletion | 20 | 20 | 8 |
| medium-03 | medium | contextCompactions | 0 | 0 | 0 |
| medium-03 | medium | latencyMs | 52373 | 44067 | 22411 |
| medium-03 | medium | costUsd | n/a | n/a | 0 |
| medium-03 | medium | falseInterventions | 0 | 0 | 0 |
| medium-03 | medium | noProgressTokenShare | 0.5806 | 0.4983 | 0.3736 |
| small-01 | small | success | 1 | 1 | 0 |
| small-01 | small | totalTokens | 65447 | 55911 | 12334 |
| small-01 | small | repeatedActions | 0 | 0 | 0 |
| small-01 | small | reReadRatio | 0 | 0 | 0 |
| small-01 | small | falseCompletion | 0 | 0 | 0 |
| small-01 | small | regression | 0 | 0 | 0 |
| small-01 | small | requests | 12 | 12 | 0 |
| small-01 | small | toolCalls | 20 | 18 | 8 |
| small-01 | small | filesRead | 7 | 4 | 5 |
| small-01 | small | stepsToCompletion | 12 | 12 | 0 |
| small-01 | small | contextCompactions | 0 | 0 | 0 |
| small-01 | small | latencyMs | 28610 | 30155 | 2694 |
| small-01 | small | costUsd | n/a | n/a | 0 |
| small-01 | small | falseInterventions | 0 | 0 | 0 |
| small-01 | small | noProgressTokenShare | 0.4746 | 0.5529 | 0.7054 |
| small-02 | small | success | 1 | 1 | 0 |
| small-02 | small | totalTokens | 53796 | 54259 | 15320 |
| small-02 | small | repeatedActions | 0 | 0 | 0 |
| small-02 | small | reReadRatio | 0 | 0 | 0 |
| small-02 | small | falseCompletion | 0 | 0 | 0 |
| small-02 | small | regression | 0 | 0 | 0 |
| small-02 | small | requests | 12 | 12 | 0 |
| small-02 | small | toolCalls | 17 | 18 | 6 |
| small-02 | small | filesRead | 8 | 6 | 3 |
| small-02 | small | stepsToCompletion | 12 | 12 | 0 |
| small-02 | small | contextCompactions | 0 | 0 | 0 |
| small-02 | small | latencyMs | 29347 | 28799 | 4980 |
| small-02 | small | costUsd | n/a | n/a | 0 |
| small-02 | small | falseInterventions | 0 | 0 | 0 |
| small-02 | small | noProgressTokenShare | 0.1504 | 0.3354 | 0.2921 |
| small-03 | small | success | 1 | 1 | 0 |
| small-03 | small | totalTokens | 43726 | 44661 | 5757 |
| small-03 | small | repeatedActions | 0 | 0 | 0 |
| small-03 | small | reReadRatio | 0 | 0 | 0 |
| small-03 | small | falseCompletion | 0 | 0 | 0 |
| small-03 | small | regression | 0 | 0 | 0 |
| small-03 | small | requests | 12 | 12 | 0 |
| small-03 | small | toolCalls | 19 | 17 | 3 |
| small-03 | small | filesRead | 9 | 6 | 2 |
| small-03 | small | stepsToCompletion | 12 | 12 | 0 |
| small-03 | small | contextCompactions | 0 | 0 | 0 |
| small-03 | small | latencyMs | 35703 | 34592 | 6294 |
| small-03 | small | costUsd | n/a | n/a | 0 |
| small-03 | small | falseInterventions | 0 | 0 | 0 |
| small-03 | small | noProgressTokenShare | 0.1376 | 0.1561 | 0.3117 |
