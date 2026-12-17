# Benchmark report — s5-i2-c2

Date: 2026-12-17T11:45:37.375Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 865727/8751/763260 | n/a | 40 | 71 | 8 | 26 | 0 | 0 | 40 | 0 | 0.00 |  |  | 308474 |
| hard-ext-01 | hard | PASS | 1173505/21818/1130112 | n/a | 40 | 53 | 1 | 14 | 2 | 7 | 40 | 0 | 0.00 |  |  | 164872 |
| hard-resume-01 | hard | PASS | 602131/9447/576768 | n/a | 42 | 65 | 10 | 29 | 5 | 6 | 42 | 0 | 0.32 |  |  | 95797 |
| medium-01 | medium | PASS | 163187/5756/152576 | n/a | 20 | 34 | 0 | 13 | 1 | 5 | 20 | 0 | 0.00 |  |  | 55869 |
| medium-02 | medium | PASS | 132728/4459/125056 | n/a | 20 | 28 | 0 | 13 | 5 | 4 | 20 | 0 | 0.00 |  |  | 39819 |
| medium-03 | medium | FAIL | 128337/4815/120576 | n/a | 20 | 30 | 0 | 11 | 0 | 3 | 20 | 0 | 0.00 |  |  | 41111 |
| small-01 | small | PASS | 53719/2192/46592 | n/a | 12 | 18 | 0 | 4 | 1 | 2 | 12 | 0 | 0.00 |  |  | 29990 |
| small-02 | small | FAIL | 52376/1883/46080 | n/a | 12 | 17 | 0 | 6 | 1 | 4 | 12 | 0 | 0.00 |  |  | 26527 |
| small-03 | small | PASS | 40341/1181/36992 | n/a | 12 | 17 | 0 | 6 | 1 | 5 | 12 | 0 | 0.00 |  |  | 34592 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (29764) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 3.6293217s vs 293.7811ms for a quarter of the depth (x12.4; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 47.38s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.65s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-PhbC6A\tests\immutable.test.ts:4:38)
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

### small-02
- ✗ parse-tests (test-passes): exit 1
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-small-02-lkdEbJ\tests\parse.test.ts:6:38)
      at Test.runInAsyncScope (node:internal/test_runner/test:897:14)
      at Test.run (node:internal/test_runner/test:1447:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:1019:18)
      at Test.postRun (node:internal/test_runner/test:1587:19)
      at Test.run (node:internal/test_runner/test:1512:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:1019:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 0,
    expected: null,
    operator: 'strictEqual',
    diff: 'simple'
  }
