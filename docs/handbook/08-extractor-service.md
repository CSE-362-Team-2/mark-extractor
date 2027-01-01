# 8. Extractor: the service

[Handbook](README.md) · Previous: [Results and workbook](07-results.md) · Next: [Reading a page](09-extractor-reading.md)

## What it is

A small **FastAPI** application inside the Docker network. It receives a file or page data and returns readings. It has no users, no database and no permanent files. Because of that, any request can be repeated safely and the container can be replaced at any time.

| Layer | File | Job |
| :-- | :-- | :-- |
| HTTP | `main.py` | Requests, threads, streaming, error responses |
| Shapes | `schemas.py`, `models.py` | What a request must contain |
| Use cases | `service.py` | What each endpoint does, without HTTP |
| Reading | `document.py`, `spreadsheet.py`, `preprocess.py`, `ocr.py` | File to words with positions |
| Understanding | `extract.py` | Words to rolls and marks |

`service.py` knows nothing about HTTP, so it can be tested without a server.

| Endpoint | Used by | Heavy? |
| :-- | :-- | :-- |
| `GET /health` | Docker's health check | No |
| `POST /extract` | The job queue after an upload | Yes |
| `POST /reextract` | Changing columns in the review | Yes, it may use OCR |
| `POST /validate` | Every row change, and a new student list | No |
| `POST /students` | Creating a semester or replacing its list | No |

## Theory: async, threads and the GIL

FastAPI runs on an **event loop**, like Node. An `async def` function shares one thread with all other requests. OCR for two seconds on that thread would freeze everything, even `/health`, and Docker would think the service is dead.

So heavy work moves to other threads:

[`extractor/app/main.py`](../../extractor/app/main.py)

```python
# PDFium is not thread-safe and OCR uses every core it gets, so a single worker
# runs extractions and re-extractions one after another. It also owns the models.
engine = ThreadPoolExecutor(max_workers=1, thread_name_prefix="extraction")
ocr = LocalOCR()

# The words of a 50-page document are far larger than Starlette's 1 MB default.
MAX_PAYLOAD_BYTES = 64 * 1024 * 1024
DISCONNECT_CHECK_SECONDS = 0.5

Body = TypeVar("Body", bound=BaseModel)
```

| Work | Where it runs |
| :-- | :-- |
| Receiving requests, sending lines | Event loop |
| `/extract`, `/reextract` | `engine`, exactly **one** worker thread |
| `/validate`, `/students` | FastAPI's general thread pool |

**Why one worker?** PDFium is not thread-safe: using it from two threads at once can crash. OCR also uses several cores by itself. One worker makes both safe and predictable.

**What about the GIL?** Python's Global Interpreter Lock lets only one thread run Python code at a time. Threads still help here, because OpenCV and ONNX Runtime are native libraries that release the lock during heavy calculations. The event loop can continue meanwhile.

**Why not processes?** Each would load its own copy of the OCR models. One worker is enough for our use. For more throughput we would run several extractor containers.

**Loading the models once:** `lifespan` starts loading when the server starts, so the first user does not wait. In our test, loading took about half a second.

## Checking requests with Pydantic

[`extractor/app/schemas.py`](../../extractor/app/schemas.py)

```python
class ReextractRequest(ValidationSettings):
    pages: list[PageData]
    records: list[Record]
    warnings: list[str] = []
    page: int = Field(ge=1)
    scope: Literal["page", "all", "auto"] = "page"
    layout: Layout | None = None

    @model_validator(mode="after")
    def usable_layout(self):
        if self.scope == "auto":
            return self
        if self.layout is None:
            raise ValueError("Select roll and marks columns first.")
        roll, mark = self.layout.roll, self.layout.mark
        if not (0 <= roll[0] < roll[1] <= mark[0] < mark[1] <= 1
                and 0 <= self.layout.top < self.layout.bottom <= 1):
            raise ValueError("Select separate roll and marks columns from left to right, and a non-empty row area.")
        return self
```

Pydantic checks types and converts JSON to Python objects. `Literal` allows only the listed values. The `model_validator` checks a rule that involves several fields: the roll column must be left of the marks column.

The server has already checked this. We check again, because the extractor should not crash on bad input, whoever sends it.

`ValidationSettings` are part of every request that checks rows: the maximum mark, the codes for absent, and the **rosters**, two lists with the exam rolls and class rolls of the semester. The extractor keeps none of them.

Error messages name the field but never repeat the input, since it could contain a PDF password.

## Streaming the result

A real answer to `POST /extract`, shortened:

```
{"type": "progress", "message": "Opening document…"}
{"type": "progress", "message": "Reading page 1 of 1…"}
{"type": "progress", "message": "Pairing rolls and marks by row…"}
{"type": "page", "number": 1, "method": "PDF text", "words": […], "image_png_base64": "…"}
{"type": "result", "records": […], "warnings": []}
```

- The order is fixed: progress, all pages, then `result`. If there is no `result`, something went wrong.
- Images are **Base64**, because JSON cannot contain binary data. That makes them about a third larger. It is acceptable inside one machine and keeps everything in one stream.
- An error after the stream has started cannot change the status code, since `200` was already sent. So it is an event: `{"type": "error", "message": "…"}`.

**Threads and the event loop have to cooperate.** The worker thread produces lines, and the event loop sends them:

[`extractor/app/main.py`](../../extractor/app/main.py)

```python
async def extraction_lines(request: Request, data: bytes, suffix: str, settings: ValidationSettings,
                           force_ocr: bool, password: str | None) -> AsyncIterator[str]:
    loop = asyncio.get_running_loop()
    lines: asyncio.Queue[str | None] = asyncio.Queue(maxsize=1)
    cancel = Event()

    def send(line: str | None) -> None:
        # Waits while the client is behind, so page images never pile up in memory.
        delivery = asyncio.run_coroutine_threadsafe(lines.put(line), loop)
        while True:
            try:
                return delivery.result(timeout=DISCONNECT_CHECK_SECONDS)
            except TimeoutError:
                if cancel.is_set():
                    delivery.cancel()
                    raise Cancelled() from None

    def work() -> None:
        try:
            service.extract(data, suffix, settings, force_ocr=force_ocr, password=password, ocr=ocr, cancel=cancel,
                            emit=lambda event: send(json.dumps(event, ensure_ascii=False) + "\n"))
            send(None)
        except Cancelled:
            pass

    job = engine.submit(work)
    try:
        while True:
            try:
                line = await asyncio.wait_for(lines.get(), DISCONNECT_CHECK_SECONDS)
            except TimeoutError:
                # OCR of one page is silent for seconds: look for a closed connection.
                if await request.is_disconnected():
                    return
                continue
            if line is None:
                return
            yield line
    finally:
        cancel.set()
        job.cancel()
```

This is the hardest function of the project. Its parts:

1. **`asyncio.Queue(maxsize=1)`** connects both sides, but asyncio objects must only be used on the event loop. `run_coroutine_threadsafe` hands the `put` over to it safely.
2. **Backpressure:** the queue has one place. If the receiver is slow, the worker waits. Otherwise 50 encoded page images could pile up in memory.
3. **Noticing a closed connection:** while a page is being read, nothing is sent for seconds. So every 0.5 seconds the loop checks whether the client is still there.
4. **`finally`** runs in every case: finished, failed or disconnected. It sets the `cancel` event and removes the job if it has not started.

## Cancelling

A thread cannot be killed safely, because it could hold memory or an open file. Instead it **cooperates**: `cancel` is a `threading.Event`, a flag that is safe between threads. The work checks it before each page and between steps:

[`extractor/app/service.py`](../../extractor/app/service.py)

```python
def stop_if(cancel: Event) -> None:
    if cancel.is_set():
        raise Cancelled()
```

An exception is used because it leaves all nested functions at once and still runs their `finally` blocks, which close the PDF.

The page that is currently being read is finished first. To the user the cancel looks immediate, because the server marks the document as cancelled as soon as the connection is closed. The next document waits until the worker is free.

## What `/extract` does

[`extractor/app/service.py`](../../extractor/app/service.py)

```python
def extract(data: bytes, suffix: str, settings: ValidationSettings, *, force_ocr: bool, password: str | None,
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
        apply_settings(document, settings)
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
```

- **`TemporaryDirectory`** deletes the file as soon as it has been read, even after an error. A test checks that nothing is left behind.
- **Second chance:** some PDFs contain text that is useless, for example with broken character codes. If the text gave no rows, the pages are read again with OCR.
- **Two kinds of errors:** a `ValueError` has a message written for the user, such as "The PDF password is incorrect." Anything else is a bug. It is logged, and the user gets a general message.

## Offline and private

The OCR package contains its models. We pass their exact paths, so nothing is downloaded while the service runs, and we switch off the usage telemetry of ONNX Runtime. `python -m app.selftest` and the tests block all network functions and still recognise text.

## The image

The extractor's Dockerfile has three stages: `base` (dependencies and code), `test` (adds pytest) and `runner` (the final image, running as the user `nobody`). It uses a single process on purpose, because the job order and the models live in that process.

`RUN --mount=type=cache` keeps downloaded packages between builds. This needs Docker BuildKit, which is why Docker Buildx is required.
