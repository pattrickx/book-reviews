"""Fake em memória compatível com as operações PostgREST usadas pela API."""
from copy import deepcopy
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from postgrest.exceptions import APIError


@dataclass
class _Response:
    data: list[dict]
    count: int | None = None


class MemoryTable:
    """Tabela em memória; cada chamada de operação inicia um builder independente.

    Para simular falha antes de qualquer escrita, sobrescreva ``_before_write``.
    """

    def __init__(self, rows: list[dict] | None = None):
        self.rows = deepcopy(rows) if rows is not None else []

    def _builder(self, operation: str, payload: Any = None):
        return _Builder(self, operation, payload)

    def select(self, columns: str = "*", *, count: str | None = None, **kwargs):
        return self._builder("select", (columns, count))

    def insert(self, payload: dict | list[dict]):
        return self._builder("insert", payload)

    def update(self, payload: dict):
        return self._builder("update", payload)

    def upsert(self, payload: dict | list[dict], *, on_conflict: str | None = None, **kwargs):
        return self._builder("upsert", (payload, on_conflict))

    def delete(self):
        return self._builder("delete")

    def _before_write(self, operation: str, payload: dict) -> None:
        """Hook de injeção de falhas; executar antes de alterar ``rows``."""


class _Builder:
    def __init__(self, table: MemoryTable, operation: str, payload: Any = None):
        self.table = table
        self.operation = operation
        self.payload = payload
        self.filters: list[tuple[str, str, Any]] = []
        self.orders: list[tuple[str, bool]] = []
        self.bounds: tuple[int, int] | None = None

    def eq(self, column: str, value: Any):
        self.filters.append(("eq", column, value))
        return self

    def in_(self, column: str, values):
        self.filters.append(("in", column, tuple(values)))
        return self

    def is_(self, column: str, value: str):
        self.filters.append(("is", column, None if value == "null" else value))
        return self

    def order(self, column: str, *, desc: bool = False, **kwargs):
        self.orders.append((column, desc))
        return self

    def range(self, start: int, end: int):
        self.bounds = (start, end)
        return self

    def _matches(self, row: dict) -> bool:
        return all((row.get(column) == value if op in ("eq", "is") else row.get(column) in value)
                   for op, column, value in self.filters)

    @staticmethod
    def _snapshot(rows):
        return deepcopy(rows)

    def _ensure_defaults(self, row: dict) -> dict:
        result = deepcopy(row)
        result.setdefault("id", str(uuid4()))
        result.setdefault("created_at", datetime.now(timezone.utc).isoformat())
        # Books rows are identified by their ASIN; pending is the schema default.
        if "asin" in result and not any(k in result for k in ("slug", "review_body", "review_title")):
            result.setdefault("extraction_status", "pending")
        return result

    def execute(self):
        matched = [row for row in self.table.rows if self._matches(row)]
        if self.operation == "select":
            columns, count_mode = self.payload
            total = len(matched) if count_mode == "exact" else None
            ordered = list(matched)
            # Stable sorts applied from least to most significant; first .order wins.
            for column, desc in reversed(self.orders):
                ordered.sort(key=lambda row: (row.get(column) is None, row.get(column)), reverse=desc)
            if self.bounds is not None:
                start, end = self.bounds
                ordered = ordered[start:end + 1]
            if columns != "*":
                names = [name.strip() for name in columns.split(",")]
                ordered = [{name: row[name] for name in names if name in row} for row in ordered]
            return _Response(self._snapshot(ordered), total)

        payloads = self.payload if isinstance(self.payload, list) else [self.payload]
        if self.operation == "insert":
            inserted = []
            for payload in payloads:
                if "slug" in payload and any(row.get("slug") == payload["slug"] for row in self.table.rows):
                    raise APIError({"code": "23505", "message": "duplicate key", "details": "Key (slug) already exists.", "hint": None, "constraint": "reviews_slug_key"})
                self.table._before_write("insert", deepcopy(payload))
                row = self._ensure_defaults(payload)
                self.table.rows.append(row)
                inserted.append(row)
            return _Response(self._snapshot(inserted))

        if self.operation == "update":
            changed = []
            for row in matched:
                self.table._before_write("update", deepcopy(self.payload))
                row.update(deepcopy(self.payload))
                changed.append(row)
            return _Response(self._snapshot(changed))

        if self.operation == "upsert":
            payload, conflict = self.payload
            payloads = payload if isinstance(payload, list) else [payload]
            written = []
            for item in payloads:
                self.table._before_write("upsert", deepcopy(item))
                existing = next((row for row in self.table.rows
                                 if conflict and row.get(conflict) == item.get(conflict)), None)
                if existing is None:
                    existing = self._ensure_defaults(item)
                    self.table.rows.append(existing)
                else:
                    existing.update(deepcopy(item))
                written.append(existing)
            return _Response(self._snapshot(written))

        if self.operation == "delete":
            for row in matched:
                self.table._before_write("delete", {})
            removed_ids = {id(row) for row in matched}
            self.table.rows[:] = [row for row in self.table.rows if id(row) not in removed_ids]
            return _Response(self._snapshot(matched))
        raise ValueError(f"Operação desconhecida: {self.operation}")
