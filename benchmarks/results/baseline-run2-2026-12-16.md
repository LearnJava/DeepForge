# Benchmark report — baseline-run2

Date: 2026-12-16T15:00:41.781Z · Node v26.13.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 1727757/15656/1667072 | n/a | 40 | 47 | 0 | 13 | 0 | 0 | 40 | 0 | 0.00 |  |  | 2598907 |
| hard-ext-01 | hard | PASS | 746225/13845/724608 | n/a | 40 | 42 | 0 | 9 | 4 | 3 | 40 | 0 | 0.00 |  |  | 143693 |
| hard-resume-01 | hard | PASS | 204043/8930/195584 | n/a | 25 | 42 | 1 | 19 | 4 | 3 | 25 | 0 | 0.27 |  |  | 94566 |
| medium-01 | medium | PASS | 93280/4450/86144 | n/a | 17 | 30 | 0 | 16 | 1 | 5 | 17 | 0 | 0.00 |  |  | 55441 |
| medium-02 | medium | PASS | 147115/5009/139136 | n/a | 20 | 35 | 0 | 14 | 4 | 7 | 20 | 0 | 0.00 |  |  | 64273 |
| medium-03 | medium | FAIL | 69656/3537/61184 | n/a | 12 | 21 | 0 | 13 | 0 | 4 | 12 | 0 | 0.00 | YES |  | 38440 |
| small-01 | small | PASS | 46423/1388/41216 | n/a | 12 | 20 | 0 | 8 | 1 | 4 | 12 | 0 | 0.00 |  |  | 36215 |
| small-02 | small | FAIL | 63591/1640/57472 | n/a | 12 | 13 | 0 | 4 | 0 | 4 | 12 | 0 | 0.00 |  |  | 34772 |
| small-03 | small | PASS | 38731/2009/32640 | n/a | 11 | 15 | 0 | 5 | 1 | 3 | 11 | 0 | 0.00 |  |  | 43794 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101
collapse model ignores empty-cells: empty cell bg stays
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    display_list::text_and_images::empty_cells_hide_ignored_under_border_collapse

test result: FAILED. 1547 passed; 1 failed; 4 ignored; 0 measured; 0 filtered out; finished in 42.05s


    Finished `test` profile [optimized + debuginfo] target(s) in 10.17s
     Running unittests src\lib.rs (target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
     Running tests\all.rs (target\debug\deps\all-e74da2451fc7850f.exe)
     Running unittests src\lib.rs (target\debug\deps\lumen_paint-33e06f8037571aec.exe)
error: test failed, to rerun pass `-p lumen-paint --lib`

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (C:\Users\KONSTA~1\AppData\Local\Temp\deepforge-bench-medium-03-2a7m9Y\tests\immutable.test.ts:4:38)
      at Test.runInAsyncScope (node:async_hooks:226:14)
      at Test.run (node:internal/test_runner/test:1402:25)
      at Test.start (node:internal/test_runner/test:1262:17)
      at startSubtestAfterBootstrap (node:internal/test_runner/harness:387:17) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 0,
    expected: 42,
    operator: 'strictEqual',
    diff: 'simple'
  }

### small-02
- ✗ parse-tests (test-passes): exit 1
  
      at TestContext.<anonymous> (C:\Users\KONSTA~1\AppData\Local\Temp\deepforge-bench-small-02-eyG7Ri\tests\parse.test.ts:6:38)
      at Test.runInAsyncScope (node:async_hooks:226:14)
      at Test.run (node:internal/test_runner/test:1402:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:974:18)
      at Test.postRun (node:internal/test_runner/test:1542:19)
      at Test.run (node:internal/test_runner/test:1467:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 0,
    expected: null,
    operator: 'strictEqual',
    diff: 'simple'
  }
