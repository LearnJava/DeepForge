# Benchmark report — s5-i2-b2

Date: 2026-12-17T11:01:37.499Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 935211/26865/860416 | n/a | 40 | 56 | 7 | 20 | 0 | 0 | 40 | 0 | 0.00 |  |  | 520416 |
| hard-ext-01 | hard | PASS | 1097242/21920/1071616 | n/a | 40 | 48 | 0 | 11 | 2 | 9 | 40 | 0 | 0.00 |  |  | 169353 |
| hard-resume-01 | hard | PASS | 262594/8917/249600 | n/a | 30 | 45 | 5 | 21 | 4 | 6 | 30 | 0 | 0.29 |  |  | 85357 |
| medium-01 | medium | PASS | 143838/4462/136192 | n/a | 20 | 33 | 0 | 19 | 1 | 6 | 20 | 0 | 0.00 |  |  | 49308 |
| medium-02 | medium | PASS | 155791/5242/148096 | n/a | 20 | 34 | 0 | 13 | 5 | 6 | 20 | 0 | 0.00 |  |  | 59790 |
| medium-03 | medium | FAIL | 229534/7592/218624 | n/a | 20 | 29 | 0 | 8 | 4 | 4 | 20 | 0 | 0.00 |  |  | 62508 |
| small-01 | small | PASS | 68827/2226/62976 | n/a | 12 | 20 | 0 | 7 | 1 | 6 | 12 | 0 | 0.00 |  |  | 30099 |
| small-02 | small | PASS | 52119/1677/48000 | n/a | 12 | 15 | 0 | 5 | 1 | 3 | 12 | 0 | 0.00 |  |  | 30449 |
| small-03 | small | PASS | 46605/1713/40704 | n/a | 12 | 18 | 0 | 7 | 1 | 4 | 12 | 0 | 0.00 |  |  | 34497 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (13080) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 4.3170694s vs 289.3762ms for a quarter of the depth (x14.9; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 43.83s


    Finished `test` profile [optimized + debuginfo] target(s) in 1.09s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-AHwXoW\tests\immutable.test.ts:4:38)
      at Test.runInAsyncScope (node:internal/test_runner/test:897:14)
      at Test.run (node:internal/test_runner/test:1447:25)
      at Test.start (node:internal/test_runner/test:1307:17)
      at startSubtestAfterBootstrap (node:internal/test_runner/harness:358:17) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 0,
    expected: 42,
    operator: 'strictEqual',
    diff: 'simple'
  }
