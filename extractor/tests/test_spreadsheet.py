import io

import openpyxl
import pytest

from app.document import open_document
from app.extract import extract_document

QUESTIONS = [f"Q{n}" for n in range(1, 16)]


def workbook(*sheets) -> bytes:
    book = openpyxl.Workbook()
    book.remove(book.active)
    for title, rows in sheets:
        sheet = book.create_sheet(title)
        for row in rows:
            sheet.append(row)
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


def examiner_rows(count=52):
    """Exam roll, 15 questions and the total, as an examiner fills it in."""
    for index in range(count):
        questions = [(index + n) % 5 for n in range(15)]
        yield [202100 + index, *questions, sum(questions) + .5]


@pytest.fixture
def read(tmp_path):
    def run(name, data, **settings):
        path = tmp_path / name
        path.write_bytes(data)
        document = open_document(path)
        for key, value in settings.items():
            setattr(document, key, value)
        return extract_document(document)
    return run


def pairs(document):
    return [(row.roll, row.mark) for row in document.records]


@pytest.mark.parametrize("heading", ["Total Marks", "Obtained", "Σ"])
def test_examiner_sheet_over_two_pages(read, heading):
    rows = list(examiner_rows())
    data = workbook(("Sheet1", [["JAHANGIRNAGAR UNIVERSITY"], [], ["Exam Roll", *QUESTIONS, heading], *rows]))
    document = read("e1.xlsx", data, max_mark=60)
    assert len(document.pages) == 2
    assert pairs(document) == [(str(row[0]), f"{row[-1]:g}") for row in rows]
    assert all(not row.issues for row in document.records)


def test_roll_column_is_found_by_the_student_list(read):
    rows = [[n, 50 + n, 202100 + n, f"Student {n}", 9, 30 + n] for n in range(1, 9)]
    rosters = [[str(row[2]) for row in rows], [str(row[1]) for row in rows]]
    expected = [(str(row[2]), str(row[5])) for row in rows]
    for headings in (["Sl.", "Class Roll", "Exam Roll", "Name", "Attendance", "Total"],
                     ["#", "A", "Student ID", "Name", "Att.", "Marks"]):
        assert pairs(read("t.xlsx", workbook(("S", [headings, *rows])), rosters=rosters)) == expected


def test_a_sheet_with_class_rolls_only(read):
    rows = [["Class Roll", "CT", "Total"], [51, 20, 31], [52, 22, 33]]
    document = read("t.xlsx", workbook(("S", rows)), rosters=[["1001", "1002"], ["51", "52"]])
    assert pairs(document) == [("51", "31"), ("52", "33")]
    assert all(not row.issues for row in document.records)


def test_blank_marks_stay_on_their_row(read):
    document = read("t.csv", "Exam Roll,Total\n1,\n2,7\n3,AB\n4,12.25\n".encode(), absent_codes=["AB"])
    assert pairs(document) == [("1", ""), ("2", "7"), ("3", "AB"), ("4", "12.25")]
    assert all(not row.issues for row in document.records)


def test_picks_the_sheet_with_rolls_and_says_so(read):
    table = [["Roll", "Marks"], [1, 5], [2, 6]]
    document = read("t.xlsx", workbook(("Notes", [["hello", "there"]]), ("Marks", table)))
    assert pairs(document) == [("1", "5"), ("2", "6")]
    assert document.warnings == ["Only the sheet “Marks” was read."]


def test_formulas_without_results_are_reported(read):
    document = read("t.xlsx", workbook(("S", [["Roll", "CT", "Total"], [1, 5, "=B2+1"], [2, 6, "=B3+1"]])))
    assert any("no saved results" in warning for warning in document.warnings)


@pytest.mark.parametrize("name,data", [("a.xlsx", b"PK\x03\x04 nonsense"), ("a.csv", b"\n\n"),
                                       ("a.xlsx", workbook(("S", [])))])
def test_unusable_files_are_explained(read, name, data):
    with pytest.raises(ValueError, match="spreadsheet"):
        read(name, data)
