# Benchmark report — s5-i3-c5

Date: 2026-12-17T14:34:58.871Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 814815/21786/756096 | n/a | 40 | 54 | 0 | 23 | 0 | 2 | 40 | 0 | 0.00 |  |  | 381265 |
| hard-ext-01 | hard | PASS | 911897/17356/888576 | n/a | 40 | 48 | 0 | 11 | 2 | 10 | 40 | 0 | 0.00 |  |  | 180213 |
| hard-resume-01 | hard | PASS | 128548/3984/121984 | n/a | 24 | 41 | 4 | 20 | 3 | 7 | 24 | 0 | 0.50 |  |  | 63718 |
| medium-01 | medium | PASS | 191941/4817/180352 | n/a | 20 | 41 | 0 | 17 | 1 | 6 | 20 | 0 | 0.00 |  |  | 59875 |
| medium-02 | medium | PASS | 172394/6413/161664 | n/a | 20 | 35 | 0 | 14 | 4 | 4 | 20 | 0 | 0.00 |  |  | 54153 |
| medium-03 | medium | FAIL | 92853/4018/86656 | n/a | 16 | 21 | 0 | 6 | 0 | 2 | 16 | 0 | 0.00 | YES |  | 39422 |
| small-01 | small | PASS | 46674/2449/41984 | n/a | 12 | 22 | 0 | 5 | 1 | 9 | 12 | 0 | 0.00 |  |  | 63306 |
| small-02 | small | PASS | 48800/1951/43648 | n/a | 11 | 17 | 0 | 5 | 1 | 5 | 11 | 0 | 0.00 |  |  | 35027 |
| small-03 | small | PASS | 54300/2016/48640 | n/a | 12 | 17 | 0 | 4 | 1 | 3 | 12 | 0 | 0.00 |  |  | 48158 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (27044) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 4.6892319s vs 350.1741ms for a quarter of the depth (x13.4; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 42.86s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.75s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-wWF50t\tests\immutable.test.ts:4:38)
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
