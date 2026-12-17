import sys
sys.stdout.reconfigure(encoding="utf-8")
t=open(r'D:\TypescriptProjects\DeepForge\.claude-manager\logs\DeepForge_S2-20261217-032511.250657.md',encoding='utf-8').read()
for line in t.splitlines():
    if line.startswith('- `03:2') and ('**tool**' in line or '**text**' in line or '**system**' in line):
        print(line[:600])
