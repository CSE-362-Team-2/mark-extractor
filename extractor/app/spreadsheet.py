"""Excel and CSV files.

A spreadsheet marksheet becomes pages drawn as a ruled table, with one word per
cell. Column detection, review and re-extraction then work exactly as they do
for a PDF, and the teacher can compare every row with a picture of the sheet.
"""
from __future__ import annotations

import csv
import io
import re
import textwrap
import zipfile
from datetime import date, datetime

import openpyxl
from PIL import Image, ImageDraw, ImageFont

from .extract import ROLL_HEADER, normalize, valid_roll
from .models import InvalidRequest, Page, Word

SPREADSHEETS = {".xlsx", ".csv"}
METHOD = "Spreadsheet"
ROWS_PER_PAGE = 40
MAX_ROWS = 2000
MAX_COLUMNS = 50
MAX_UNPACKED_BYTES = 300 * 1024 * 1024
MAX_CELL = 200
MARGIN = 20

DAMAGED = "Cannot open this spreadsheet. Save it again as .xlsx or .csv and retry."
TOO_LARGE = f"Use a sheet with at most {MAX_ROWS} rows and {MAX_COLUMNS} columns."


def cell_text(value) -> str:
    if value is None:
        return ""
    if isinstance(value, float):
        value = f"{value:.4f}".rstrip("0").rstrip(".")
    elif isinstance(value, (datetime, date)):
        value = value.isoformat()
    return re.sub(r"\s+", " ", str(value).replace("\0", "")).strip()[:MAX_CELL]


def _trim(rows) -> list[list[str]]:
    """Drop empty rows and columns around the table and make every row equally long."""
    kept: list[list[str]] = []
    for index, row in enumerate(rows):
        if index >= MAX_ROWS * 2:
            break
        cells = [cell_text(value) for value in row]
        while cells and not cells[-1]:
            cells.pop()
        kept.append(cells)
    while kept and not kept[-1]:
        kept.pop()
    while kept and not kept[0]:
        kept.pop(0)
    if not kept:
        return []
    width = max(len(row) for row in kept)
    left = min(next(i for i, cell in enumerate(row) if cell) for row in kept if row)
    if len(kept) > MAX_ROWS or width - left > MAX_COLUMNS:
        raise ValueError(TOO_LARGE)
    return [(row + [""] * (width - len(row)))[left:] for row in kept]


def _has_roll_header(rows: list[list[str]]) -> bool:
    return any(ROLL_HEADER.search(cell) for row in rows[:30] for cell in row)


def _never_calculated(data: bytes, title: str) -> bool:
    """True when the sheet has formulas but not one saved result.

    Some programs save formulas without their values. Those cells look blank
    here, and a blank mark counts as 0, so the teacher has to know.
    """
    formulas = openpyxl.load_workbook(io.BytesIO(data), read_only=True)
    values = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    try:
        found = False
        size = {"max_row": MAX_ROWS, "max_col": MAX_COLUMNS, "values_only": True}
        for written, saved in zip(formulas[title].iter_rows(**size), values[title].iter_rows(**size)):
            for formula, value in zip(written, saved):
                if isinstance(formula, str) and formula.startswith("="):
                    if value not in (None, ""):
                        return False
                    found = True
        return found
    finally:
        formulas.close()
        values.close()


def _read_workbook(data: bytes) -> tuple[list[list[str]], list[str]]:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if sum(item.file_size for item in archive.infolist()) > MAX_UNPACKED_BYTES:
                raise ValueError(TOO_LARGE)
        book = openpyxl.load_workbook(io.BytesIO(data), data_only=True, read_only=True)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(DAMAGED) from exc
    try:
        sheets = []
        for sheet in book.worksheets:
            if sheet.sheet_state != "visible":
                continue
            # Files written by some programs declare a wrong size.
            sheet.reset_dimensions()
            rows = _trim(sheet.iter_rows(max_col=MAX_COLUMNS * 2, values_only=True))
            if rows:
                sheets.append((sheet.title, rows))
                if _has_roll_header(rows):
                    break
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(DAMAGED) from exc
    finally:
        book.close()
    if not sheets:
        raise ValueError("This spreadsheet is empty.")
    title, rows = next((s for s in reversed(sheets) if _has_roll_header(s[1])), sheets[0])
    warnings = [f"Only the sheet “{title}” was read."] if len(book.sheetnames) > 1 else []
    if _never_calculated(data, title):
        warnings.append("The formulas in this file have no saved results, so their cells look blank. "
                        "Open the file in Excel, save it and upload it again.")
    return rows, warnings


def _read_csv(data: bytes) -> list[list[str]]:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1252", errors="replace")
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    try:
        rows = _trim(csv.reader(io.StringIO(text), dialect))
    except csv.Error as exc:
        raise ValueError(DAMAGED) from exc
    if not rows:
        raise ValueError("This spreadsheet is empty.")
    return rows


def read_rows(data: bytes, suffix: str) -> tuple[list[list[str]], list[str]]:
    return (_read_csv(data), []) if suffix == ".csv" else _read_workbook(data)


def _draw_page(number: int, rows: list[list[str]], widths: list[int]) -> Page:
    font = ImageFont.load_default(size=15)
    lines = [[textwrap.wrap(cell, max(4, width // 9))[:4] for cell, width in zip(row, widths)] for row in rows]
    heights = [max(30, 12 + 18 * max(len(cell) for cell in row)) for row in lines]
    width, height = sum(widths) + MARGIN * 2, sum(heights) + MARGIN * 2
    image = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(image)
    words = []
    y = MARGIN
    for row, cells, row_height in zip(rows, lines, heights):
        x = MARGIN
        for text, cell, column in zip(row, cells, widths):
            draw.rectangle((x, y, x + column, y + row_height), outline="black")
            if text:
                top = y + (row_height - 18 * len(cell)) / 2
                for index, line in enumerate(cell):
                    left = x + max(4, (column - draw.textlength(line, font)) / 2)
                    draw.text((left, top + 18 * index), line, font=font, fill="black")
                # The word keeps the whole value, even when the drawing is cut.
                words.append(Word(text, ((x + 2) / width, (y + 2) / height,
                                         (x + column - 2) / width, (y + row_height - 2) / height)))
            x += column
        y += row_height
    return Page(number, image, words, METHOD)


def spreadsheet_pages(data: bytes, suffix: str) -> tuple[list[Page], list[str]]:
    rows, warnings = read_rows(data, suffix)
    # A title is one long cell above the table. It must not widen its column.
    table = [row for row in rows if sum(bool(cell) for cell in row) > 1] or rows
    widths = [min(240, max(56, 9 * max(min(len(row[i]), 14 if len(row[i]) > 26 else 26) for row in table) + 16))
              for i in range(len(rows[0]))]
    pages = [_draw_page(index + 1, rows[start:start + ROWS_PER_PAGE], widths)
             for index, start in enumerate(range(0, len(rows), ROWS_PER_PAGE))]
    return pages, warnings


def read_students(data: bytes, suffix: str) -> dict:
    """The student list of a semester: class roll, exam roll and name, in order."""
    try:
        rows, warnings = read_rows(data, suffix)
    except ValueError as exc:
        raise InvalidRequest(str(exc)) from exc

    def find(row, *patterns):
        for pattern in patterns:
            for index, cell in enumerate(row):
                if re.search(pattern, cell, re.I):
                    return index
        return None

    start = next((i for i, row in enumerate(rows)
                  if find(row, r"exam\w*\W*roll") is not None and find(row, r"name") is not None), None)
    if start is None:
        raise InvalidRequest("Could not find the columns “Class Roll”, “Exam Roll” and “Name”. "
                             "Download the template to see the expected format.")
    exam, name = find(rows[start], r"exam\w*\W*roll"), find(rows[start], r"name")
    class_ = find(rows[start], r"class\w*\W*roll")
    students, seen = [], set()
    for index, row in enumerate(rows[start + 1:], start + 2):
        student = {"class_roll": normalize(row[class_]) if class_ is not None else "",
                   "exam_roll": normalize(row[exam]), "name": row[name]}
        if not any(student.values()):
            continue
        roll = student["exam_roll"]
        label = student["name"] or student["class_roll"] or f"table row {index}"
        if not roll:
            raise InvalidRequest(f"The exam roll of {label} is missing.")
        if not valid_roll(roll):
            raise InvalidRequest(f"“{roll[:40]}” is not a valid exam roll. Use up to 16 digits.")
        if roll in seen:
            raise InvalidRequest(f"The exam roll {roll} is in the list twice.")
        seen.add(roll)
        students.append(student)
    if not students:
        raise InvalidRequest("The list has no students. Fill in the class roll, exam roll and name columns.")
    return {"students": students, "warnings": warnings}
