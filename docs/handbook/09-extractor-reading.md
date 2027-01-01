# 9. Extractor: reading a page

[Handbook](README.md) · Previous: [The service](08-extractor-service.md) · Next: [Finding rolls and marks](10-extractor-algorithm.md)

The goal of this step is the same for every file: a list of **words with positions**, plus an image of the page. Everything after it works identically for spreadsheets, PDFs and photos.

```mermaid
flowchart TD
    F[File] -->|.xlsx, .csv| Z[Draw the cells as a table] --> W
    F --> Q{PDF?}
    Q -->|yes| T[Read the text with positions]
    T --> U{Text usable?}
    U -->|yes| W[Words]
    U -->|no, or OCR forced| R[Page as image, 200 DPI]
    Q -->|no, an image| I[Fix EXIF rotation, limit size]
    I --> P[Correct perspective]
    P --> K
    R --> K[Straighten, even out light]
    K --> O[OCR]
    O --> L{Hardly any text?}
    L -->|yes| X[Try 90, 180, 270 degrees] --> W
    L -->|no| W
```

## Spreadsheets become pages

Excel and CSV files already have rows and cells, so they could take a shortcut. We draw them as a page instead: a table with black lines, and one word for each cell.

[`extractor/app/spreadsheet.py`](../../extractor/app/spreadsheet.py)

```python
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
```

- **One path for everything.** Column search, review, re-extraction and the picture beside each row work without special cases.
- **Nothing is recognised by OCR.** The word gets the exact value of the cell, even if the drawing has to cut a long text.
- 40 rows make one page, and a file may have 2000 rows.

Details that matter with real files:

- The first visible sheet with a roll heading is used, and a warning names it if there are others.
- Excel stores a formula with its last result. Some programs save no result, so those cells look blank. We warn about it, because a blank mark would count as 0.
- An `.xlsx` file is a ZIP archive. We check the unpacked size first, since a few kilobytes can unpack to gigabytes (a **zip bomb**).

The **student list** is read by `read_students` in the same file. It finds the columns by their headings, and refuses a list with a missing or repeated exam roll. Everything else depends on this list, so a mistake has to stop here.

## Why the text of a PDF is not simply copied

A PDF is a set of drawing commands: "put this character at this place". It has no rows, no cells and often not even spaces. The order of the text in the file can differ from what we see. A table may be stored column by column, and an empty cell leaves no trace at all.

If we just took the text in order, this table would go wrong:

| Roll | Quiz | Total |
| :-- | :-- | :-- |
| 1002 | 18.5 | 36.5 |
| 1003 | *(blank)* | 22 |

The text would be `1002 18.5 36.5 1003 22`. Is 22 the quiz or the total? Only the **position** can tell.

## Reading characters with positions

`pdf_words` asks PDFium for each character and its box, and builds words from them. A new word starts at a space, at a jump to another line, or at a wide gap.

PDF coordinates start at the **bottom left** and use points (1/72 inch). Images start at the **top left**. We convert everything to fractions from the top left:

```python
box = [left / width, 1 - top / height, right / width, 1 - bottom / height]
```

**Why fractions?** They do not depend on the resolution. The same box fits the PDF, the 200 DPI image, a smaller copy for line detection, and the browser at any zoom.

Spreadsheet programs often rotate long headers by 90°. Vertical characters are detected by their angle and joined in the order in which they were written. Otherwise each letter would become its own word.

## Is the text usable?

A scanned PDF can contain no text, or only a page number, or text from a poor OCR program. So we do not ask whether there is text, but whether there is enough:

[`extractor/app/document.py`](../../extractor/app/document.py)

```python
def text_is_usable(words: list[Word]) -> bool:
    text = "".join(word.text for word in words)
    chars = len("".join(text.split()))
    numeric = sum(any(character.isdigit() for character in word.text) for word in words)
    damaged = text.count("\ufffd")
    return chars >= 20 and (numeric >= 8 or chars >= 160) and damaged <= max(3, chars * .05)
```

At least 20 characters, and either 8 words with digits or 160 characters, and almost no "�" (the sign for a broken character). This is a **heuristic**: a practical rule that works for typical marksheets, not a proof.

Why prefer PDF text at all? It is exact and fast. In our test, the sample PDF was opened in about 0.02 seconds, and the same page as a scan took about 2.7 seconds.

## Image cleanup

OCR works best on straight, evenly lit text. `preprocess.py` uses OpenCV and applies each step only if it seems necessary, because every change also costs a little sharpness.

### Perspective, only for images

A photo taken at an angle shows the sheet as a trapezoid.

1. Skip the step if more than 84% of the image is nearly white: that is a flat scan.
2. Find edges with **Canny** and the outlines formed by them.
3. Look for a large outline (at least 30% of the image) with exactly four corners.
4. Calculate the transformation that maps these corners to a rectangle, and apply it.

### Skew

A sheet that lies slightly rotated in the scanner makes text lines cross the table rows.

[`extractor/app/preprocess.py`](../../extractor/app/preprocess.py)

```python
def estimate_skew(image: Image.Image) -> float:
    array = _array(image)
    gray = cv2.cvtColor(array, cv2.COLOR_RGB2GRAY)
    edges = cv2.Canny(gray, 50, 150)
    height, width = gray.shape
    lines = cv2.HoughLinesP(edges, 1, np.pi / 180, threshold=80,
                            minLineLength=max(40, width // 4), maxLineGap=20)
    angles = []
    if lines is not None:
        for x0, y0, x1, y1 in np.asarray(lines).reshape(-1, 4):
            dx, dy = int(x1) - int(x0), int(y1) - int(y0)
            if not dx or abs(dx) < abs(dy) * 3:
                continue
            angle = math.degrees(math.atan2(dy, dx))
            if abs(angle) <= 12:
                angles.append(angle)
    if len(angles) >= 5:
        correction = -median(angles)
    else:
        correction = -_projection_angle(gray)
    return 0.0 if abs(correction) < 0.35 else max(-12.0, min(12.0, correction))
```

- The **Hough transform** finds straight lines. Every edge pixel votes for all lines it could belong to, and lines with many votes win. Table rules are ideal for this.
- The **median** of the angles is used, not the average. A few wrong lines barely influence it.
- Fewer than five lines? Then the **projection profile** decides: rotate a small copy from −6° to 6° and sum the dark pixels in each row. When the text is straight, full and empty rows alternate strongly, so the variance is highest.
- Below 0.35° nothing is done. Above 12° the correction is limited, since it is probably a wrong measurement.

### Light

A shadow makes one side darker. We shrink the image to 32×32 to see only the background. If its brightness varies enough, **CLAHE** improves the contrast in small areas separately. It works on the lightness channel only (LAB colours), so colours stay natural.

### Orientation

If OCR finds almost nothing, the page may be sideways or upside down. We try 0°, 90°, 180° and 270° on a small copy and keep the one that gives the most confident text. It costs four extra OCR runs, so it happens only when needed.

The applied steps are stored as `notes`, for example "deskewed 1.5°". The corrected image is what the user sees, so all positions match it.

## OCR

**Optical character recognition** turns pixels into text. We use **RapidOCR**, which runs PaddleOCR models with **ONNX Runtime** on the CPU. Three models work one after the other:

| Model | Question |
| :-- | :-- |
| Detection | Where is text? Returns four-sided boxes |
| Classification | Is this line upside down? |
| Recognition | Which characters are these? Returns text and a confidence from 0 to 1 |

[`extractor/app/ocr.py`](../../extractor/app/ocr.py)

```python
def recognize(self, image: Image.Image) -> list[Word]:
    self.load()
    # RapidOCR expects OpenCV's BGR order for ndarray inputs.
    result = self._engine(np.asarray(image.convert("RGB"))[:, :, ::-1].copy(),
                          use_det=True, use_cls=True, use_rec=True)
    if result.boxes is None or result.txts is None:
        return []
    width, height = image.size
    words = []
    for points, text, score in zip(result.boxes, result.txts, result.scores):
        x0, y0 = points.min(axis=0)
        x1, y1 = points.max(axis=0)
        words.append(Word(text, (float(x0 / width), float(y0 / height),
                                 float(x1 / width), float(y1 / height)), float(score)))
    return words
```

- `[:, :, ::-1]` reverses the colour order. OpenCV-style tools expect blue-green-red, Pillow provides red-green-blue.
- A detected box can be tilted. We take the smallest upright rectangle around it.
- **ONNX** is an exchange format for trained models. We do not need the large framework with which they were trained.

**Did we train a model?** No. We use existing ones. Our work is everything around them: preparing images, finding the table, assigning values to students and checking them.

**What does the confidence mean?** It is the model's own estimate, not a guarantee. A model can be confidently wrong. That is why **every** OCR row carries the issue "Verify OCR reading" until a person confirms it, even at 99.99%.

**A real example:** on our sample scan, all 12 pairs of roll and mark were right, but the header "SL" was read as "7S". It did no harm, because that column is not used, and the heading can be renamed.

## Handwritten marks

The model is made for printed lines, but it also knows digits. Its weak point is the **detection**: a single handwritten `7` in a large cell is often not seen as text at all. We do not need detection, though. After finding the table, we know where every mark is. So each marks cell is cut out and goes straight to the recognition model:

[`extractor/app/ocr.py`](../../extractor/app/ocr.py)

```python
def read_cell(self, image: Image.Image) -> tuple[str, float]:
    """Read one table cell. Text detection often misses a single handwritten
    digit, so the whole crop goes straight to the recognition model."""
    self.load()
    result = self._engine(np.asarray(image.convert("RGB"))[:, :, ::-1].copy(),
                          use_det=False, use_cls=False, use_rec=True)
    if not result.txts:
        return "", 0.0
    return result.txts[0].strip(), float(result.scores[0])
```

What we measured with artificial sheets, made from a public collection of handwritten digits (MNIST):

| Method | Result |
| :-- | :-- |
| Reading the whole page, 30 single digits | About 50% |
| Reading cell by cell, 300 single digits | 90% (269) |
| The complete program with all steps of [chapter 10](10-extractor-algorithm.md#step-5-read-the-marks-cell-by-cell), 180 marks | 97% (174) |

These digits are cleaner than a tired examiner's. We had no real sheets to measure, so the honest statement is: it saves typing, and **every** row must be compared with the original.

**Why not a cloud service that reads handwriting better?** Names, rolls and marks would leave our computer. We decided against that.

## Resolution

PDF pages are rendered at **200 DPI**, at most 3000 pixels on the longer side. An A4 page becomes 1654 × 2339 pixels. At lower resolutions the decimal point in `18.5` can disappear. Higher ones take more time and memory. Uploaded images are limited to 3000 pixels too.

## Limits we know about

- Handwritten **marks** are read, but not reliably, and we have not measured real sheets. Handwritten rolls are not supported: print the template, which already contains them.
- One table per page. Two tables side by side confuse the column search.
- Curved pages, for example from a book, are not flattened.
- Bengali digits in PDF text are converted. OCR of Bengali images has not been tested.
- We checked generated scans. We have not measured accuracy on a collection of real photos.
