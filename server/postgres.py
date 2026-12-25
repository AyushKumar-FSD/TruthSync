"""PostgreSQL workspace. Keep a common set of queries with the SQLite demo."""

import psycopg
from psycopg.rows import dict_row


class Row(dict):
    def __getitem__(self, key):
        return next(iter(self.values())) if key == 0 else super().__getitem__(key)


def rows(cursor):
    make = dict_row(cursor)
    return lambda values: Row(make(values))


class Postgres:
    def __init__(self, url):
        self.db = psycopg.connect(url, autocommit=True, row_factory=rows, connect_timeout=8)

    def execute(self, query, args=()):
        if query == "BEGIN IMMEDIATE":
            self.db.execute("BEGIN")
            return self.db.execute("SELECT pg_advisory_xact_lock(78063321)")
        if query.startswith("PRAGMA"):
            return
        query = query.replace("instr(", "strpos(")
        if args:
            return self.db.execute(query.replace("?", "%s"), args)
        return self.db.execute(query)

    def executescript(self, schema):
        self.db.execute(schema.replace("id INTEGER PRIMARY KEY", "id SERIAL PRIMARY KEY"))

    def __enter__(self):
        return self

    def __exit__(self, exc, *_):
        self.db.execute("ROLLBACK" if exc else "COMMIT")

    def close(self):
        self.db.close()
