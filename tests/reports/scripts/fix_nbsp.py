import sys
sys.stdout.reconfigure(encoding="utf-8")
p = r"D:\GoProjects\agentforge\web\src\lib\sessions.test.ts"
s = open(p, encoding="utf-8", newline="").read()
old = "'1 000 ток. · $5'"
new = "'1\xa0000 ток. · $5'"
assert s.count(old) == 1, s.count(old)
open(p, "w", encoding="utf-8", newline="").write(s.replace(old, new))
print("nbsp restored")
