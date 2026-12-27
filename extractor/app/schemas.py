"""Request bodies. The dataclasses in models.py define the shapes they carry."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, model_validator

from .models import ExportColumn, Layout, MarkCandidate, Record, Word


class PageData(BaseModel):
    number: int = Field(ge=1)
    method: str
    words: list[Word]
    layout: Layout | None = None
    mark_candidates: list[MarkCandidate] = []
    notes: list[str] = []


class ValidationSettings(BaseModel):
    max_mark: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    absent_codes: list[str] = []
    allow_fractions: bool = True


class ValidateRequest(ValidationSettings):
    records: list[Record]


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


class DiscoverRequest(BaseModel):
    pages: list[PageData]
    records: list[Record]
    export_columns: list[ExportColumn] | None = None


class TableRequest(BaseModel):
    pages: list[PageData]
    records: list[Record]
    columns: list[ExportColumn] | None = None
    overrides: dict[str, dict[str, str]] = {}
