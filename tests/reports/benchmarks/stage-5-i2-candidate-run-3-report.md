# Benchmark report — s5-i2-c3

Date: 2026-12-17T11:59:28.482Z · Node v26.15.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-lumen-01 | hard | FAIL | 948327/13718/857596 | n/a | 40 | 65 | 8 | 25 | 0 | 0 | 40 | 0 | 0.00 |  |  | 383941 |
| hard-ext-01 | hard | PASS | 911881/18537/888320 | n/a | 40 | 51 | 0 | 9 | 2 | 6 | 40 | 0 | 0.00 |  |  | 136679 |
| hard-resume-01 | hard | PASS | 162975/5262/152192 | n/a | 21 | 33 | 4 | 17 | 3 | 4 | 21 | 0 | 0.31 |  |  | 60767 |
| medium-01 | medium | PASS | 145402/4360/134400 | n/a | 20 | 33 | 0 | 16 | 2 | 6 | 20 | 0 | 0.00 |  |  | 49397 |
| medium-02 | medium | PASS | 174888/6173/163712 | n/a | 20 | 32 | 0 | 15 | 3 | 5 | 20 | 0 | 0.00 |  |  | 54159 |
| medium-03 | medium | FAIL | 72448/4183/65536 | n/a | 13 | 18 | 0 | 5 | 0 | 6 | 13 | 0 | 0.00 | YES |  | 44067 |
| small-01 | small | FAIL | 41044/1624/37888 | n/a | 12 | 15 | 0 | 4 | 0 | 2 | 12 | 0 | 0.00 |  |  | 24300 |
| small-02 | small | FAIL | 47344/1694/43776 | n/a | 12 | 15 | 1 | 5 | 1 | 4 | 12 | 0 | 0.00 |  |  | 25856 |
| small-03 | small | PASS | 42690/1971/39040 | n/a | 12 | 23 | 0 | 8 | 1 | 9 | 12 | 0 | 0.00 |  |  | 44411 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 101

thread 'box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline' (7372) panicked at crates\engine\layout\src\box_tree\tests\block_flow_trampoline.rs:226:9:
a 200000-deep margin-collapse chain took 4.3250231s vs 278.2857ms for a quarter of the depth (x15.5; linear is ~x4, quadratic ~x16) — looks like the BUG-1026 O(depth²) margin-collapse walk regressed
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace


failures:
    box_tree::tests::block_flow_trampoline::deep_chain_with_margins_collapses_through_the_trampoline

test result: FAILED. 6202 passed; 1 failed; 6 ignored; 0 measured; 0 filtered out; finished in 34.78s


    Finished `test` profile [optimized + debuginfo] target(s) in 0.73s
     Running unittests src\lib.rs (D:\RustProjects\lumen-browser\.claude\bench-target\debug\deps\lumen_layout-cdd3f738c91c467e.exe)
error: test failed, to rerun pass `-p lumen-layout --lib`

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-medium-03-UqHwEz\tests\immutable.test.ts:4:38)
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

### small-01
- ✗ range-tests (test-passes): exit 1
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-small-01-z2Xrmj\tests\range.test.ts:6:36)
      at Test.runInAsyncScope (node:internal/test_runner/test:897:14)
      at Test.run (node:internal/test_runner/test:1447:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:1019:18)
      at Test.postRun (node:internal/test_runner/test:1587:19)
      at Test.run (node:internal/test_runner/test:1512:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:1019:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: [ 0, 1 ],
    expected: [ 0, 1, 2 ],
    operator: 'deepStrictEqual',
    diff: 'simple'
  }
- ✗ inclusive-marker (file-contains): src/range.ts does not contain "<="

### small-02
- ✗ parse-tests (test-passes): exit 1
  
      at TestContext.<anonymous> (D:\Temp\deepforge-bench-small-02-iz0tEC\tests\parse.test.ts:6:38)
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
