import glob, re, sys, os
sys.stdout.reconfigure(encoding='utf-8')
fs = sorted(glob.glob(r'D:/TypescriptProjects/DeepForge/.claude-manager/logs/*.md'), key=os.path.getmtime)[-25:]
for f in fs:
    s = open(f, encoding='utf-8').read()
    m = re.search(r'Current task: (.*)', s)
    q = re.findall(r'"question": "([^"]*)"', s)
    print(os.path.basename(f), '|', (m.group(1)[:45] if m else '?'), '|', (q[-1][:130] if q else '?'))
