# Benchmark report — s5-i2-c4

Date: 2026-12-17T12:17:33.531Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 715926/18260/618368 | n/a | 37 | 67 | 10 | 26 | 0 | 0 | 37 | 0 | 0.00 |  |  | 629449 |
| hard-ext-01 | hard | PASS | 940090/16150/915968 | n/a | 40 | 44 | 0 | 9 | 2 | 7 | 40 | 0 | 0.00 |  |  | 150589 |
| hard-resume-01 | hard | PASS | 85473/4687/79488 | n/a | 16 | 28 | 5 | 15 | 3 | 2 | 16 | 0 | 0.50 |  |  | 55503 |
| medium-01 | medium | PASS | 202873/7382/187264 | n/a | 20 | 37 | 0 | 17 | 5 | 3 | 20 | 0 | 0.00 |  |  | 55961 |
| medium-02 | medium | PASS | 164105/5428/154880 | n/a | 20 | 35 | 0 | 18 | 3 | 3 | 20 | 0 | 0.00 |  |  | 47354 |
| medium-03 | medium | FAIL | 51457/2176/46592 | n/a | 11 | 15 | 0 | 6 | 0 | 3 | 11 | 0 | 0.00 | YES |  | 26563 |
| small-01 | small | PASS | 64591/2147/59648 | n/a | 12 | 21 | 0 | 6 | 1 | 5 | 12 | 0 | 0.00 |  |  | 36310 |
| small-02 | small | PASS | 58106/2935/54784 | n/a | 12 | 19 | 0 | 6 | 1 | 5 | 12 | 0 | 0.00 |  |  | 40663 |
| small-03 | small | PASS | 39777/1247/36736 | n/a | 12 | 16 | 0 | 5 | 1 | 5 | 12 | 0 | 0.00 |  |  | 32583 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (680) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 3.7763716s vs 279.3749ms for a quarter of the depth (x13.5; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 44.34s


    Finished `test` profile [optimized + debuginfo] target(s) in 13.20s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-17Wc5Q\tests\immutable.test.ts:4:38)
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
