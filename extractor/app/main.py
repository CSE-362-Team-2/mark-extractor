"""Internal HTTP API. Only the Hono server calls it: no auth, no database, no stored files."""
from __future__ import annotations

import asyncio
import json
import re
from collections.abc import AsyncIterator, Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from threading import Event
from typing import TypeVar

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response, StreamingResponse
from pydantic import BaseModel, ValidationError
from starlette.datastructures import UploadFile

from . import service
from .document import SUPPORTED, UNSUPPORTED
from .models import Cancelled, InvalidRequest
from .ocr import LocalOCR
from .schemas import ReextractRequest, ValidateRequest, ValidationSettings
from .service import MAX_PAGES, MAX_UPLOAD_BYTES
from .spreadsheet import SPREADSHEETS, read_students

# PDFium is not thread-safe and OCR uses every core it gets, so a single worker
# runs extractions and re-extractions one after another. It also owns the models.
engine = ThreadPoolExecutor(max_workers=1, thread_name_prefix="extraction")
ocr = LocalOCR()

# The words of a 50-page document are far larger than Starlette's 1 MB default.
MAX_PAYLOAD_BYTES = 64 * 1024 * 1024
DISCONNECT_CHECK_SECONDS = 0.5

Body = TypeVar("Body", bound=BaseModel)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    engine.submit(ocr.load)
    yield


app = FastAPI(title="Mark extractor", lifespan=lifespan, docs_url=None, redoc_url=None)


def describe(errors) -> str:
    """One readable line. Never echo the input: it may hold a PDF password."""
    first = errors[0]
    message = first["msg"].removeprefix("Value error, ")
    if first["type"] == "value_error":
        return message
    location = ".".join(str(part) for part in first["loc"] if part != "body")
    return f"{location}: {message}" if location else message


@app.exception_handler(RequestValidationError)
async def invalid_request(_request: Request, exc: RequestValidationError):
    return JSONResponse({"detail": describe(exc.errors())}, status_code=422)


@app.exception_handler(ValidationError)
async def invalid_payload(_request: Request, exc: ValidationError):
    return JSONResponse({"detail": describe(exc.errors())}, status_code=422)


@app.exception_handler(InvalidRequest)
async def unusable_request(_request: Request, exc: InvalidRequest):
    return JSONResponse({"detail": str(exc)}, status_code=422)


@app.exception_handler(Exception)
async def unexpected_error(_request: Request, _exc: Exception):
    return JSONResponse({"detail": "The extraction service failed unexpectedly."}, status_code=500)


async def page_form(request: Request, model: type[Body]) -> tuple[Body, dict[int, bytes]]:
    """Read `payload` (JSON) and the `pages` files, named <number>.png."""
    async with request.form(max_files=MAX_PAGES, max_part_size=MAX_PAYLOAD_BYTES) as form:
        payload = form.get("payload")
        if not isinstance(payload, str):
            raise InvalidRequest("The payload field is missing.")
        images = {}
        for file in form.getlist("pages"):
            name = re.fullmatch(r"([0-9]+)\.png", file.filename or "") if isinstance(file, UploadFile) else None
            if name is None:
                raise InvalidRequest("Name every page image <page number>.png.")
            images[int(name[1])] = await file.read()
    return await run_in_threadpool(model.model_validate_json, payload), images


async def respond(work: Callable[..., dict], *args) -> Response:
    """Run and serialise off the event loop, so /health stays responsive."""
    body = await run_in_threadpool(lambda: json.dumps(work(*args), ensure_ascii=False))
    return Response(body, media_type="application/json")


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.post("/extract")
async def extract(request: Request):
    too_large = HTTPException(413, "The file exceeds the 50 MB limit.")
    # Checked before the body is read; multipart framing needs a little extra room.
    length = request.headers.get("content-length", "")
    if length.isdigit() and int(length) > MAX_UPLOAD_BYTES + 1024 * 1024:
        raise too_large
    async with request.form(max_files=1) as form:
        file = form.get("file")
        if not isinstance(file, UploadFile):
            raise InvalidRequest("The file field is missing.")
        suffix = Path(file.filename or "").suffix.lower()
        if suffix not in SUPPORTED:
            raise HTTPException(415, UNSUPPORTED)
        data = await file.read(MAX_UPLOAD_BYTES + 1)
        force_ocr = form.get("force_ocr") in ("true", "1", "on")
        password = form.get("password")
        settings = ValidationSettings.model_validate_json(str(form.get("settings") or "{}"))
    if not data:
        raise HTTPException(400, "The file is empty. Choose a PDF or image with a marksheet.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise too_large
    return StreamingResponse(
        extraction_lines(request, data, suffix, settings, force_ocr, password if isinstance(password, str) else None),
        media_type="application/x-ndjson")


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


@app.post("/reextract")
async def reextract(request: Request):
    payload, images = await page_form(request, ReextractRequest)
    cancel = Event()

    def work() -> str:
        return json.dumps(service.reextract(payload, images, ocr=ocr, cancel=cancel), ensure_ascii=False)

    job = asyncio.get_running_loop().run_in_executor(engine, work)
    try:
        while not (await asyncio.wait({job}, timeout=DISCONNECT_CHECK_SECONDS))[0]:
            if await request.is_disconnected():
                return Response(status_code=499)
        return Response(job.result(), media_type="application/json")
    finally:
        cancel.set()
        job.cancel()


@app.post("/validate")
async def validate(payload: ValidateRequest):
    return await respond(service.revalidate, payload)



@app.post("/students")
async def students(request: Request):
    async with request.form(max_files=1) as form:
        file = form.get("file")
        if not isinstance(file, UploadFile):
            raise InvalidRequest("The file field is missing.")
        suffix = Path(file.filename or "").suffix.lower()
        if suffix not in SPREADSHEETS:
            raise HTTPException(415, "Choose an Excel (.xlsx) or CSV file.")
        data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "The file exceeds the 50 MB limit.")
    return await respond(read_students, data, suffix)
