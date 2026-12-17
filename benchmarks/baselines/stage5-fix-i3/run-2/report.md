# Benchmark report — s5-i3-b2

Date: 2026-12-17T13:08:50.299Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 744324/9297/658172 | n/a | 40 | 62 | 7 | 28 | 0 | 0 | 40 | 0 | 0.00 |  |  | 497197 |
| hard-ext-01 | hard | PASS | 765245/11532/745728 | n/a | 40 | 51 | 0 | 18 | 2 | 5 | 40 | 0 | 0.00 |  |  | 119191 |
| hard-resume-01 | hard | PASS | 462178/13680/426240 | n/a | 31 | 52 | 4 | 18 | 5 | 3 | 31 | 0 | 0.29 |  |  | 110807 |
| medium-01 | medium | PASS | 165493/6883/151040 | n/a | 20 | 38 | 0 | 18 | 1 | 9 | 20 | 0 | 0.00 |  |  | 68505 |
| medium-02 | medium | PASS | 158535/6401/151296 | n/a | 20 | 33 | 0 | 17 | 3 | 6 | 20 | 0 | 0.00 |  |  | 56322 |
| medium-03 | medium | FAIL | 140365/5425/131840 | n/a | 18 | 23 | 0 | 7 | 0 | 6 | 18 | 0 | 0.00 | YES |  | 55417 |
| small-01 | small | PASS | 86721/3952/78336 | n/a | 12 | 17 | 0 | 3 | 1 | 3 | 12 | 0 | 0.00 |  |  | 37997 |
| small-02 | small | PASS | 54015/2331/48640 | n/a | 12 | 17 | 0 | 4 | 1 | 4 | 12 | 0 | 0.00 |  |  | 37865 |
| small-03 | small | PASS | 39818/1301/36864 | n/a | 12 | 18 | 0 | 7 | 1 | 2 | 12 | 0 | 0.00 |  |  | 40383 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (23760) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 4.7204316s vs 307.6829ms for a quarter of the depth (x15.3; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 43.42s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.74s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-T3E1oB\tests\immutable.test.ts:4:38)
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
