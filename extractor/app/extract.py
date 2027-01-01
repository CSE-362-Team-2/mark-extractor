"""Spatial table extraction. Missing cells never shift subsequent rows."""
from __future__ import annotations

import re
from collections import Counter
from decimal import Decimal, InvalidOperation
from statistics import median
from threading import Event

import cv2
import numpy as np
from PIL import Image

from .models import Cancelled, Document, Layout, MarkCandidate, Page, Record, Word

DIGITS = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
LOW_CONFIDENCE = 0.7
# A column heading such as "Roll", "Exam Roll" or "ExamRoll", but not "Enrolled".
ROLL_HEADER = re.compile(r"roll(?!ed|ment|ing)", re.I)
# Letters that the OCR model returns for handwritten digits.
LOOKALIKES = str.maketrans({"O": "0", "o": "0", "Q": "0", "D": "0", "C": "0", "I": "1", "i": "1", "l": "1", "|": "1",
                            "/": "1", "(": "1", "!": "1", "Z": "2", "z": "2", "S": "5", "s": "5", "G": "6",
                            "b": "6", "B": "8", "q": "9", "g": "9", ",": ".", "·": "."})
RETRY_ISSUES = ("Roll must contain digits only", "Roll is not in the student list", "Missing roll")


def normalize(text: str) -> str:
    return text.translate(DIGITS).strip().replace("\u2212", "-")


def valid_roll(text: str) -> bool:
    return bool(re.fullmatch(r"[0-9]{1,16}", normalize(text)))


def number(text: str) -> Decimal | None:
    text = normalize(text)
    if not re.fullmatch(r"-?[0-9]+(?:\.[0-9]+)?", text):
        return None
    try:
        return Decimal(text)
    except InvalidOperation:
        return None


def _runs(indices) -> list[float]:
    groups: list[list[int]] = []
    for index in indices:
        if not groups or index - groups[-1][-1] > 2:
            groups.append([])
        groups[-1].append(int(index))
    return [float(median(group)) for group in groups]


def detect_grid(page: Page) -> tuple[list[float], list[float]]:
    image = page.image.copy()
    image.thumbnail((1800, 2000))
    gray = cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2GRAY)
    height, width = gray.shape
    binary = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                                   cv2.THRESH_BINARY_INV, 31, 15)
    vertical = cv2.morphologyEx(binary, cv2.MORPH_OPEN,
                              np.ones((max(20, height // 18), 1), np.uint8))
    horizontal = cv2.morphologyEx(binary, cv2.MORPH_OPEN,
                                np.ones((1, max(20, width // 18)), np.uint8))
    xs = _runs(np.flatnonzero(np.count_nonzero(vertical, axis=0) > height * 0.16))
    ys = _runs(np.flatnonzero(np.count_nonzero(horizontal, axis=1) > width * 0.35))
    return [x / width for x in xs], [y / height for y in ys]


def _column(center: float, rules: list[float], fallback_half: float) -> tuple[float, float]:
    for left, right in zip(rules, rules[1:]):
        if left <= center <= right:
            return left, right
    return max(0.0, center - fallback_half), min(1.0, center + fallback_half)


def group_lines(words: list[Word]) -> list[list[Word]]:
    lines: list[list[Word]] = []
    for word in sorted(words, key=lambda w: w.cy):
        height = max(0.003, word.box[3] - word.box[1])
        if lines and abs(word.cy - median(w.cy for w in lines[-1])) < height * 0.6:
            lines[-1].append(word)
        else:
            lines.append([word])
    return [sorted(line, key=lambda w: w.box[0]) for line in lines]


HEADER_WEIGHTS = (
    ("total", 5.0), ("tutorial", 2.0), ("final", 2.0), ("marks", 4.0), ("mark", 3.0), ("score", 4.0), ("obtained", 4.0),
    ("project", 3.0), ("exam", 1.0), ("average", 1.0), ("avg", 1.0),
    ("grade", -6.0), ("letter", -4.0), ("roll", -15.0), ("serial", -5.0),
    ("name", -3.0), ("attendance", -3.0), ("difference", -6.0),
)


def _header_near(page: Page, left: float, right: float, top: float, bottom: float):
    nearby = [w for w in page.words if left <= w.cx <= right and top <= w.cy < bottom]
    if not nearby:
        return "", None
    rotated = any(w.box[3] - w.box[1] > (w.box[2] - w.box[0]) * 1.5 for w in nearby)
    text = " ".join(w.text for w in (nearby if rotated
                                    else sorted(nearby, key=lambda w: (round(w.cy, 2), w.cx)))).strip()
    match = re.search(r"\(\s*([0-9]+(?:\.[0-9]+)?)(?:\s+Marks?)?\s*\)", text, re.I)
    return re.sub(r"\s+", " ", text), (float(match[1]) if match else None)


def _candidate_columns(page: Page, xs: list[float], roll: tuple[float, float],
                       top: float, bottom: float, header_top: float, header_bottom: float,
                       previous: Layout | None) -> list[MarkCandidate]:
    candidates: list[MarkCandidate] = []
    body = [w for w in page.words if top <= w.cy <= bottom]
    columns = list(zip(xs, xs[1:])) if len(xs) >= 3 else []
    for index, (left, right) in enumerate(columns):
        center = (left + right) / 2
        if roll[0] <= center <= roll[1] or right - left < .015:
            continue
        inside = [w for w in body if left <= w.cx < right]
        numeric = [w for w in inside if number(w.text) is not None]
        label, maximum = _header_near(page, left, right, header_top, header_bottom)
        lowered = label.lower()
        header_score = sum(weight for needle, weight in HEADER_WEIGHTS if needle in lowered)
        ratio = len(numeric) / len(inside) if inside else 0.0
        score = header_score + min(len(numeric), 30) / 10 + ratio * 2 + max(0.0, center - .5) * 2
        if not numeric and header_score <= 0:
            continue
        candidates.append(MarkCandidate(f"mark-{index}", label or f"Column {index + 1}",
                                        max(0.0, left), min(1.0, right), top, bottom,
                                        maximum, score))
    if not columns:
        numeric = [w for w in body if number(w.text) is not None and w.cx > .5]
        clusters: list[list[Word]] = []
        for word in sorted(numeric, key=lambda w: w.cx):
            if not clusters or abs(word.cx - median(w.cx for w in clusters[-1])) > .03:
                clusters.append([])
            clusters[-1].append(word)
        for index, cluster in enumerate(clusters):
            center = median(w.cx for w in cluster)
            label, maximum = _header_near(page, max(0.0, center - .05), min(1.0, center + .05),
                                          header_top, header_bottom)
            candidates.append(MarkCandidate(f"mark-{index}", label or "Marks",
                                            max(0.0, center - .05), min(1.0, center + .05),
                                            top, bottom, maximum, len(cluster) + center))
    if not candidates:
        mark = previous.mark if previous else None
        if mark:
            label, maximum = (previous.label, previous.max_mark) if previous else ("Marks", None)
            candidates.append(MarkCandidate("mark-previous", label, mark[0], mark[1], top, bottom,
                                            maximum, 1.0))
    return sorted(candidates, key=lambda candidate: candidate.score, reverse=True)[:6]


def _roster_column(page: Page, xs: list[float], roster: list[str]) -> tuple[float, float] | None:
    """The column that holds rolls of this list, whatever its heading says."""
    wanted = set(roster)
    found = [w for w in page.words if normalize(w.text) in wanted]
    best, count = None, 0
    for left, right in zip(xs, xs[1:]):
        inside = len({normalize(w.text) for w in found if left <= w.cx < right})
        if inside > count:
            best, count = (left, right), inside
    return best if count >= min(3, len(wanted)) else None


def _roll_header(page: Page, column: tuple[float, float] | None) -> Word | None:
    headers = [w for w in page.words if ROLL_HEADER.search(w.text)
               and (column is None or column[0] <= w.cx <= column[1])]
    if not headers:
        return None

    def rank(word: Word):
        # "Exam Roll" can be one word, two words side by side, or two lines.
        near = " ".join(w.text for w in page.words if abs(w.cy - word.cy) < .03
                        and (abs(w.cx - word.cx) < .02 or 0 <= word.box[0] - w.box[2] < .012))
        text = f"{near} {word.text}".lower()
        return "exam" not in text, "class" in text, word.cx, word.cy

    return min(headers, key=rank)


def detect_layout(page: Page, previous: Layout | None = None,
                  grid: tuple[list[float], list[float]] | None = None,
                  rosters: list[list[str]] | None = None) -> Layout:
    xs, ys = grid if grid is not None else detect_grid(page)
    exam_rolls, class_rolls = [*(rosters or []), [], []][:2]
    column = _roster_column(page, xs, exam_rolls)
    header = _roll_header(page, column)
    if column is None and header is None:
        column = _roster_column(page, xs, class_rolls)
    if header:
        roll = column or _column(header.cx, xs, max(0.035, (header.box[2] - header.box[0]) / 2 + 0.01))
        header_y = header.cy
    elif column:
        roll = column
        known = {*exam_rolls, *class_rolls}
        first = min(w.cy for w in page.words if normalize(w.text) in known and roll[0] <= w.cx < roll[1])
        # The heading is the ruled row above the first student, if there is one.
        above = [y for y in ys if y < first]
        header_y = (above[-1] + above[-2]) / 2 if len(above) >= 2 and not previous else None
    elif previous:
        roll = previous.roll
        header_y = None
    else:
        # For a headerless image, find a vertical cluster of integer cells on the left.
        candidates = [w for w in page.words if w.cx < 0.45 and valid_roll(w.text)]
        clusters: list[list[Word]] = []
        for word in sorted(candidates, key=lambda w: w.cx):
            if not clusters or abs(word.cx - median(w.cx for w in clusters[-1])) > 0.025:
                clusters.append([])
            clusters[-1].append(word)
        if not clusters:
            raise ValueError(f"Page {page.number}: could not locate the roll column. "
                             "Select the roll and marks columns manually.")
        best = max(clusters, key=lambda c: (len(c), -median(w.cx for w in c)))
        roll = _column(median(w.cx for w in best), xs, 0.055)
        header_y = None
    top, bottom = (ys[0], ys[-1]) if len(ys) >= 2 else (0.0, 0.98)
    if header_y is not None:
        above = [y for y in ys if y < header_y]
        below = [y for y in ys if y > header_y + 0.003]
        header_top = max(above) if above else header_y - 0.03
        header_bottom = min(below) if below else (header.box[3] if header else header_y) + 0.004
        top = header_bottom
    else:
        header_top = max(0.0, top - .08)
        header_bottom = top
    candidates = _candidate_columns(page, xs, roll, top, bottom, header_top, header_bottom, previous)
    # The marks must be to the right of the rolls.
    candidates = [c for c in candidates if c.left >= roll[1] - .001]
    if candidates:
        chosen = candidates[0]
        if header_y is None and previous:
            # A page without headings continues the column of the page before.
            centre = sum(previous.mark) / 2
            chosen = next((c for c in candidates if c.left <= centre <= c.right), chosen)
        mark = chosen.left, chosen.right
        label, maximum = chosen.label, chosen.max_mark
        if header_y is None and previous and (not chosen.label or chosen.label.startswith("Column ")
                                            or chosen.label in {"Marks", "Rightmost marks"}):
            label, maximum = previous.label, previous.max_mark
    elif previous:
        mark = previous.mark
        label, maximum = previous.label, previous.max_mark
    else:
        numeric = [w for w in page.words if number(w.text) is not None and w.cx > 0.5]
        if not numeric:
            raise ValueError(f"Page {page.number}: could not locate the marks column.")
        rightmost = max(w.cx for w in numeric)
        mark = max(0.0, rightmost - 0.045), min(1.0, rightmost + 0.045)
        label, maximum = "Rightmost marks", None
    page.mark_candidates = candidates
    return Layout(roll, mark, top, bottom, label, maximum)


def _cell(words: list[Word], bounds: tuple[float, float], *, numeric: bool = False) -> tuple[str, float]:
    selected = sorted((w for w in words if bounds[0] < w.cx < bounds[1]), key=lambda w: w.cx)
    if numeric:
        text = "".join(w.text for w in selected)
    else:
        text = " ".join(w.text for w in selected)
    return text.strip(), min((w.confidence for w in selected), default=0.0)


def extract_page(page: Page) -> list[Record]:
    layout = page.layout
    if layout is None:
        return []
    _, ys = detect_grid(page)
    body = [w for w in page.words if layout.top <= w.cy <= layout.bottom]
    rules = [y for y in ys if layout.top - 0.002 <= y <= layout.bottom + 0.002]
    bands = []
    if len(rules) >= 3:
        boundaries = sorted(set([layout.top, *rules, layout.bottom]))
        for top, bottom in zip(boundaries, boundaries[1:]):
            if bottom - top > 0.006:
                bands.append((top, bottom, [w for w in body if top <= w.cy < bottom]))
    else:
        for line in group_lines(body):
            bands.append((min(w.box[1] for w in line) - 0.003,
                          max(w.box[3] for w in line) + 0.003, line))
    records = []
    for top, bottom, words in bands:
        raw_roll, roll_score = _cell(words, layout.roll, numeric=True)
        raw_mark, mark_score = _cell(words, layout.mark, numeric=True)
        # Exclude page furniture and repeated headers. Ruled rows with a name or
        # mark remain visible even when OCR misses the roll entirely.
        if re.search(r"roll|total|project|attendance", raw_roll, re.I):
            continue
        middle = [w for w in words if layout.roll[1] <= w.cx < layout.mark[0]]
        if not raw_roll and not raw_mark and not middle:
            continue
        if not valid_roll(raw_roll) and not raw_mark and not middle:
            continue
        if not rules and not raw_roll:
            continue
        row_id = f"p{page.number}-r{len(records) + 1}"
        records.append(Record(row_id, page.number, normalize(raw_roll), normalize(raw_mark),
                              raw_roll, raw_mark, (layout.roll[0], top, layout.mark[1], bottom),
                              page.method, min(roll_score, mark_score), layout.max_mark))
    return records


def _absent(document: Document, text: str) -> bool:
    wanted = normalize(text).casefold()
    return bool(wanted) and wanted in {normalize(code).casefold() for code in document.absent_codes}


def _readable_mark(document: Document, text: str) -> bool:
    value = number(text)
    return _absent(document, text) or (value is not None and value >= 0)


def _maximum(document: Document, row: Record) -> float | None:
    return document.max_mark if document.max_mark is not None else row.max_mark


def _roster(document: Document) -> set[str]:
    """A sheet lists either exam rolls or class rolls: use the list that fits best."""
    rolls = {row.roll for row in document.records}
    return max((set(roster) for roster in document.rosters), key=lambda r: len(rolls & r), default=set())


def validate(document: Document) -> None:
    counts = Counter(row.roll for row in document.records if valid_roll(row.roll))
    roster = _roster(document)
    for row in document.records:
        row.issues = []
        if not valid_roll(row.roll):
            row.issues.append("Missing roll" if not row.roll else "Roll must contain digits only")
        elif counts[row.roll] > 1:
            row.issues.append("Duplicate roll")
        elif roster and row.roll not in roster:
            row.issues.append("Roll is not in the student list")
        mark = normalize(row.mark)
        value, maximum = number(mark), _maximum(document, row)
        # A blank mark is allowed: it counts as 0 in the results.
        if mark and not re.fullmatch(r"[-–—]+", mark) and not _absent(document, mark):
            if value is None:
                row.issues.append("Mark is not a number")
            elif value < 0:
                row.issues.append("Negative mark")
            elif maximum is not None and value > Decimal(str(maximum)):
                row.issues.append(f"Mark exceeds {maximum:g}")
        if row.method == "Local OCR" and not row.reviewed:
            row.issues.append("Verify OCR reading")


def _crop_cell(image, x0: float, x1: float, y0: float, y1: float):
    width, height = image.size
    left = int(max(0.0, x0 - .006) * width)
    right = int(min(1.0, x1 + .006) * width)
    top = int(max(0.0, y0 - .004) * height)
    bottom = int(min(1.0, y1 + .004) * height)
    if right <= left or bottom <= top:
        return None
    crop = image.crop((left, top, right, bottom))
    return crop.resize((max(1, crop.width * 3), max(1, crop.height * 3)),
                       resample=Image.Resampling.LANCZOS)


def _drop_denominator(ink: np.ndarray) -> None:
    """Keep only the 85 of a mark written as 85 over 100, or it could be read as 100."""
    ys, xs = np.nonzero(ink)
    if not len(ys):
        return
    top, left = ys.min(), xs.min()
    height, width = np.ptp(ys) + 1, np.ptp(xs) + 1
    thick = cv2.dilate(ink, np.ones((3, 1), np.uint8))
    steps = np.arange(width)
    # Digits often touch the line, so look for a straight stroke through the middle.
    best, line = 0.0, None
    for slope in np.linspace(-.3, .3, 25):
        for middle in range(int(top + height * .35), int(top + height * .65) + 1):
            path = np.rint(middle + slope * (steps - width / 2)).astype(int)
            if path.min() < 0 or path.max() >= len(ink):
                continue
            filled = float(thick[path, left + steps].mean())
            if filled > best:
                best, line = filled, path
    if line is None or best < .9:
        return
    stroke = max(2, height // 20)
    rows = np.arange(len(ink))[:, None]
    above, below = rows < line - stroke, rows > line + stroke
    area = ink[:, left:left + width]
    # The line is longer than the numbers, and the lower one has several digits.
    # Without these checks, the strokes of an ordinary 22 or 44 could match.
    digits = area & (abs(rows - line) > height * .12)  # the ends of a line may bend
    end = max(2, width // 20)
    if digits[:, :end].any() or digits[:, -end:].any() or not (area & above).any():
        return
    if (area & below).any(axis=0).mean() < .35:
        return  # only the stems of a 44
    _, _, stats, _ = cv2.connectedComponentsWithStats(area & below.astype(np.uint8), connectivity=8)
    if sum(h > height * .2 for h in stats[1:, cv2.CC_STAT_HEIGHT]) < 2:
        return
    area[~above] = 0


def _ink(page: Page, x0: float, x1: float, y0: float, y1: float) -> Image.Image | None:
    """The writing inside a cell, without its borders. None when the cell is empty."""
    width, height = page.image.size
    left, right, top, bottom = int(x0 * width), int(x1 * width), int(y0 * height), int(y1 * height)
    if right - left < 12 or bottom - top < 12:
        return None
    crop = page.image.crop((left, top, right, bottom))
    gray = cv2.cvtColor(np.asarray(crop), cv2.COLOR_RGB2GRAY)
    paper = float(np.percentile(gray, 80))
    dark = (gray < paper - 45).astype(np.uint8)
    rows, columns = dark.shape
    edge = max(3, rows // 10)
    count, labels, stats, _ = cv2.connectedComponentsWithStats(dark, connectivity=8)
    keep = np.zeros_like(dark)
    for index in range(1, count):
        x, y, w, h, area = stats[index]
        # Ruled lines are long, thin and close to the edge of the cell.
        flat = w > columns * .6 and h <= edge
        upright = h > rows * .8 and w <= edge * 2 and (x <= 2 or x + w >= columns - 2)
        outside = y + h <= edge or y >= rows - edge or x + w <= edge or x >= columns - edge
        if area < 6 or flat or upright or outside:
            continue
        # A digit that touches a border forms one shape with it: cut the border off.
        part = labels == index
        if w > columns * .9 or h > rows * .97:
            part[:edge], part[rows - edge:] = False, False
            part[:, :edge], part[:, columns - edge:] = False, False
        keep[part] = 1
    _drop_denominator(keep)
    if np.count_nonzero(keep) < max(12, rows * columns * .002):
        return None
    ys, xs = np.nonzero(keep)
    if ys.max() - ys.min() < rows * .12:
        return None  # a dash or a speck
    clean = np.asarray(crop).copy()
    near = cv2.dilate(keep, np.ones((5, 5), np.uint8)).astype(bool)
    clean[~near] = np.median(np.asarray(crop)[gray >= paper], axis=0)
    pad = 8
    box = (max(0, xs.min() - pad), max(0, ys.min() - pad),
           min(columns, xs.max() + pad), min(rows, ys.max() + pad))
    return Image.fromarray(clean).crop(box)


def _as_mark(document: Document, text: str) -> str:
    text = re.sub(r"\s+", "", normalize(text))
    if _absent(document, text):
        return text
    # A mark is never negative: a dash is a stroke of the pen or a border.
    return re.sub(r"[-–—'`_]", "", text.translate(LOOKALIKES)).strip(".")


def read_marks(document: Document, records: list[Record], ocr=None, *, cancel: Event | None = None) -> None:
    """Read every marks cell again by itself. This is what makes handwriting work.

    PDFs with text are included when a marks cell has writing but no text, such
    as a form that was filled in by hand.
    """
    for row in records:
        if cancel is not None and cancel.is_set():
            raise Cancelled()
        page = document.pages[row.page - 1]
        if page.layout is None or row.reviewed or page.method not in {"Local OCR", "PDF text"} \
                or (page.method == "PDF text" and row.mark):
            continue
        ink = _ink(page, *page.layout.mark, row.box[1], row.box[3])
        if ink is None:
            continue
        if ocr is None:
            from .ocr import LocalOCR
            ocr = LocalOCR()
        text, score = ocr.read_cell(ink)
        mark, before = _as_mark(document, text), _as_mark(document, row.mark)
        maximum = _maximum(document, row)

        def usable(value: str) -> bool:
            figure = number(value)
            return _readable_mark(document, value) and (figure is None or maximum is None
                                                        or figure <= Decimal(str(maximum)))

        if page.method == "PDF text":
            row.method, row.confidence = "Local OCR", 1.0
        if not row.raw_mark:
            row.raw_mark = text
        if usable(mark):
            # Two different readings of the same cell: at least one is wrong.
            agreed = not usable(before) or before == mark
            row.mark = mark
            row.confidence = score if agreed else min(score, .5)
        else:
            row.mark = before if usable(before) else row.mark or mark
            row.confidence = min(row.confidence, .5)


def refine_rolls(document: Document, ocr=None, *, threshold: float = LOW_CONFIDENCE,
                 budget: int = 60, cancel: Event | None = None) -> int:
    """Read unclear printed rolls once more, enlarged."""
    rows = [row for row in document.records if row.method == "Local OCR" and not row.reviewed
            and (row.confidence < threshold or any(issue.startswith(RETRY_ISSUES) for issue in row.issues))]
    if rows and ocr is None:
        from .ocr import LocalOCR
        ocr = LocalOCR()
    roster = _roster(document)
    changed = 0
    for row in rows[:budget]:
        if cancel is not None and cancel.is_set():
            raise Cancelled()
        page = document.pages[row.page - 1]
        if page.layout is None or (valid_roll(row.roll) and row.roll in roster):
            continue
        crop = _crop_cell(page.image, *page.layout.roll, row.box[1], row.box[3])
        if crop is None:
            continue
        words = ocr.recognize(crop)
        text = normalize("".join(word.text for word in sorted(words, key=lambda word: (word.cy, word.cx))))
        # Only a better reading replaces the first one.
        if text == row.roll or not valid_roll(text) or (roster and text not in roster) \
                or (not roster and valid_roll(row.roll)):
            continue
        row.roll = text
        changed += 1
    return changed


def extract_document(document: Document, *, autodetect: bool = True, refine: bool = True,
                     ocr=None, cancel: Event | None = None) -> Document:
    previous = None
    # Warnings about the file itself stay, such as which sheet was read.
    document.warnings = [warning for warning in document.warnings if not warning.startswith("Page ")]
    document.records = []
    for page in document.pages:
        if autodetect or page.layout is None:
            try:
                page.layout = detect_layout(page, previous, rosters=document.rosters)
            except ValueError as exc:
                document.warnings.append(str(exc))
                continue
        previous = page.layout
        records = extract_page(page)
        if not records:
            document.warnings.append(f"Page {page.number}: no rows found; check the column selection.")
        document.records.extend(records)
    if refine:
        read_marks(document, document.records, ocr, cancel=cancel)
    validate(document)
    if refine and refine_rolls(document, ocr, cancel=cancel):
        validate(document)
    return document
