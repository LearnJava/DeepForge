# Benchmark report — baseline-run1

Date: 2026-12-16T12:16:28.685Z · Node v26.13.0 · tasks: 9

| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-ext-01 | hard | PASS | 895958/17278/871424 | n/a | 40 | 50 | 0 | 13 | 2 | 5 | 40 | 0 | 0.00 |  |  | 159222 |
| hard-lumen-01 | hard | FAIL | 1138333/7070/1103360 | n/a | 40 | 50 | 1 | 9 | 0 | 0 | 40 | 0 | 0.00 |  |  | 1499731 |
| hard-resume-01 | hard | PASS | 114812/4836/106112 | n/a | 17 | 31 | 0 | 15 | 3 | 5 | 17 | 0 | 0.00 |  |  | 762102 |
| medium-01 | medium | PASS | 144002/4015/134016 | n/a | 20 | 35 | 0 | 17 | 1 | 3 | 20 | 0 | 0.00 |  |  | 127923 |
| medium-02 | medium | PASS | 198590/5383/186240 | n/a | 20 | 31 | 0 | 15 | 4 | 4 | 20 | 0 | 0.00 |  |  | 78243 |
| medium-03 | medium | FAIL | 54678/3453/46208 | n/a | 11 | 16 | 1 | 4 | 0 | 4 | 11 | 0 | 0.00 | YES |  | 61097 |
| small-01 | small | PASS | 45585/2244/41472 | n/a | 12 | 21 | 0 | 6 | 1 | 11 | 12 | 0 | 0.00 |  |  | 77609 |
| small-02 | small | FAIL | 38377/1870/35328 | n/a | 12 | 17 | 0 | 6 | 2 | 4 | 12 | 0 | 0.00 |  |  | 42536 |
| small-03 | small | PASS | 48249/1717/43264 | n/a | 12 | 18 | 0 | 8 | 1 | 6 | 12 | 0 | 0.00 |  |  | 89880 |

## Failures

### hard-lumen-01
- ✗ lumen-crates-tests (test-passes): exit 1
Compiling lumen-av1 v0.5.0 (C:\Users\KONSTA~1\AppData\Local\Temp\deepforge-bench-hard-lumen-01-uvnI3F\crates\engine\av1)
   Compiling dpi v0.1.2
   Compiling slotmap v1.1.1
   Compiling fnv v1.0.7
   Compiling glutin-winit v0.5.0
   Compiling glutin v0.32.3
   Compiling imgref v1.12.1
   Compiling glow v0.13.1
   Compiling lumen-font v0.5.0 (C:\Users\KONSTA~1\AppData\Local\Temp\deepforge-bench-hard-lumen-01-uvnI3F\crates\engine\font)
   Compiling winit v0.30.13
   Compiling femtovg v0.9.2
   Compiling lumen-image v0.5.0 (C:\Users\KONSTA~1\AppData\Local\Temp\deepforge-bench-hard-lumen-01-uvnI3F\crates\engine\image)
   Compiling lumen-layout v0.5.0 (C:\Users\KONSTA~1\AppData\Local\Temp\deepforge-bench-hard-lumen-01-uvnI3F\crates\engine\layout)
   Compiling lumen-paint v0.5.0 (C:\Users\KONSTA~1\AppData\Local\Temp\deepforge-bench-hard-lumen-01-uvnI3F\crates\engine\paint)

### medium-03
- ✗ immutable-test (test-passes): exit 1
  
  0 !== 42
  
      at TestContext.<anonymous> (C:\Users\KONSTA~1\AppData\Local\Temp\deepforge-bench-medium-03-vAd219\tests\immutable.test.ts:4:38)
      at Test.runInAsyncScope (node:async_hooks:226:14)
      at Test.run (node:internal/test_runner/test:1402:25)
      at Test.start (node:internal/test_runner/test:1262:17)
      at startSubtestAfterBootstrap (node:internal/test_runner/harness:387:17) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 0,
    expected: 42,
    operator: 'strictEqual',
    diff: 'simple'
  }

### small-02
- ✗ parse-tests (test-passes): exit 1
  
      at TestContext.<anonymous> (C:\Users\KONSTA~1\AppData\Local\Temp\deepforge-bench-small-02-p84wiV\tests\parse.test.ts:6:38)
      at Test.runInAsyncScope (node:async_hooks:226:14)
      at Test.run (node:internal/test_runner/test:1402:25)
      at Test.processPendingSubtests (node:internal/test_runner/test:974:18)
      at Test.postRun (node:internal/test_runner/test:1542:19)
      at Test.run (node:internal/test_runner/test:1467:12)
      at async Test.processPendingSubtests (node:internal/test_runner/test:974:7) {
    generatedMessage: true,
    code: 'ERR_ASSERTION',
    actual: 0,
    expected: null,
    operator: 'strictEqual',
    diff: 'simple'
  }
