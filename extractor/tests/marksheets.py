"""Generated marksheets. Every student, roll and mark is invented.

    python tests/marksheets.py <folder>   writes the fixtures used by the API tests
"""
from __future__ import annotations

import io
import sys
from pathlib import Path

import pypdfium2 as pdfium
from reportlab.lib.pagesizes import A4
from reportlab.lib.pdfencrypt import StandardEncryption
from reportlab.pdfgen.canvas import Canvas

# SL, roll, name, quiz (20), total (40). Row 3 has no quiz mark.
STUDENTS = [
    ("1001", "Amina Example", "15", "31"),
    ("1002", "Borhan Sample", "18.5", "36.5"),
    ("1003", "Chitra Placeholder", "", "22"),
    ("1004", "Dawud Fictional", "9", "18.5"),
    ("1005", "Esha Invented", "12", "27"),
    ("1006", "Farid Madeup", "20", "40"),
    ("1007", "Gita Imaginary", "7.5", "15"),
    ("1008", "Hasan Pretend", "16", "33.5"),
    ("1009", "Ila Testcase", "11", "24"),
    ("1010", "Jamil Mockup", "14", "29.5"),
    ("1011", "Kona Specimen", "19", "38"),
    ("1012", "Liton Dummy", "0", "9"),
]
PASSWORD = "open-sesame"
COLUMNS = (60, 95, 160, 330, 420, 535)
HEADERS = ("SL", "Roll", "Name of the Student", "Quiz (20)", "Total (40)")
ROW_HEIGHT = 26


def pairs(students=STUDENTS) -> list[tuple[str, str]]:
    return [(roll, total) for roll, _name, _quiz, total in students]


def _table(canvas: Canvas, top: float, rows: list[tuple], header: bool) -> None:
    lines = ([HEADERS] if header else []) + rows
    bottom = top - ROW_HEIGHT * len(lines)
    canvas.setLineWidth(1)
    for x in COLUMNS:
        canvas.line(x, top, x, bottom)
    for index in range(len(lines) + 1):
        canvas.line(COLUMNS[0], top - ROW_HEIGHT * index, COLUMNS[-1], top - ROW_HEIGHT * index)
    for index, line in enumerate(lines):
        canvas.setFont("Helvetica-Bold" if header and index == 0 else "Helvetica", 12)
        for left, right, text in zip(COLUMNS, COLUMNS[1:], line):
            canvas.drawCentredString((left + right) / 2, top - ROW_HEIGHT * index - 17, text)


def marksheet_pdf(*pages: list[tuple], password: str | None = None) -> bytes:
    """One ruled table per page. Only the first page has a title and a header row."""
    buffer = io.BytesIO()
    canvas = Canvas(buffer, pagesize=A4, invariant=1,
                    encrypt=StandardEncryption(password, strength=128) if password else None)
    serial = 1
    for number, students in enumerate(pages or (STUDENTS,)):
        rows = [(str(serial + index), *student) for index, student in enumerate(students)]
        serial += len(rows)
        if number == 0:
            canvas.setFont("Helvetica-Bold", 15)
            canvas.drawString(60, 780, "DEMO 101: Fictional class test marks")
        _table(canvas, 750 if number == 0 else 790, rows, header=number == 0)
        canvas.showPage()
    canvas.save()
    return buffer.getvalue()


def scan_png(pdf: bytes, page: int = 0) -> bytes:
    """The page as a 200 DPI image, without any text layer."""
    document = pdfium.PdfDocument(pdf)
    try:
        image = document[page].render(scale=200 / 72).to_pil().convert("L")
    finally:
        document.close()
    buffer = io.BytesIO()
    image.save(buffer, "PNG", optimize=True)
    return buffer.getvalue()


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "sample-marksheet.pdf").write_bytes(marksheet_pdf())
    # The demo tutorial. 1004 is above 40 and 1008 is listed twice instead of 1009.
    wrong = {"1004": ("1004", "45"), "1009": ("1008", "24")}
    demo = [(wrong.get(roll, (roll,))[0], name, quiz, wrong.get(roll, (roll, total))[1])
            for roll, name, quiz, total in STUDENTS]
    (folder / "two-pages.pdf").write_bytes(marksheet_pdf(demo[:7], demo[7:]))
    (folder / "sample-scan.png").write_bytes(scan_png(marksheet_pdf()))
