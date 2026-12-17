# Benchmark report — s5-i3-c3

Date: 2026-12-17T14:06:32.672Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 805781/13315/729212 | n/a | 40 | 62 | 2 | 24 | 0 | 0 | 40 | 0 | 0.00 |  |  | 389663 |
| hard-ext-01 | hard | PASS | 976847/20250/953728 | n/a | 40 | 45 | 0 | 11 | 2 | 7 | 40 | 0 | 0.00 |  |  | 168293 |
| hard-resume-01 | hard | PASS | 169880/5263/162176 | n/a | 27 | 45 | 6 | 16 | 3 | 7 | 27 | 0 | 0.45 |  |  | 73596 |
| medium-01 | medium | PASS | 219158/5431/203392 | n/a | 20 | 39 | 0 | 16 | 1 | 2 | 20 | 0 | 0.00 |  |  | 54831 |
| medium-02 | medium | PASS | 244653/7357/226816 | n/a | 20 | 39 | 0 | 17 | 4 | 2 | 20 | 0 | 0.00 |  |  | 56410 |
| medium-03 | medium | FAIL | 149795/7440/141952 | n/a | 18 | 25 | 0 | 5 | 1 | 5 | 18 | 0 | 0.00 | YES |  | 61640 |
| small-01 | small | PASS | 74794/2779/68096 | n/a | 12 | 22 | 1 | 4 | 1 | 4 | 12 | 0 | 0.00 |  |  | 47813 |
| small-02 | small | FAIL | 71465/2122/65664 | n/a | 12 | 18 | 0 | 6 | 0 | 5 | 12 | 0 | 0.00 |  |  | 26846 |
| small-03 | small | PASS | 39925/1250/37248 | n/a | 12 | 16 | 0 | 5 | 1 | 2 | 12 | 0 | 0.00 |  |  | 32121 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (15500) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 3.8914066s vs 332.9519ms for a quarter of the depth (x11.7; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 40.34s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.77s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-MIBV7R\tests\immutable.test.ts:4:38)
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
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-small-02-xoeAzu\tests\parse.test.ts:6:38)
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
