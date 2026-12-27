import pytest

from app.document import open_document
from app.extract import extract_document
from app.selftest import offline_check
from marksheets import PASSWORD, STUDENTS, marksheet_pdf, pairs, scan_png


@pytest.fixture
def write(tmp_path):
    def save(name, data):
        path = tmp_path / name
        path.write_bytes(data)
        return path
    return save


def read(rows):
    return [(row.roll, row.mark) for row in rows]


def test_every_pair_in_a_text_pdf(write, pdf):
    document = extract_document(open_document(write("marks.pdf", pdf)))
    assert read(document.records) == pairs()
    layout = document.pages[0].layout
    assert (layout.label, layout.max_mark) == ("Total (40)", 40)
    assert all(row.method == "PDF text" and not row.issues for row in document.records)
    assert not document.warnings


def test_page_without_a_header_continues_the_previous_layout(write, two_page_pdf):
    document = extract_document(open_document(write("marks.pdf", two_page_pdf)))
    assert read(document.records) == pairs()
    assert [sum(row.page == page.number for row in document.records) for page in document.pages] == [7, 5]
    assert all(page.layout.label == "Total (40)" and page.layout.max_mark == 40 for page in document.pages)
    assert not document.warnings


def test_encrypted_pdf_needs_its_password(write):
    path = write("locked.pdf", marksheet_pdf(password=PASSWORD))
    with pytest.raises(ValueError, match="password protected"):
        open_document(path)
    with pytest.raises(ValueError, match="incorrect"):
        open_document(path, password="wrong")
    assert read(extract_document(open_document(path, password=PASSWORD)).records) == pairs()


def test_page_limit_is_enforced(write, two_page_pdf):
    with pytest.raises(ValueError, match="page limit"):
        open_document(write("marks.pdf", two_page_pdf), max_pages=1)


def test_damaged_files_are_explained(write):
    with pytest.raises(ValueError, match="damaged"):
        open_document(write("broken.pdf", b"not a pdf"))
    with pytest.raises(ValueError, match="damaged"):
        open_document(write("broken.png", b"not an image"))


@pytest.mark.ocr
def test_forced_ocr_reads_the_same_pairs_offline(write, two_page_pdf, no_network):
    document = extract_document(open_document(write("marks.pdf", two_page_pdf), force_ocr=True))
    assert read(document.records) == pairs()
    assert all(row.method == "Local OCR" and "Verify OCR reading" in row.issues for row in document.records)


@pytest.mark.ocr
def test_scanned_image_offline(write, pdf, no_network):
    document = extract_document(open_document(write("scan.png", scan_png(pdf))))
    assert read(document.records) == pairs(STUDENTS)


@pytest.mark.ocr
def test_models_are_bundled():
    assert "passed" in offline_check()
