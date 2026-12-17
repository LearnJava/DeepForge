import sys, pathlib
sys.stdout.reconfigure(encoding="utf-8")
p = pathlib.Path("docs/state/BUGS.md")
raw = p.read_text(encoding="utf-8", newline="")
row = ("| [BUG-1887](https://github.com/LearnJava/lumen-browser/issues/350) | OPEN | js "
       "(`crates/js/src/v8_runtime/install/platform.rs:2217` — `_lumen_get_computed_value`) | "
       "`getComputedStyle(el).getPropertyValue('--x')` отдаёт `\"\"` для любого пользовательского свойства — "
       "и авторского, и внедрённого шеллом: карта резолвнутых значений computed-стиля не несёт "
       "`ComputedStyle::custom_props`, а отдельной ветки `--*` (такая есть у inline-стиля — "
       "`_lumen_get_custom_property`, `crates/js/src/typed_om_api.rs:953`) у computed-пути нет. "
       "Измерено живой пробой 2026-12-11 (`scripts/prism19_live_probe.py`): `--probe` из `<style>` и "
       "`--lumen-link-ws` читаются пустыми, `color` той же ссылки — нормально. Мешает сайтам на CSS-токенах; "
       "приёмка цветов PRISM-19 из-за этого читает пиксели снимка, а не стиль. |\n")
tail = raw if raw.endswith("\n") else raw + "\n"
p.write_text(tail + row, encoding="utf-8", newline="")
print("appended; lines:", (tail + row).count("\n"))
