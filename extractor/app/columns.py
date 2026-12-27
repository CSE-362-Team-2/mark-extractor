"""Source-column discovery and row-aligned spreadsheet previews.

The review's row geometry stays the anchor: a blank cell in an added column
cannot move values onto another student. Source words and original readings
are retained when users edit the spreadsheet preview.
"""
from __future__ import annotations

import re
from dataclasses import asdict

from .extract import detect_grid, group_lines, normalize, number
from .models import Document, ExportColumn, InvalidRequest, Page, Record


def default_columns(document: Document) -> list[ExportColumn]:
    def regions(field):
        return {str(p.number): (getattr(p.layout, field)[0], p.layout.top,
                                getattr(p.layout, field)[1], p.layout.bottom)
                for p in document.pages if p.layout}
    return [ExportColumn("roll", "Roll", "text", "roll", regions("roll")),
            ExportColumn("marks", "Marks", "number", "mark", regions("mark"))]


def region_for(column: ExportColumn, page: Page):
    return column.regions.get(str(page.number))


def read_cell(page: Page, box, kind: str) -> str:
    words = [w for w in page.words if box[0] < w.cx < box[2] and box[1] <= w.cy < box[3]]
    if kind == "number":
        compact = normalize("".join(w.text for line in group_lines(words) for w in line))
        if number(compact) is not None or re.fullmatch(r"[-–—]+", compact):
            return compact
    return " ".join(w.text for line in group_lines(words) for w in line).strip()


def cell_value(document: Document, row: Record, column: ExportColumn, *, original=False) -> str:
    if column.source == "roll":
        return row.raw_roll if original else row.roll
    if column.source == "mark":
        return row.raw_mark if original else row.mark
    if row.method == "Manual":
        return ""
    page = document.pages[row.page - 1]
    region = region_for(column, page)
    if region is None:
        return ""
    top, bottom = max(row.box[1], region[1]), min(row.box[3], region[3])
    if top >= bottom:
        return ""
    return read_cell(page, (region[0], top, region[2], bottom), column.kind)


def discover_columns(document: Document) -> list[ExportColumn]:
    defaults = default_columns(document)
    if not document.pages:
        return defaults
    grids = {p.number: detect_grid(p) for p in document.pages}
    first = next((p for p in document.pages if len(grids[p.number][0]) >= 3 and p.layout), None)
    if first is None:
        return defaults
    xs, ys = grids[first.number]
    above = [y for y in ys if y < first.layout.top - .002]
    header_top = max(above) if above else max(0, first.layout.top - .07)
    result = []
    used_names: set[str] = set()
    for index, (left, right) in enumerate(zip(xs, xs[1:])):
        center = (left + right) / 2
        builtin = next((c for c in defaults if (r := c.regions.get(str(first.number))) and r[0] <= center <= r[2]), None)
        regions = {}
        for page in document.pages:
            px, _ = grids[page.number]
            bounds = (px[index], px[index + 1]) if len(px) == len(xs) else (left, right)
            regions[str(page.number)] = (bounds[0], page.layout.top if page.layout else first.layout.top,
                                         bounds[1], page.layout.bottom if page.layout else first.layout.bottom)
        if builtin:
            column = ExportColumn(builtin.id, builtin.name, builtin.kind, builtin.source, regions)
        else:
            words = [w for w in first.words if left < w.cx < right and header_top <= w.cy < first.layout.top]
            # PDF words preserve encoded reading order, including rotated headers.
            name = re.sub(r"\s+", " ", " ".join(w.text for w in words)).strip() or f"Column {index + 1}"
            name = name[:80]
            kind = "text"
            probe = ExportColumn(f"source-{index}", name, "text", "region", regions)
            samples = [cell_value(document, row, probe) for row in document.records[:20]]
            nonblank = [value for value in samples if value]
            if not re.search(r"roll|name|\bid\b|number", name, re.I) and nonblank:
                if sum(number(value.replace(" ", "")) is not None for value in nonblank) / len(nonblank) >= .8:
                    kind = "number"
            column = ExportColumn(probe.id, name, kind, "region", regions)
        base = column.name
        suffix = 2
        while column.name.casefold() in used_names:
            column.name = f"{base[:74]} ({suffix})"
            suffix += 1
        used_names.add(column.name.casefold())
        result.append(column)
    for default in defaults:
        if not any(c.id == default.id for c in result):
            result.append(default)
    # Custom source regions remain available when a saved selection is reopened.
    for saved in document.export_columns or []:
        if not any(c.id == saved.id for c in result):
            result.append(saved)
    return result


def check_columns(columns: list[ExportColumn], page_count: int) -> None:
    if not 1 <= len(columns) <= 32:
        raise InvalidRequest("Select between 1 and 32 columns.")
    if len({c.id for c in columns}) != len(columns):
        raise InvalidRequest("Each selected column must be unique.")
    if any(not 1 <= len(c.name.strip()) <= 80 for c in columns):
        raise InvalidRequest("Every column needs a name of at most 80 characters.")
    if len({c.name.strip().casefold() for c in columns}) != len(columns):
        raise InvalidRequest("Give each column a different name.")
    for source in ("roll", "mark"):
        if sum(c.source == source for c in columns) > 1:
            raise InvalidRequest("Select each built-in column only once.")
    for column in columns:
        if column.source == "region" and not column.regions:
            raise InvalidRequest("Select a source region for this column.")
        for page, box in column.regions.items():
            if not page.isdigit() or not 1 <= int(page) <= page_count:
                raise InvalidRequest("A selected column refers to a page that does not exist.")
            if not (0 <= box[0] < box[2] <= 1 and 0 <= box[1] < box[3] <= 1):
                raise InvalidRequest("Column regions must be inside a source page.")


def table_rows(document: Document, columns: list[ExportColumn], overrides: dict) -> list[dict]:
    result = []
    for row in document.records:
        edits = overrides.get(row.id, {})
        original = {c.id: cell_value(document, row, c, original=True) for c in columns}
        values = {c.id: _edited(c, edits[c.id]) if c.id in edits else cell_value(document, row, c)
                  for c in columns}
        result.append({"id": row.id, "page": row.page, "values": values, "original": original,
                       "method": row.method, "status": row.status, "issues": row.issues})
    return result


def _edited(column: ExportColumn, value: str) -> str:
    return normalize(value) if column.source in {"roll", "mark"} else value.strip()


def table_preview(document: Document, columns: list[ExportColumn] | None = None,
                  overrides: dict | None = None) -> dict:
    if columns is not None:
        check_columns(columns, len(document.pages))
    selected = default_columns(document) if columns is None else columns
    overrides = overrides or {}
    if set(overrides) - {row.id for row in document.records}:
        raise InvalidRequest("The preview contains rows that no longer exist. Reload the preview.")
    ids = {column.id for column in selected}
    if any(set(edits) - ids for edits in overrides.values()):
        raise InvalidRequest("The preview contains edits for an unselected column.")
    return {"columns": [asdict(c) for c in selected], "rows": table_rows(document, selected, overrides),
            "row_count": len(document.records)}
