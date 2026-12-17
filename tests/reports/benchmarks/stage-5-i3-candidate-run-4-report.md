# Benchmark report — s5-i3-c4

Date: 2026-12-17T14:19:26.311Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 809208/10665/730112 | n/a | 40 | 59 | 2 | 24 | 0 | 0 | 40 | 0 | 0.00 |  |  | 287566 |
| hard-ext-01 | hard | PASS | 890063/16855/865536 | n/a | 39 | 45 | 0 | 9 | 2 | 6 | 39 | 0 | 0.00 |  |  | 146846 |
| hard-resume-01 | hard | PASS | 373427/8355/355456 | n/a | 35 | 60 | 7 | 27 | 6 | 2 | 35 | 0 | 0.35 |  |  | 84077 |
| medium-01 | medium | PASS | 154714/4646/147072 | n/a | 20 | 35 | 0 | 18 | 3 | 5 | 20 | 0 | 0.00 |  |  | 52190 |
| medium-02 | medium | PASS | 143809/4352/136192 | n/a | 20 | 30 | 0 | 11 | 3 | 6 | 20 | 0 | 0.00 |  |  | 47756 |
| medium-03 | medium | FAIL | 129760/6209/122240 | n/a | 20 | 27 | 0 | 6 | 0 | 4 | 20 | 0 | 0.00 |  |  | 58190 |
| small-01 | small | PASS | 45809/1680/41856 | n/a | 12 | 17 | 0 | 5 | 1 | 2 | 12 | 0 | 0.00 |  |  | 23925 |
| small-02 | small | PASS | 69629/2042/64768 | n/a | 12 | 14 | 0 | 4 | 2 | 1 | 12 | 0 | 0.00 |  |  | 26198 |
| small-03 | small | PASS | 45026/1400/41984 | n/a | 12 | 21 | 0 | 9 | 1 | 6 | 12 | 0 | 0.00 |  |  | 38000 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (23960) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 3.5041192s vs 273.8632ms for a quarter of the depth (x12.8; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 37.30s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.68s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-I0s1XN\tests\immutable.test.ts:4:38)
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
