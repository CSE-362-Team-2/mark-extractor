from __future__ import annotations

import pytest

from app.columns import discover_columns, table_preview
from app.document import open_document
from app.extract import extract_document
from app.models import ExportColumn, InvalidRequest, Record
from marksheets import STUDENTS


@pytest.fixture
def document(tmp_path, two_page_pdf):
    path = tmp_path / "marks.pdf"
    path.write_bytes(two_page_pdf)
    return extract_document(open_document(path))


@pytest.fixture
def columns(document):
    return {column.id: column for column in discover_columns(document)}


def test_discovers_names_and_keeps_blank_cells_in_place(document, columns):
    assert [(c.name, c.kind) for c in columns.values()] == [
        ("SL", "number"), ("Roll", "text"), ("Name of the Student", "text"),
        ("Quiz (20)", "number"), ("Marks", "number")]
    rows = table_preview(document, list(columns.values()))["rows"]
    names, quizzes = ([row["values"][key] for row in rows] for key in ("source-2", "source-3"))
    assert names == [name for _roll, name, _quiz, _total in STUDENTS]
    # The third student has no quiz mark; nobody else's mark may move up.
    assert quizzes == [quiz for _roll, _name, quiz, _total in STUDENTS]


def test_defaults_to_roll_and_marks(document):
    preview = table_preview(document)
    assert [column["name"] for column in preview["columns"]] == ["Roll", "Marks"]
    assert preview["row_count"] == len(STUDENTS)
    assert preview["rows"][0]["values"] == {"roll": "1001", "marks": "31"}


def test_order_names_and_edits_keep_the_original_reading(document, columns):
    columns["source-2"].name = "Student"
    selected = [columns["source-2"], columns["roll"], columns["source-3"]]
    preview = table_preview(document, selected, {"p1-r1": {"roll": " ০১০০১ ", "source-2": "A. Example "}})
    assert [column["name"] for column in preview["columns"]] == ["Student", "Roll", "Quiz (20)"]
    assert preview["rows"][0]["values"] == {"source-2": "A. Example", "roll": "01001", "source-3": "15"}
    assert preview["rows"][0]["original"] == {"source-2": "Amina Example", "roll": "1001", "source-3": "15"}


def test_region_on_one_page_leaves_other_pages_blank(document, columns):
    quiz = columns["source-3"]
    custom = ExportColumn("custom", "First page only", "text", "region", {"1": quiz.regions["1"]})
    values = [row["values"]["custom"] for row in table_preview(document, [custom])["rows"]]
    assert values[0] == "15"
    assert values[7:] == [""] * 5


def test_manual_rows_do_not_read_an_entire_source_column(document, columns):
    document.records.append(Record("manual-1", 1, "0001", "0", "", "", (0, 0, 1, 1), "Manual", 1.0))
    preview = table_preview(document, [columns["roll"], columns["source-2"]])
    assert preview["rows"][-1]["values"] == {"roll": "0001", "source-2": ""}


def test_saved_custom_columns_stay_available(document):
    saved = ExportColumn("custom", "Mine", "text", "region", {"1": (.1, .1, .2, .2)})
    document.export_columns = [saved]
    assert discover_columns(document)[-1] == saved


@pytest.mark.parametrize("change", ["empty", "duplicate_name", "duplicate_id", "bad_region", "missing_page",
                                    "unknown_row", "unknown_cell"])
def test_invalid_plans_are_rejected(document, columns, change):
    selected, overrides = [columns["roll"], columns["marks"]], {}
    if change == "empty":
        selected = []
    elif change == "duplicate_name":
        selected[1].name = " roll "
    elif change == "duplicate_id":
        selected[1].id = "roll"
    elif change == "bad_region":
        selected[0].regions = {"1": (-.1, 0, .2, 1)}
    elif change == "missing_page":
        selected[0].regions = {"3": (0, 0, .2, 1)}
    elif change == "unknown_row":
        overrides = {"missing-row": {"roll": "12"}}
    else:
        overrides = {"p1-r1": {"not-selected": "12"}}
    with pytest.raises(InvalidRequest):
        table_preview(document, selected, overrides)
