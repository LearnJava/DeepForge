# Benchmark report — s5-i2-c1

Date: 2026-12-17T11:32:09.427Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 343520/5707/246912 | n/a | 22 | 37 | 11 | 22 | 0 | 0 | 22 | 0 | 0.00 |  |  | 337097 |
| hard-ext-01 | hard | PASS | 958018/21160/935040 | n/a | 40 | 44 | 0 | 5 | 2 | 6 | 40 | 0 | 0.00 |  |  | 155701 |
| hard-resume-01 | hard | PASS | 121045/4952/113280 | n/a | 21 | 38 | 4 | 18 | 3 | 7 | 21 | 0 | 0.29 |  |  | 66176 |
| medium-01 | medium | PASS | 166315/5659/155392 | n/a | 20 | 36 | 0 | 13 | 1 | 5 | 20 | 0 | 0.00 |  |  | 54551 |
| medium-02 | medium | PASS | 170140/5840/158592 | n/a | 20 | 34 | 0 | 14 | 4 | 5 | 20 | 0 | 0.00 |  |  | 55058 |
| medium-03 | medium | FAIL | 206665/5480/194816 | n/a | 20 | 30 | 0 | 13 | 0 | 5 | 20 | 0 | 0.00 |  |  | 57555 |
| small-01 | small | PASS | 41951/1614/37760 | n/a | 12 | 14 | 0 | 4 | 1 | 4 | 12 | 0 | 0.00 |  |  | 30155 |
| small-02 | small | PASS | 75743/2414/68864 | n/a | 12 | 20 | 0 | 5 | 1 | 5 | 12 | 0 | 0.00 |  |  | 34409 |
| small-03 | small | PASS | 43831/1150/40320 | n/a | 12 | 16 | 0 | 6 | 1 | 3 | 12 | 0 | 0.00 |  |  | 33074 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (31112) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 4.7165288s vs 326.2882ms for a quarter of the depth (x14.5; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 39.34s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.74s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-cRD4qW\tests\immutable.test.ts:4:38)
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
