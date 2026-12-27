from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from app.main import app
from marksheets import STUDENTS, marksheet_pdf


@pytest.fixture(scope="session")
def pdf() -> bytes:
    return marksheet_pdf()


@pytest.fixture(scope="session")
def two_page_pdf() -> bytes:
    return marksheet_pdf(STUDENTS[:7], STUDENTS[7:])


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as client:
        yield client


@pytest.fixture
def no_network(monkeypatch):
    import socket

    def blocked(*args, **kwargs):
        raise AssertionError("OCR attempted a network request")

    monkeypatch.setattr(socket.socket, "connect", blocked)
    monkeypatch.setattr(socket, "create_connection", blocked)
    monkeypatch.setattr(socket, "getaddrinfo", blocked)


def run_extract(client, name: str, data: bytes, **fields) -> list[dict]:
    response = client.post("/extract", files={"file": (name, data)}, data=fields)
    assert response.status_code == 200, response.text
    return [json.loads(line) for line in response.text.splitlines()]
