# 10. Extractor: finding rolls and marks

[Handbook](README.md) · Previous: [Reading a page](09-extractor-reading.md) · Next: [Frontend](11-frontend.md)

Now we have words with positions. This chapter turns them into rows: `extract.py` for rolls and marks, `columns.py` for extra export columns.

```mermaid
flowchart LR
    A[Words and image] --> B[Find table lines]
    B --> C[Find the roll column]
    C --> D[Score the marks columns]
    D --> E[Cut into rows]
    E --> F[Read cells]
    F --> G[Validate]
    G --> H[Read doubtful cells again]
    H --> I[Validate again]
```

## Step 1: find the table lines

[`extractor/app/extract.py`](../../extractor/app/extract.py)

```python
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
```

1. **Adaptive threshold:** turns the image black and white. The limit is calculated for each neighbourhood, so shadows do not matter. Lines become white on black (`INV`).
2. **Morphological opening** with a tall, one-pixel-wide shape: only white structures at least that tall survive. Vertical lines stay, letters disappear. A wide, flat shape does the same for horizontal lines.
3. **Counting:** an x position is a line if more than 16% of the page height is white there. For horizontal lines it is 35% of the width.
4. **`_runs`** merges neighbouring pixels, because a line is several pixels thick.

The result is two lists: `xs` (vertical lines) and `ys` (horizontal lines).

## Step 2: find the roll column

`detect_layout` tries in this order:

1. **A header containing the word "roll".** The regular expression `\broll\b` requires a whole word, so "enrollment" does not match. The table lines around it give the column.
2. **The previous page.** Later pages often have no header, so they continue with the same column.
3. **Guess.** Numbers in the left 45% of the page are grouped by x position, and the largest group wins.

If all fail, the page gets a warning and the user draws the columns by hand.

## Step 3: choose the marks column

A marksheet often has several number columns: serial, quiz, midterm, total. Each one gets a score:

[`extractor/app/extract.py`](../../extractor/app/extract.py)

```python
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
```

```
score = header words + (number of numeric cells, at most 30) / 10
      + share of numeric cells × 2 + (distance right of the middle) × 2
```

Header words have weights, for example `total` +5, `marks` +4, `mark` +3, `grade` −6, `name` −3. They are searched inside the text and added up, so "Marks" gets 7 because it also contains "mark". A grade column looks like a result but contains letters, so it is pushed down. Totals are usually on the right, so position gives a small bonus.

**The real numbers for our sample sheet:**

| Column | Header | Numbers | Share | Position | Score |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Total (40) | total: 5 | 12 / 10 = 1.2 | 2 | (0.802 − 0.5) × 2 = 0.6 | **8.80** |
| Quiz (20) | 0 | 11 / 10 = 1.1 | 2 | (0.630 − 0.5) × 2 = 0.26 | 3.36 |
| SL | 0 | 1.2 | 2 | 0 (left half) | 3.20 |
| Name | name: −3 | 0 | 0 | | Skipped: no numbers |

The best column is used. Up to six are stored as `mark_candidates`, so the user can switch with one click. A wrong guess is therefore cheap to correct.

The maximum comes from the header too: `Total (40)` or `(40 Marks)` gives 40.

**Is this machine learning?** The OCR is. This scoring is not: it is a set of rules with weights we chose. The advantage is that every decision can be explained and changed, and it needs no training data. The disadvantage is that unusual headers may need a new keyword.

## Step 4: cut the page into rows

[`extractor/app/extract.py`](../../extractor/app/extract.py)

```python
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
```

**With table lines:** each space between two horizontal lines is one row. **Without:** words at almost the same height are grouped into lines.

**This is why a blank cell never shifts a mark.** We do not read a list of rolls and a list of marks and match them by number. We ask for each row: which words lie inside *this* row *and* inside the marks column? No word means an empty mark in that row, and the next row is not affected.

A row is kept if it has a mark or a name, even when the roll could not be read. It then gets the issue "Missing roll". Dropping it would hide a student.

The **confidence** of a row is the lower one of roll and mark, because a row is only as reliable as its weakest part.

## Step 5: validate

[`extractor/app/extract.py`](../../extractor/app/extract.py)

```python
def validate(document: Document) -> None:
    counts = Counter(row.roll for row in document.records if valid_roll(row.roll))
    for row in document.records:
        row.issues = []
        if not valid_roll(row.roll):
            row.issues.append("Missing roll" if not row.roll else "Roll must contain digits only")
        elif counts[row.roll] > 1:
            row.issues.append("Duplicate roll")
        raw_mark = normalize(row.mark)
        value = number(raw_mark)
        fraction = _fraction(raw_mark) if document.allow_fractions else None
        if not raw_mark:
            row.issues.append("Missing mark")
        elif _absent(document, raw_mark):
            pass
        elif re.fullmatch(r"[-–—]+", raw_mark):
            row.issues.append("Missing mark")
        elif value is None and fraction is None:
            row.issues.append("Mark is not a number")
        elif fraction is not None:
            numerator, denominator = fraction
            maximum = document.max_mark if document.max_mark is not None else row.max_mark
            if denominator <= 0:
                row.issues.append("Fraction denominator must be positive")
            elif numerator > denominator:
                row.issues.append("Fraction exceeds its total")
            if maximum is not None and (numerator > Decimal(str(maximum)) or denominator > Decimal(str(maximum))):
                row.issues.append(f"Mark exceeds {maximum:g}")
        elif value < 0:
            row.issues.append("Negative mark")
        else:
            maximum = document.max_mark if document.max_mark is not None else row.max_mark
            if maximum is not None and value > Decimal(str(maximum)):
                row.issues.append(f"Mark exceeds {maximum:g}")
        if row.method == "Local OCR" and not row.reviewed:
            row.issues.append("Verify OCR reading")
```

| Issue | When |
| :-- | :-- |
| Missing roll, Missing mark | Empty, or only dashes for a mark |
| Roll must contain digits only | Anything but 1 to 16 digits |
| Duplicate roll | The same roll twice in the document. **All** affected rows get it |
| Mark is not a number | Not a number, fraction or absent code |
| Negative mark, Mark exceeds 40 | Outside the allowed range |
| Fraction … | `16/15`, or a total of 0 |
| Verify OCR reading | Read by OCR and not yet confirmed |

- **Confirming a row removes only the last issue.** A real problem such as a duplicate stays until the values change.
- The maximum in the settings overrides the one from the header.
- `Counter` counts all rolls once, so the check needs one pass instead of comparing every pair.
- **`Decimal`, not `float`:** in binary floating point, `0.1 + 0.2` is `0.30000000000000004`. For comparing marks we want exact decimal numbers.
- `normalize` converts Bengali digits and the typographic minus sign. It never guesses: `1O` with the letter O stays as it is and gets an issue. Silently changing it to 10 might be wrong.

**Why are these rules only in Python?** The first extraction needs them, and so does every edit. A copy in TypeScript would drift apart over time. So the server asks `/validate`, at the cost of one internal request per edit.

## Step 6: read doubtful cells again

`refine_low_confidence` looks at OCR rows with a confidence below 0.7 or with a suspicious value (not a number, above the maximum, a roll that is not digits). It cuts out the single cell, enlarges it three times and runs OCR on it alone.

The new reading is accepted only if it is valid and either the old one was unusable or suspicious, or the new confidence is clearly better (by 0.08). The first reading stays in `raw_roll` and `raw_mark`. At most 60 cells are read again, so a terrible scan cannot take forever.

## Worked example

Row 3 of the sample has no quiz mark. These are the real positions:

1. Vertical lines: `0.100, 0.159, 0.268, 0.554, 0.705, 0.898`, so five columns.
2. Horizontal lines: `0.109, 0.140, 0.171, 0.202, 0.233, …`. The word "Roll" is between 0.109 and 0.140, so that is the header, and students start at 0.140.
3. Roll column: 0.159 to 0.268. Marks column: 0.705 to 0.898, as scored above.
4. The third student is between 0.202 and 0.233.
5. Words there: `3`, `1003`, `Chitra`, `Placeholder`, `22`.
6. The centre of `1003` is in the roll column, and `22` is in the marks column. The quiz column (0.554 to 0.705) is empty.
7. Result: `{"id": "p1-r3", "roll": "1003", "mark": "22", "max_mark": 40, "issues": []}`

If a user now chooses the quiz column instead, row 3 gets an empty mark and "Missing mark", and row 4 still gets its own 9.

## Extra columns for the export

`discover_columns` uses the same vertical lines. The name of each column is the text between its lines in the header. If at least 80% of the first 20 values are numbers, its type is number, except when the heading says roll, name, id or number.

To read a cell, the column's region is combined with the row's box:

[`extractor/app/columns.py`](../../extractor/app/columns.py)

```python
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
```

The row's box was fixed in step 4. So extra columns follow the same rows, and a blank cell is blank here too. Manual rows have no place on the page, so their extra cells are empty.

## Complexity

For *n* words and *r* rows on a page:

| Step | Cost |
| :-- | :-- |
| Table lines | Proportional to the number of pixels |
| Grouping words | O(n log n), sorting |
| Filling rows | O(r × n), each row looks through the words |
| Validation | O(r) |

With about 90 words and 12 rows, everything after reading took 0.1 seconds, most of it for the image work. The OCR is the slow part, not our algorithm. Sorting the words and moving through them once would make step 4 faster, but it would not be noticeable.

## Limits we know about

- The table needs a roll column on the left of the marks column.
- Merged cells and several tables on a page are not understood.
- Headers are recognised in English only.
- The weights and limits were chosen by trying examples. A labelled set of real marksheets would allow us to measure and tune them.
