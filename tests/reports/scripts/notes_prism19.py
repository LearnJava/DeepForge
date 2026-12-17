import sys, pathlib
sys.stdout.reconfigure(encoding="utf-8")
p = pathlib.Path("docs/how-it-works/chrome-contract-notes.tsv")
raw = p.read_text(encoding="utf-8", newline="")
rows = [
 ("id","prismLinkPeek","Peek-карточка ссылки «Призмы»: у курсора после задержки наведения или сразу с Alt; «Закрыть»/«Открыть», Esc и увод снимают"),
 ("id","prismLinkPeekTitle","Название ссылки в Peek-карточке: title/текст <a>, иначе адрес"),
 ("id","prismLinkPeekUrl","Адрес, куда ведёт ссылка, в Peek-карточке"),
 ("id","prismLinkPeekWs","Пространство, где откроется ссылка, — цветом пространства (та же пара, что у половин подчёркивания)"),
 ("id","prismLinkPeekAcct","Аккаунт вкладки, где откроется ссылка, — цветом аккаунта; без аккаунта серый"),
 ("action","close-link-peek","Закрыть Peek-карточку ссылки (та же кнопка, что Esc)"),
 ("action","open-link-peek","Открыть ссылку из Peek-карточки в той вкладке, где она наведена"),
]
if not raw.endswith("\n"):
    raw += "\n"
p.write_text(raw + "".join("\t".join(r) + "\n" for r in rows), encoding="utf-8", newline="")
print("appended", len(rows))
