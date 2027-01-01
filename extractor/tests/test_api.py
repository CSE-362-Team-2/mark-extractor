from __future__ import annotations

import base64
import http.client
import io
import json
import socket
import threading
import time

import pytest
import uvicorn
from PIL import Image

from app import main, service
from conftest import run_extract
from marksheets import PASSWORD, marksheet_pdf, pairs, scan_png

SETTINGS = {"max_mark": None, "absent_codes": [], "rosters": []}


@pytest.fixture(scope="module")
def extracted(client, two_page_pdf):
    """What the server stores after an upload: page data, page images and records."""
    events = run_extract(client, "marks.pdf", two_page_pdf)
    pages = [event for event in events if event["type"] == "page"]
    images = {page["number"]: base64.b64decode(page["image_png_base64"]) for page in pages}
    keys = ("number", "method", "words", "layout", "mark_candidates", "notes")
    return {"events": events, "images": images, "records": events[-1]["records"],
            "pages": [{key: page[key] for key in keys} for page in pages]}


def send_pages(client, path, payload, images):
    files = [("pages", (f"{number}.png", data, "image/png")) for number, data in images.items()]
    return client.post(path, data={"payload": json.dumps(payload)}, files=files)


def reextract(client, extracted, **changes):
    payload = {"pages": extracted["pages"], "records": extracted["records"], "warnings": [],
               "page": 1, "scope": "auto", "layout": None, **SETTINGS, **changes}
    return send_pages(client, "/reextract", payload, extracted["images"])


def read(records):
    return [(record["roll"], record["mark"]) for record in records]


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_extract_streams_progress_pages_and_result(extracted):
    events = extracted["events"]
    kinds = [event["type"] for event in events]
    assert kinds[0] == "progress" and kinds[-3:] == ["page", "page", "result"]
    page = events[-3]
    image = Image.open(io.BytesIO(extracted["images"][1]))
    assert (image.format, image.size) == ("PNG", (page["width"], page["height"]))
    assert set(page["words"][0]) == {"text", "box", "confidence"}
    assert page["layout"]["label"] == "Total (40)" and page["mark_candidates"]
    assert read(events[-1]["records"]) == pairs()
    assert events[-1]["warnings"] == []


def test_encrypted_pdf_and_password_never_logged(client, caplog, capfd):
    locked = marksheet_pdf(password=PASSWORD)
    assert "password protected" in run_extract(client, "locked.pdf", locked)[-1]["message"]
    wrong = run_extract(client, "locked.pdf", locked, password="not-the-one")[-1]
    assert wrong == {"type": "error", "message": "The PDF password is incorrect."}
    assert read(run_extract(client, "locked.pdf", locked, password=PASSWORD)[-1]["records"]) == pairs()
    output = caplog.text + "".join(capfd.readouterr())
    assert PASSWORD not in output and "not-the-one" not in output


@pytest.mark.parametrize("name,data,status", [("program.exe", b"abc", 415), ("empty.pdf", b"", 400)])
def test_unusable_uploads(client, name, data, status):
    response = client.post("/extract", files={"file": (name, data)})
    assert response.status_code == status
    assert isinstance(response.json()["detail"], str)


def test_upload_limits(client, two_page_pdf, monkeypatch):
    monkeypatch.setattr(service, "MAX_PAGES", 1)
    assert "1-page limit" in run_extract(client, "marks.pdf", two_page_pdf)[-1]["message"]
    monkeypatch.setattr(main, "MAX_UPLOAD_BYTES", 100)
    assert client.post("/extract", files={"file": ("marks.pdf", two_page_pdf)}).status_code == 413


def test_damaged_pdf_reports_an_error_event(client):
    event = run_extract(client, "broken.pdf", b"not a pdf")[-1]
    assert event["type"] == "error" and "damaged" in event["message"]


def test_no_files_are_left_behind(client, pdf, tmp_path, monkeypatch):
    monkeypatch.setattr("tempfile.tempdir", str(tmp_path))
    run_extract(client, "marks.pdf", pdf)
    run_extract(client, "broken.pdf", b"not a pdf")
    assert list(tmp_path.iterdir()) == []


@pytest.mark.ocr
def test_scanned_image(client, pdf, no_network):
    events = run_extract(client, "scan.png", scan_png(pdf))
    assert read(events[-1]["records"]) == pairs()
    assert all(row["issues"] == ["Verify OCR reading"] for row in events[-1]["records"])
    assert events[-2]["method"] == "Local OCR"


def test_reextract_one_page_then_auto(client, extracted):
    # Select the quiz column on page 1 only.
    quiz = next(c for c in extracted["pages"][0]["mark_candidates"] if c["label"] == "Quiz (20)")
    layout = {**extracted["pages"][0]["layout"], "mark": [quiz["left"], quiz["right"]],
              "label": "Custom marks column", "max_mark": None, "automatic": False}
    changed = reextract(client, extracted, scope="page", layout=layout).json()
    marks = [mark for _roll, mark in read(changed["records"])]
    assert marks == ["15", "18.5", "", "9", "12", "20", "7.5", "33.5", "24", "29.5", "38", "9"]
    assert changed["pages"][0]["layout"]["label"] == "Custom marks column"

    everywhere = reextract(client, extracted, scope="all", layout=layout).json()
    assert [mark for _roll, mark in read(everywhere["records"])][7:] == ["16", "11", "14", "19", "0"]

    reset = reextract(client, {**extracted, **changed}).json()
    assert read(reset["records"]) == pairs()


def test_reextract_applies_the_validation_settings(client, extracted):
    records = reextract(client, extracted, max_mark=35).json()["records"]
    assert [row["roll"] for row in records if row["issues"] == ["Mark exceeds 35"]] == ["1002", "1006", "1011"]


def test_reextract_accepts_payloads_larger_than_a_default_form_field(client, extracted):
    response = reextract(client, extracted, warnings=["x" * 2_000_000])
    assert response.status_code == 200, response.text[:200]


def test_reextract_rejects_bad_requests(client, extracted):
    layout = extracted["pages"][0]["layout"]
    crossed = reextract(client, extracted, scope="page", layout={**layout, "roll": [.8, .9]})
    assert crossed.status_code == 422 and crossed.json()["detail"].startswith("Select separate roll")
    assert reextract(client, extracted, scope="page").json()["detail"] == "Select roll and marks columns first."
    assert reextract(client, extracted, page=9).json()["detail"] == "Page not found."
    assert reextract(client, {**extracted, "images": {1: extracted["images"][1]}}).status_code == 422
    assert client.post("/reextract", data={"other": "x"}).status_code == 422


def test_validate_normalises_and_recomputes_issues(client, extracted):
    first, second, third, fourth, fifth = (dict(row) for row in extracted["records"][:5])
    first.update(roll=" ০১০০১ ", mark="১২.৫", issues=["Stale"])
    second.update(roll=third["roll"], mark="ab")
    third.update(mark="")
    fourth.update(mark="41")
    fifth.update(roll="", mark="-1")
    rows = client.post("/validate", json={"records": [first, second, third, fourth, fifth], **SETTINGS,
                                          "absent_codes": ["AB"]}).json()["records"]
    assert (rows[0]["roll"], rows[0]["mark"], rows[0]["issues"]) == ("01001", "12.5", [])
    assert rows[1]["issues"] == rows[2]["issues"] == ["Duplicate roll"]
    assert rows[3]["issues"] == ["Mark exceeds 40"]
    assert rows[4]["issues"] == ["Missing roll", "Negative mark"]
    listed = client.post("/validate", json={"records": [first, fourth], **SETTINGS, "max_mark": 50,
                                            "rosters": [["01001", "7"], ["1"]]}).json()["records"]
    assert [row["issues"] for row in listed] == [[], ["Roll is not in the student list"]]
    response = client.post("/validate", json={"records": [], **SETTINGS, "max_mark": -5})
    assert response.status_code == 422 and response.json()["detail"].startswith("max_mark: ")


def test_extract_uses_the_settings(client, pdf):
    settings = {"max_mark": 35, "rosters": [["1001", "1002"], []]}
    rows = run_extract(client, "marks.pdf", pdf, settings=json.dumps(settings))[-1]["records"]
    assert [row["issues"] for row in rows[:3]] == [[], ["Mark exceeds 35"], ["Roll is not in the student list"]]


def test_student_list(client):
    sheet = b"Sl. No.,Class roll,Exam Roll,Name\n1,51,1001,Amina\n2,52,1002,Borhan\n3,,,\n"
    answer = client.post("/students", files={"file": ("list.csv", sheet)})
    assert answer.json()["students"][1] == {"class_roll": "52", "exam_roll": "1002", "name": "Borhan"}
    assert client.post("/students", files={"file": ("list.pdf", b"%PDF-")}).status_code == 415
    for bad, reason in ((b"a,b\n1,2\n", "Could not find"), (sheet.replace(b"1002", b"1001"), "twice"),
                        (sheet.replace(b"1002", b""), "missing"), (sheet.replace(b"1002", b"10-2"), "not a valid")):
        answer = client.post("/students", files={"file": ("list.csv", bad)})
        assert answer.status_code == 422 and reason in answer.json()["detail"]


@pytest.fixture
def live_server():
    """Closing a connection needs a real socket; TestClient has none."""
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(main.app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run)
    thread.start()
    deadline = time.monotonic() + 10
    while not server.started and time.monotonic() < deadline:
        time.sleep(.02)
    yield port
    server.should_exit = True
    thread.join(10)


def test_closing_the_connection_cancels_and_other_endpoints_stay_responsive(live_server, pdf, monkeypatch):
    started, cancelled = threading.Event(), threading.Event()

    def slow_open(*_args, cancel, **_kwargs):
        started.set()
        if cancel.wait(10):
            cancelled.set()
        raise service.Cancelled()

    monkeypatch.setattr(service, "open_document", slow_open)
    boundary = "marks"
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\n\r\n'.encode()
            + pdf + f"\r\n--{boundary}--\r\n".encode())
    upload = http.client.HTTPConnection("127.0.0.1", live_server, timeout=5)
    upload.request("POST", "/extract", body, {"Content-Type": f"multipart/form-data; boundary={boundary}"})
    response = upload.getresponse()
    assert json.loads(response.readline())["type"] == "progress"
    assert started.wait(5)

    other = http.client.HTTPConnection("127.0.0.1", live_server, timeout=2)
    other.request("GET", "/health")
    assert other.getresponse().read() == b'{"status":"ok"}'
    other.request("POST", "/validate", json.dumps({"records": []}), {"Content-Type": "application/json"})
    assert other.getresponse().status == 200
    other.close()

    assert not cancelled.is_set()
    response.close()
    upload.close()
    assert cancelled.wait(5)
