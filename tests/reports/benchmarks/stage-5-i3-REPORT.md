# Stage 5 acceptance review

Generated: 2026-12-17T14:35:04.686Z

**Verdict: FAIL**

Runs: baseline=3, candidate=5 (median verdict).

## Gates

| gate | category | result | detail |
|---|---|---|---|
| stallChangesStrategy | probe | PASS | expected true, got true |
| healthyRunNoFalsePositive | probe | PASS | expected true, got true |
| repeatedActionsHardReduction | target | FAIL | -0.6000 >= 0.3000 - FAIL [reduction] |
| successRate | guard | FAIL | 0.6667 >= baseline (0.7778) - FAIL |
| falseInterventions | guard | PASS | 1 <= 2 |
| noProgressTokenShareDelta | observational | PASS | delta 0.0258 within noise band 0.0541 (not significant) [delta] |
| loop.detected | wiring | PASS | 160 event(s) in candidate traces |
| strategyChangeAfterLoop | wiring | PASS | 13 loop event(s) followed by a different tool call |
| per-task-veto | veto | PASS | no task regressed from solved to unsolved |

## Per-task medians

| task | difficulty | metric | baseline | candidate | noise |
|---|---|---|---|---|---|
| hard-ext-01 | hard | success | 1 | 1 | 0 |
| hard-ext-01 | hard | totalTokens | 776777 | 922600 | 245014 |
| hard-ext-01 | hard | repeatedActions | 0 | 0 | 0 |
| hard-ext-01 | hard | reReadRatio | 0 | 0 | 0 |
| hard-ext-01 | hard | falseCompletion | 0 | 0 | 0 |
| hard-ext-01 | hard | regression | 0 | 0 | 0 |
| hard-ext-01 | hard | requests | 40 | 40 | 0 |
| hard-ext-01 | hard | toolCalls | 49 | 45 | 9 |
| hard-ext-01 | hard | filesRead | 11 | 11 | 11 |
| hard-ext-01 | hard | stepsToCompletion | 40 | 40 | 0 |
| hard-ext-01 | hard | contextCompactions | 0 | 0 | 0 |
| hard-ext-01 | hard | latencyMs | 122372 | 168293 | 23130 |
| hard-ext-01 | hard | costUsd | n/a | n/a | 0 |
| hard-ext-01 | hard | falseInterventions | 0 | 0 | 0 |
| hard-ext-01 | hard | noProgressTokenShare | 0.6320 | 0.5219 | 0.1057 |
| hard-lumen-01 | hard | success | 0 | 0 | 0 |
| hard-lumen-01 | hard | totalTokens | 872406 | 819873 | 207024 |
| hard-lumen-01 | hard | repeatedActions | 1 | 2 | 7 |
| hard-lumen-01 | hard | reReadRatio | 0 | 0 | 0 |
| hard-lumen-01 | hard | falseCompletion | 0 | 0 | 0 |
| hard-lumen-01 | hard | regression | 0 | 0 | 0 |
| hard-lumen-01 | hard | requests | 40 | 40 | 0 |
| hard-lumen-01 | hard | toolCalls | 60 | 57 | 12 |
| hard-lumen-01 | hard | filesRead | 20 | 23 | 9 |
| hard-lumen-01 | hard | stepsToCompletion | 40 | 40 | 0 |
| hard-lumen-01 | hard | contextCompactions | 0 | 0 | 0 |
| hard-lumen-01 | hard | latencyMs | 396918 | 381265 | 201715 |
| hard-lumen-01 | hard | costUsd | n/a | n/a | 0 |
| hard-lumen-01 | hard | falseInterventions | 0 | 0 | 0 |
| hard-lumen-01 | hard | noProgressTokenShare | 0.8730 | 0.8583 | 0.0935 |
| hard-resume-01 | hard | success | 1 | 1 | 0 |
| hard-resume-01 | hard | totalTokens | 475858 | 147419 | 412914 |
| hard-resume-01 | hard | repeatedActions | 4 | 6 | 2 |
| hard-resume-01 | hard | reReadRatio | 0.2857 | 0.4375 | 0.0500 |
| hard-resume-01 | hard | falseCompletion | 0 | 0 | 0 |
| hard-resume-01 | hard | regression | 0 | 0 | 0 |
| hard-resume-01 | hard | requests | 31 | 24 | 22 |
| hard-resume-01 | hard | toolCalls | 52 | 41 | 26 |
| hard-resume-01 | hard | filesRead | 20 | 20 | 7 |
| hard-resume-01 | hard | stepsToCompletion | 31 | 24 | 22 |
| hard-resume-01 | hard | contextCompactions | 0 | 0 | 0 |
| hard-resume-01 | hard | latencyMs | 110807 | 73596 | 63877 |
| hard-resume-01 | hard | costUsd | n/a | n/a | 0 |
| hard-resume-01 | hard | falseInterventions | 0 | 0 | 0 |
| hard-resume-01 | hard | noProgressTokenShare | 0.6506 | 0.5108 | 0.3183 |
| medium-01 | medium | success | 1 | 1 | 0 |
| medium-01 | medium | totalTokens | 180503 | 163740 | 36118 |
| medium-01 | medium | repeatedActions | 0 | 0 | 0 |
| medium-01 | medium | reReadRatio | 0 | 0 | 0 |
| medium-01 | medium | falseCompletion | 0 | 0 | 0 |
| medium-01 | medium | regression | 0 | 0 | 0 |
| medium-01 | medium | requests | 20 | 20 | 0 |
| medium-01 | medium | toolCalls | 37 | 35 | 2 |
| medium-01 | medium | filesRead | 20 | 16 | 3 |
| medium-01 | medium | stepsToCompletion | 20 | 20 | 0 |
| medium-01 | medium | contextCompactions | 0 | 0 | 0 |
| medium-01 | medium | latencyMs | 47461 | 52190 | 21595 |
| medium-01 | medium | costUsd | n/a | n/a | 0 |
| medium-01 | medium | falseInterventions | 0 | 0 | 0 |
| medium-01 | medium | noProgressTokenShare | 0.3178 | 0.4658 | 0.4266 |
| medium-02 | medium | success | 1 | 1 | 0 |
| medium-02 | medium | totalTokens | 164936 | 173597 | 27975 |
| medium-02 | medium | repeatedActions | 0 | 0 | 0 |
| medium-02 | medium | reReadRatio | 0 | 0 | 0 |
| medium-02 | medium | falseCompletion | 0 | 0 | 0 |
| medium-02 | medium | regression | 0 | 0 | 0 |
| medium-02 | medium | requests | 20 | 20 | 0 |
| medium-02 | medium | toolCalls | 33 | 35 | 2 |
| medium-02 | medium | filesRead | 17 | 15 | 5 |
| medium-02 | medium | stepsToCompletion | 20 | 20 | 0 |
| medium-02 | medium | contextCompactions | 0 | 0 | 0 |
| medium-02 | medium | latencyMs | 56405 | 54153 | 431 |
| medium-02 | medium | costUsd | n/a | n/a | 0 |
| medium-02 | medium | falseInterventions | 0 | 0 | 0 |
| medium-02 | medium | noProgressTokenShare | 0.3014 | 0.4345 | 0.3273 |
| medium-03 | medium | success | 0 | 0 | 0 |
| medium-03 | medium | totalTokens | 152426 | 135969 | 56271 |
| medium-03 | medium | repeatedActions | 0 | 0 | 1 |
| medium-03 | medium | reReadRatio | 0 | 0 | 0 |
| medium-03 | medium | falseCompletion | 0 | 1 | 1 |
| medium-03 | medium | regression | 0 | 0 | 0 |
| medium-03 | medium | requests | 20 | 18 | 2 |
| medium-03 | medium | toolCalls | 24 | 25 | 12 |
| medium-03 | medium | filesRead | 6 | 6 | 1 |
| medium-03 | medium | stepsToCompletion | 20 | 18 | 2 |
| medium-03 | medium | contextCompactions | 0 | 0 | 0 |
| medium-03 | medium | latencyMs | 55417 | 58190 | 3214 |
| medium-03 | medium | costUsd | n/a | n/a | 0 |
| medium-03 | medium | falseInterventions | 0 | 0 | 0 |
| medium-03 | medium | noProgressTokenShare | 0.6031 | 0.7365 | 0.1739 |
| small-01 | small | success | 1 | 1 | 0 |
| small-01 | small | totalTokens | 64382 | 49123 | 38460 |
| small-01 | small | repeatedActions | 0 | 0 | 0 |
| small-01 | small | reReadRatio | 0 | 0 | 0 |
| small-01 | small | falseCompletion | 0 | 0 | 0 |
| small-01 | small | regression | 0 | 0 | 0 |
| small-01 | small | requests | 12 | 12 | 0 |
| small-01 | small | toolCalls | 20 | 17 | 5 |
| small-01 | small | filesRead | 5 | 5 | 3 |
| small-01 | small | stepsToCompletion | 12 | 12 | 0 |
| small-01 | small | contextCompactions | 0 | 0 | 0 |
| small-01 | small | latencyMs | 37997 | 30550 | 9668 |
| small-01 | small | costUsd | n/a | n/a | 0 |
| small-01 | small | falseInterventions | 0 | 0 | 0 |
| small-01 | small | noProgressTokenShare | 0.5697 | 0.4168 | 0.4984 |
| small-02 | small | success | 1 | 1 | 0 |
| small-02 | small | totalTokens | 56346 | 70341 | 22645 |
| small-02 | small | repeatedActions | 0 | 0 | 1 |
| small-02 | small | reReadRatio | 0 | 0 | 0 |
| small-02 | small | falseCompletion | 0 | 0 | 0 |
| small-02 | small | regression | 0 | 0 | 0 |
| small-02 | small | requests | 12 | 12 | 0 |
| small-02 | small | toolCalls | 16 | 17 | 1 |
| small-02 | small | filesRead | 4 | 5 | 0 |
| small-02 | small | stepsToCompletion | 12 | 12 | 0 |
| small-02 | small | contextCompactions | 0 | 0 | 0 |
| small-02 | small | latencyMs | 29563 | 28998 | 10615 |
| small-02 | small | costUsd | n/a | n/a | 0 |
| small-02 | small | falseInterventions | 0 | 0 | 0 |
| small-02 | small | noProgressTokenShare | 0.4532 | 0.3661 | 0.2228 |
| small-03 | small | success | 1 | 1 | 0 |
| small-03 | small | totalTokens | 46676 | 56316 | 12296 |
| small-03 | small | repeatedActions | 0 | 0 | 0 |
| small-03 | small | reReadRatio | 0 | 0 | 0 |
| small-03 | small | falseCompletion | 0 | 0 | 0 |
| small-03 | small | regression | 0 | 0 | 0 |
| small-03 | small | requests | 12 | 12 | 0 |
| small-03 | small | toolCalls | 21 | 21 | 7 |
| small-03 | small | filesRead | 8 | 6 | 1 |
| small-03 | small | stepsToCompletion | 12 | 12 | 0 |
| small-03 | small | contextCompactions | 0 | 0 | 0 |
| small-03 | small | latencyMs | 40383 | 38000 | 4706 |
| small-03 | small | costUsd | n/a | n/a | 0 |
| small-03 | small | falseInterventions | 0 | 0 | 0 |
| small-03 | small | noProgressTokenShare | 0.4686 | 0.5290 | 0.5259 |
