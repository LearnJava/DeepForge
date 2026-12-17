import os, sys
sys.stdout.reconfigure(encoding="utf-8")
root = r"D:\Temp\opencode\nextera\nextera-scout"
for sub in ["skills", "agents", "outline", "chats", "raw", "projera"]:
    base = os.path.join(root, sub)
    print(f"===== {sub}")
    for dp, dn, fn in os.walk(base):
        if "Архитектура платформы" in dp or "Release" in dp:
            continue
        rel = os.path.relpath(dp, root)
        files = sorted(fn)
        if files:
            print(f"  [{rel}] ({len(files)})")
            for f in files[:40]:
                sz = os.path.getsize(os.path.join(dp, f))
                print(f"    {sz:8d}  {f}")
            if len(files) > 40:
                print(f"    ... +{len(files)-40} more")
# outline Архитектура платформы: names only + sizes
arch = os.path.join(root, "outline", "Архитектура платформы")
print("===== outline/Архитектура платформы")
for f in sorted(os.listdir(arch)):
    sz = os.path.getsize(os.path.join(arch, f))
    print(f"{sz:8d}  {f}")
