import sqlite3, sys
sys.stdout.reconfigure(encoding="utf-8")
db = sqlite3.connect(r"D:\RustProjects\lumen-browser\.claude\worktrees\p1-work\target\dev-release\data\workspaces.db")
print("journal:", db.execute("PRAGMA journal_mode").fetchone())
print("rows:", db.execute("SELECT id,name,color,position FROM workspaces").fetchall())
print("schema:", db.execute("SELECT sql FROM sqlite_master WHERE name='workspaces'").fetchone())
