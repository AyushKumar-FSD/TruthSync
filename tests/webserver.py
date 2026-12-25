"""Freeze the wall clock only for repeatable browser tests."""

from datetime import datetime, timezone
from server import store
from server.app import app as app


def fixture_now():
    return datetime(2026, 12, 24, 16, 0, tzinfo=timezone.utc)


store.now = fixture_now
