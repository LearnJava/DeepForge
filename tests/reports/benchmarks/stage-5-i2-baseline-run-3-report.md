# Benchmark report — s5-i2-b3

Date: 2026-12-17T11:18:14.914Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 595655/5216/504192 | n/a | 32 | 47 | 6 | 16 | 0 | 0 | 32 | 0 | 0.00 |  |  | 490046 |
| hard-ext-01 | hard | PASS | 796350/12820/777600 | n/a | 40 | 46 | 0 | 9 | 4 | 5 | 40 | 0 | 0.00 |  |  | 150036 |
| hard-resume-01 | hard | PASS | 229092/8611/219008 | n/a | 27 | 47 | 7 | 21 | 4 | 8 | 27 | 0 | 0.24 |  |  | 102087 |
| medium-01 | medium | PASS | 207734/5662/196480 | n/a | 20 | 34 | 2 | 19 | 1 | 6 | 20 | 0 | 0.00 |  |  | 60960 |
| medium-02 | medium | PASS | 155129/5061/146944 | n/a | 20 | 33 | 0 | 15 | 3 | 5 | 20 | 0 | 0.00 |  |  | 53457 |
| medium-03 | medium | FAIL | 111445/4661/100736 | n/a | 12 | 16 | 1 | 5 | 0 | 4 | 12 | 0 | 0.00 | YES |  | 40097 |
| small-01 | small | PASS | 63653/1794/58496 | n/a | 12 | 22 | 0 | 8 | 1 | 2 | 12 | 0 | 0.00 |  |  | 28610 |
| small-02 | small | PASS | 64894/1663/58880 | n/a | 12 | 17 | 0 | 8 | 1 | 4 | 12 | 0 | 0.00 |  |  | 25469 |
| small-03 | small | PASS | 41162/1399/38016 | n/a | 12 | 19 | 0 | 9 | 1 | 5 | 12 | 0 | 0.00 |  |  | 35703 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (22260) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 4.5675107s vs 307.0624ms for a quarter of the depth (x14.9; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 38.56s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.78s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-9qDBKL\tests\immutable.test.ts:4:38)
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
