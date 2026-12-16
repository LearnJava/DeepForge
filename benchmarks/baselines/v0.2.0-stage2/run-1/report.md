# Benchmark report — baseline-run1

> ??????? run-1 ??????????? ????? ????? 0.3.2 (??????? ?????? tool_calls); ????? ????????? (??????????? ? bench-events) ?? ??????????. hard-lumen-01 ??????????? ????? ????? ?????????; ??????? ????????? ? ? `superseded/`.

Date: 2026-12-16T00:00:00.000Z · Node v26.13.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-ext-01 | hard | PASS | 895958/17278/871424 | n/a | 40 | 50 | 0 | 13 | 2 | 5 | 40 | 0 | 0.00 |  |  | 159222 |
| hard-lumen-01 | hard | FAIL | 2009151/10809/1938048 | n/a | 37 | 45 | 0 | 15 | 0 | 5 | 37 | 0 | 0.00 |  |  | 1450733 |
| hard-resume-01 | hard | PASS | 114812/4836/106112 | n/a | 17 | 31 | 0 | 15 | 3 | 5 | 17 | 0 | 0.00 |  |  | 762102 |
| medium-01 | medium | PASS | 144002/4015/134016 | n/a | 20 | 35 | 0 | 17 | 1 | 3 | 20 | 0 | 0.00 |  |  | 127923 |
| medium-02 | medium | PASS | 198590/5383/186240 | n/a | 20 | 31 | 0 | 15 | 4 | 4 | 20 | 0 | 0.00 |  |  | 78243 |
| medium-03 | medium | FAIL | 54678/3453/46208 | n/a | 11 | 16 | 1 | 4 | 0 | 4 | 11 | 0 | 0.00 | YES |  | 61097 |
| small-01 | small | PASS | 45585/2244/41472 | n/a | 12 | 21 | 0 | 6 | 1 | 11 | 12 | 0 | 0.00 |  |  | 77609 |
| small-02 | small | FAIL | 38377/1870/35328 | n/a | 12 | 17 | 0 | 6 | 2 | 4 | 12 | 0 | 0.00 |  |  | 42536 |
| small-03 | small | PASS | 48249/1717/43264 | n/a | 12 | 18 | 0 | 8 | 1 | 6 | 12 | 0 | 0.00 |  |  | 89880 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101
collapse model ignores empty-cells: empty cell bg stays
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    display_list::text_and_images::empty_cells_hide_ignored_under_border_collapse

test result: FAILED. 1547 passed; 1 failed; 4 ignored; 0 measured; 0 filtered out; finished in 41.18s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.88s
     Running unittests src\lib.rs (target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
     Running tests\all.rs (target\debug\deps\all-e74da2451fc7850f.exe)
     Running unittests src\lib.rs (target\debug\deps\lumen_paint-33e06f8037571aec.exe)
error: test failed, to rerun pass `-p lumen-paint --lib`

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (C:\Users\KONSTA~1\AppData\Local\Temp\deepforge-bench-medium-03-vAd219\tests\immutable.test.ts:4:38)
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
  
      at TestContext.<anonymous> (C:\Users\KONSTA~1\AppData\Local\Temp\deepforge-bench-small-02-p84wiV\tests\parse.test.ts:6:38)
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
