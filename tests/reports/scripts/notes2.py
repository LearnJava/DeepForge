import sys, pathlib
sys.stdout.reconfigure(encoding="utf-8")
p = pathlib.Path("docs/how-it-works/chrome-contract-notes.tsv")
raw = p.read_text(encoding="utf-8", newline="")
rows = [
 ("id","prismLinkPeekClose","Кнопка «Закрыть» Peek-карточки ссылки"),
 ("id","prismLinkPeekOpen","Кнопка «Открыть» Peek-карточки ссылки — ведёт адрес в той вкладке, где ссылка наведена"),
]
for r in rows:
    line = "\t".join(r)
    if line not in raw:
        raw = raw if raw.endswith("\n") else raw + "\n"
        raw += line + "\n"
p.write_text(raw, encoding="utf-8", newline="")
print("ok")
