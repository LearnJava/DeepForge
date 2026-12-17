# Benchmark report — s5-i3-b3

Date: 2026-12-17T13:22:44.090Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 945901/14744/896000 | n/a | 40 | 50 | 0 | 20 | 0 | 0 | 40 | 0 | 0.00 |  |  | 295482 |
| hard-ext-01 | hard | PASS | 1003411/16998/978816 | n/a | 40 | 42 | 0 | 11 | 2 | 4 | 40 | 0 | 0.00 |  |  | 142321 |
| hard-resume-01 | hard | PASS | 508476/14782/488832 | n/a | 42 | 61 | 5 | 25 | 5 | 2 | 42 | 0 | 0.30 |  |  | 113941 |
| medium-01 | medium | PASS | 175020/5483/162816 | n/a | 20 | 37 | 0 | 21 | 1 | 2 | 20 | 0 | 0.00 |  |  | 46910 |
| medium-02 | medium | PASS | 137895/5379/129792 | n/a | 20 | 32 | 0 | 13 | 5 | 3 | 20 | 0 | 0.00 |  |  | 56753 |
| medium-03 | medium | FAIL | 194826/7235/184704 | n/a | 20 | 35 | 0 | 6 | 5 | 1 | 20 | 0 | 0.00 |  |  | 55050 |
| small-01 | small | PASS | 49960/2253/46848 | n/a | 12 | 20 | 0 | 5 | 1 | 8 | 12 | 0 | 0.00 |  |  | 40909 |
| small-02 | small | PASS | 71747/2312/65792 | n/a | 12 | 16 | 0 | 4 | 1 | 6 | 12 | 0 | 0.00 |  |  | 29563 |
| small-03 | small | PASS | 44694/1982/41728 | n/a | 12 | 25 | 0 | 8 | 1 | 11 | 12 | 0 | 0.00 |  |  | 44893 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (11560) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 5.2378804s vs 328.6858ms for a quarter of the depth (x15.9; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 57.92s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.87s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-CnHO7J\tests\immutable.test.ts:4:38)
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
