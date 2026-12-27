"""What each endpoint does, without HTTP. Nothing here outlives a call."""
from __future__ import annotations

import base64
import io
import logging
from collections.abc import Callable
from copy import deepcopy
from dataclasses import asdict
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event

from PIL import Image

from .columns import discover_columns, table_preview
from .document import open_document, reocr_pages
from .extract import extract_document, extract_page, normalize, validate
from .models import Cancelled, Document, InvalidRequest, Page
from .ocr import LocalOCR
from .schemas import DiscoverRequest, PageData, ReextractRequest, TableRequest, ValidateRequest

LOG = logging.getLogger(__name__)
MAX_UPLOAD_BYTES = 50 * 1024 * 1024
MAX_PAGES = 50

Emit = Callable[[dict], None]


def stop_if(cancel: Event) -> None:
    if cancel.is_set():
        raise Cancelled()


def page_data(page: Page) -> dict:
    return {"number": page.number, "method": page.method,
            "words": [asdict(word) for word in page.words],
            "layout": asdict(page.layout) if page.layout else None,
            "mark_candidates": [asdict(candidate) for candidate in page.mark_candidates],
            "notes": page.notes}


def build_document(pages: list[PageData], records, images: dict[int, bytes] | None = None) -> Document:
    """Rebuild a document from what the caller stored, without reading its source again."""
    pages = sorted(pages, key=lambda page: page.number)
    if [page.number for page in pages] != list(range(1, len(pages) + 1)):
        raise InvalidRequest("Send every page of the document exactly once.")
    if any(not 1 <= row.page <= len(pages) for row in records):
        raise InvalidRequest("A row refers to a page that does not exist.")
    built = []
    for page in pages:
        if images is None:
            image = Image.new("RGB", (1, 1))
        elif page.number not in images:
            raise InvalidRequest(f"The image of page {page.number} is missing.")
        else:
            try:
                image = Image.open(io.BytesIO(images[page.number])).convert("RGB")
            except OSError as exc:
                raise InvalidRequest(f"The image of page {page.number} cannot be read.") from exc
        built.append(Page(page.number, image, page.words, page.method, page.layout,
                          page.mark_candidates, page.notes))
    return Document(Path(), built, records)


def extract(data: bytes, suffix: str, *, force_ocr: bool, password: str | None,
            ocr: LocalOCR, cancel: Event, emit: Emit) -> None:
    """Emit progress, then every page, then the result, or one error."""
    def progress(message: str) -> None:
        emit({"type": "progress", "message": message})

    try:
        stop_if(cancel)
        progress("Opening document…")
        with TemporaryDirectory(prefix="extract-") as folder:
            source = Path(folder) / f"source{suffix}"
            source.write_bytes(data)
            document = open_document(source, force_ocr=force_ocr, password=password, cancel=cancel,
                                     max_pages=MAX_PAGES, progress=progress, ocr=ocr)
        progress("Pairing rolls and marks by row…")
        extract_document(document, ocr=ocr, cancel=cancel)
        if not document.records and any(page.method == "PDF text" for page in document.pages):
            progress("PDF text looked unusable; trying image OCR…")
            reocr_pages(document, ocr, progress=progress, cancel=cancel)
            extract_document(document, ocr=ocr, cancel=cancel)
        for page in document.pages:
            stop_if(cancel)
            buffer = io.BytesIO()
            page.image.save(buffer, "PNG")
            emit({"type": "page", **page_data(page), "width": page.image.width, "height": page.image.height,
                  "image_png_base64": base64.b64encode(buffer.getvalue()).decode("ascii")})
        emit({"type": "result", "records": [asdict(row) for row in document.records],
              "warnings": document.warnings})
    except Cancelled:
        LOG.info("Extraction cancelled")
    except ValueError as exc:
        # Written for the user: wrong password, damaged file, too many pages.
        emit({"type": "error", "message": str(exc)})
    except Exception:
        LOG.exception("Extraction failed")
        emit({"type": "error", "message": "Extraction failed. Try a clearer PDF or image."})


def reextract(request: ReextractRequest, images: dict[int, bytes], *, ocr: LocalOCR, cancel: Event) -> dict:
    stop_if(cancel)
    document = build_document(request.pages, request.records, images)
    document.warnings = request.warnings
    document.max_mark = request.max_mark
    document.absent_codes = request.absent_codes
    document.allow_fractions = request.allow_fractions
    if request.page > len(document.pages):
        raise InvalidRequest("Page not found.")

    if request.scope == "auto":
        extract_document(document, ocr=ocr, cancel=cancel)
    else:
        layout = request.layout
        page = document.pages[request.page - 1]
        page.layout = layout
        if request.scope == "all":
            for other in document.pages:
                if other is page:
                    continue
                if other.layout is None:
                    other.layout = deepcopy(layout)
                    other.layout.top = 0
                other.layout.roll, other.layout.mark = layout.roll, layout.mark
                other.layout.label, other.layout.max_mark = layout.label, layout.max_mark
                other.layout.automatic = False
            extract_document(document, autodetect=False, ocr=ocr, cancel=cancel)
        else:
            rows = extract_page(page)
            document.records = [row for row in document.records if row.page != page.number] + rows
            document.records.sort(key=lambda row: (row.page, row.box[1]))
            document.warnings = [warning for warning in document.warnings
                                 if not warning.startswith(f"Page {page.number}:")]
            if not rows:
                document.warnings.append(f"Page {page.number}: no rows found. Check your selection.")
    validate(document)
    stop_if(cancel)
    return {"pages": [page_data(page) for page in document.pages],
            "records": [asdict(row) for row in document.records], "warnings": document.warnings}


def revalidate(request: ValidateRequest) -> dict:
    document = Document(Path(), [], request.records, request.max_mark,
                        absent_codes=request.absent_codes, allow_fractions=request.allow_fractions)
    for row in document.records:
        row.roll, row.mark = normalize(row.roll), normalize(row.mark)
    validate(document)
    return {"records": [asdict(row) for row in document.records]}


def discover(request: DiscoverRequest, images: dict[int, bytes]) -> dict:
    document = build_document(request.pages, request.records, images)
    document.export_columns = request.export_columns
    return {"columns": [asdict(column) for column in discover_columns(document)]}


def table(request: TableRequest) -> dict:
    return table_preview(build_document(request.pages, request.records), request.columns, request.overrides)
