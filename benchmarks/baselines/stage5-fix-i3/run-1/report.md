# Benchmark report — s5-i3-b1

Date: 2026-12-17T12:51:38.323Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 859235/13171/790528 | n/a | 40 | 60 | 1 | 19 | 0 | 0 | 40 | 0 | 0.00 |  |  | 396918 |
| hard-ext-01 | hard | PASS | 764048/11347/746368 | n/a | 40 | 49 | 0 | 7 | 5 | 6 | 40 | 0 | 0.00 |  |  | 122372 |
| hard-resume-01 | hard | PASS | 106732/3612/99712 | n/a | 20 | 35 | 3 | 20 | 3 | 4 | 20 | 0 | 0.25 |  |  | 50064 |
| medium-01 | medium | PASS | 203935/4559/188672 | n/a | 20 | 36 | 0 | 20 | 1 | 7 | 20 | 0 | 0.00 |  |  | 47461 |
| medium-02 | medium | PASS | 165645/5604/157824 | n/a | 20 | 34 | 0 | 18 | 3 | 8 | 20 | 0 | 0.00 |  |  | 56405 |
| medium-03 | medium | FAIL | 147069/5357/139520 | n/a | 20 | 24 | 1 | 6 | 0 | 6 | 20 | 0 | 0.00 |  |  | 58264 |
| small-01 | small | PASS | 62667/1715/56960 | n/a | 12 | 22 | 0 | 6 | 1 | 2 | 12 | 0 | 0.00 |  |  | 31241 |
| small-02 | small | PASS | 49038/2376/46208 | n/a | 12 | 16 | 1 | 4 | 1 | 2 | 12 | 0 | 0.00 |  |  | 27250 |
| small-03 | small | PASS | 51474/1941/46208 | n/a | 12 | 21 | 0 | 8 | 1 | 1 | 12 | 0 | 0.00 |  |  | 40187 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (9376) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 4.2253022s vs 294.2656ms for a quarter of the depth (x14.4; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 40.94s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.77s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-sLFcHY\tests\immutable.test.ts:4:38)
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
