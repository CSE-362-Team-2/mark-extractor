from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np
import pytest
from PIL import Image, ImageDraw, ImageFont

from app.extract import _drop_denominator, detect_layout, extract_document, read_marks, validate
from app.models import Document, Layout, MarkCandidate, Page, Word
from app.preprocess import deskew, preprocess_image


def table_page(rolls=("001", "002", "003"), marks=("12.5", "", "0"), *, method="PDF text",
               roll_confidence=1.0, mark_confidence=1.0):
    image = Image.new("RGB", (1000, 800), "white")
    draw = ImageDraw.Draw(image)
    for x in (50, 200, 800, 950):
        draw.line((x, 160, x, 440), fill="black", width=2)
    for y in (160, 200, 280, 360, 440):
        draw.line((50, y, 950, y), fill="black", width=2)
    words = [Word("Roll", (.08, .21, .17, .23)), Word("Marks(20)", (.82, .21, .94, .23))]
    for roll, mark, center in zip(rolls, marks, (.3, .4, .5)):
        if roll:
            words.append(Word(roll, (.09, center - .01, .15, center + .01), roll_confidence))
        if mark:
            words.append(Word(mark, (.85, center - .01, .90, center + .01), mark_confidence))
        words.append(Word("Student", (.3, center - .01, .5, center + .01)))
    return Page(1, image, words, method, Layout((.05, .2), (.8, .95), .25, .55, "Marks(20)", 20))


def test_detect_layout_offers_mark_column_candidates():
    page = table_page()
    page.layout = None
    layout = detect_layout(page)
    assert layout.label == "Marks(20)"
    assert layout.max_mark == 20
    assert page.mark_candidates
    assert all(isinstance(candidate, MarkCandidate) for candidate in page.mark_candidates)
    assert page.mark_candidates[0].id.startswith("mark-")
    assert page.mark_candidates[0].left <= layout.mark[0] < layout.mark[1] <= page.mark_candidates[0].right


def test_absent_codes_and_maximum_are_validated():
    page = table_page(marks=("12/15", "ab", "21"))
    document = Document(Path("test.pdf"), [page], max_mark=20, absent_codes=["AB"])
    extract_document(document, autodetect=False)
    assert [row.issues for row in document.records] == [["Mark is not a number"], [], ["Mark exceeds 20"]]


class FakeOCR:
    def __init__(self, *cells, roll="002"):
        self.cells, self.roll = iter(cells), roll

    def read_cell(self, crop):
        return next(self.cells)

    def recognize(self, crop):
        return [Word(self.roll, (0, 0, 1, 1), .95)]


def write(page, *texts):
    """Ink in the marks column that the page OCR did not see."""
    draw = ImageDraw.Draw(page.image)
    for text, center in zip(texts, (.3, .4, .5)):
        draw.text((850, center * 800 - 15), text, fill="navy", font=ImageFont.load_default(size=30))
    return page


def test_marks_cells_are_read_one_by_one():
    page = write(table_page(marks=("", "", ""), method="Local OCR"), "15", "", "8.5")
    document = Document(Path("test.pdf"), [page], max_mark=20)
    extract_document(document, autodetect=False, ocr=FakeOCR(("IS", .9), ("B,5", .8)))
    first, second, third = document.records
    assert (first.mark, first.raw_mark, first.confidence) == ("15", "IS", .9)
    # No ink: the cell stays blank and no reading is invented.
    assert (second.mark, second.issues) == ("", ["Verify OCR reading"])
    assert (third.mark, third.issues) == ("8.5", ["Verify OCR reading"])


def test_disagreeing_readings_get_a_low_confidence():
    page = write(table_page(marks=("15", "16", "60"), method="Local OCR"), "15", "16", "6")
    document = Document(Path("test.pdf"), [page], max_mark=20)
    extract_document(document, autodetect=False, ocr=FakeOCR(("15", .9), ("10", .9), ("6", .9)))
    assert [(row.mark, row.confidence) for row in document.records] == [("15", .9), ("10", .5), ("6", .9)]


def test_handwriting_in_a_pdf_form_must_be_verified():
    page = write(table_page(marks=("12", "", "")), "", "9")
    document = Document(Path("test.pdf"), [page])
    extract_document(document, autodetect=False, ocr=FakeOCR(("q", .9)))
    assert [(row.mark, row.method, row.issues) for row in document.records] == [
        ("12", "PDF text", []), ("9", "Local OCR", ["Verify OCR reading"]), ("", "PDF text", [])]


def test_an_unknown_roll_is_read_again_and_otherwise_reported():
    page = table_page(rolls=("001", "0O2", "009"), method="Local OCR")
    document = Document(Path("test.pdf"), [page], rosters=[["001", "002", "003"], ["51", "52", "53"]])
    extract_document(document, autodetect=False, ocr=FakeOCR(roll="002"))
    assert [row.roll for row in document.records][:2] == ["001", "002"]
    assert document.records[1].raw_roll == "0O2"


def test_reviewed_rows_are_not_read_again():
    page = write(table_page(method="Local OCR"), "15")
    document = extract_document(Document(Path("test.pdf"), [page]), autodetect=False, refine=False)
    document.records[0].reviewed = True
    read_marks(document, document.records[:1], FakeOCR())
    validate(document)
    assert document.records[0].mark == "12.5"


def test_preprocess_deskews_a_rotated_scan():
    image = Image.new("RGB", (1200, 800), "white")
    draw = ImageDraw.Draw(image)
    for y in range(200, 600, 40):
        draw.line((100, y, 1100, y), fill="black", width=3)
    rotated = image.rotate(2, expand=True, fillcolor="white", resample=Image.Resampling.BICUBIC)
    corrected, angle = deskew(rotated)
    assert 1.2 < angle < 3.0
    assert abs(deskew(corrected)[1]) < .6
    processed, notes = preprocess_image(rotated)
    assert processed.size == rotated.size
    assert any("deskewed" in note for note in notes)


@pytest.mark.ocr
def test_handwriting_style_digits_are_read():
    page = table_page(marks=("", "", ""), method="Local OCR")
    canvas = np.asarray(page.image).copy()
    for text, center in zip(("37", "5", "48"), (.3, .4, .5)):
        cv2.putText(canvas, text, (845, int(center * 800) + 16), cv2.FONT_HERSHEY_SCRIPT_SIMPLEX, 1.5, (20, 30, 120), 3,
                    cv2.LINE_AA)
    page.image = Image.fromarray(canvas)
    document = extract_document(Document(Path("test.pdf"), [page], max_mark=60), autodetect=False)
    assert [row.mark for row in document.records] == ["37", "5", "48"]


def test_only_the_upper_part_of_a_fraction_is_a_mark():
    def cell(draw_line):
        image = Image.new("L", (120, 100), 0)
        draw = ImageDraw.Draw(image)
        font = ImageFont.load_default(size=32)
        draw.text((40, 8), "85", font=font, fill=1)
        draw.text((32, 56), "100", font=font, fill=1)
        if draw_line:
            draw.line((14, 54, 106, 42), fill=1, width=3)
        return np.array(image)

    fraction, before = cell(True), cell(True)
    _drop_denominator(fraction)
    assert fraction[:36].sum() == before[:36].sum() and fraction[60:].sum() == 0

    # Without a line, and for crossbars with only stems below, nothing is removed.
    fours = np.zeros((100, 120), np.uint8)
    for x in (15, 62):
        cv2.line(fours, (x + 22, 10), (x, 60), 1, 4)
        cv2.line(fours, (x, 60), (x + 44, 60), 1, 4)
        cv2.line(fours, (x + 32, 35), (x + 32, 90), 1, 4)
    for ink in (cell(False), fours):
        before = ink.copy()
        _drop_denominator(ink)
        assert (ink == before).all()
