"""Data preparation is independent of TruthSync's predictions."""

import hashlib
from pathlib import Path
from urllib.request import urlopen

URL = "https://huggingface.co/datasets/nyu-mll/multi_nli/resolve/da70db2af9d09693783c3320c4249840212ee221/data/validation_mismatched-00000-of-00001.parquet"
SHA = "6b0e1231cebedd255000a7d1732af37ad0500902239db625e231ed77c0c8f2f8"


def independent():
    import duckdb

    path = Path(__file__).resolve().parents[1] / "test-results/mnli.parquet"
    path.parent.mkdir(exist_ok=True)
    if not path.exists():
        with urlopen(URL, timeout=90) as stream:
            data = stream.read()
        if hashlib.sha256(data).hexdigest() != SHA:
            raise ValueError("MultiNLI file checksum mismatch")
        path.write_bytes(data)
    if hashlib.sha256(path.read_bytes()).hexdigest() != SHA:
        raise ValueError("MultiNLI file checksum mismatch")
    samples = (
        duckdb.connect()
        .execute(
            """
    SELECT pairID,genre,premise,hypothesis,label FROM read_parquet(?)
    WHERE label in (0,1,2) QUALIFY row_number() over(partition by genre order by md5(pairID))<=100
    ORDER BY genre,pairID""",
            [str(path)],
        )
        .fetchall()
    )
    assert len(samples) == 500
    for key, genre, premise, hypothesis, label in samples:
        yield (
            dict(
                text=hypothesis,
                genre=genre,
                key=key,
                label=["verified", "unsupported", "contradiction"][label],
                date="2026-01-01",
            ),
            [
                dict(
                    title=key,
                    id=1,
                    version=1,
                    body=premise,
                    authority="Official",
                    effective="2025-01-01",
                    expires=None,
                )
            ],
        )


POLICIES = [
    (
        "Rail",
        "Passengers may reserve seats up to {} days before departure.",
        "Seat reservations open {} days before departure.",
        60,
        45,
        90,
        "Bikes travel free.",
    ),
    (
        "Education",
        "Students may borrow a laptop for {} hours.",
        "The laptop loan period is {} hours.",
        48,
        72,
        36,
        "Students receive free headphones.",
    ),
    (
        "E-commerce",
        "Express returns must be initiated within {} days.",
        "The express return window lasts {} days.",
        21,
        10,
        25,
        "Return labels are prepaid.",
    ),
    (
        "Facilities",
        "Visitors must register {} hours before arrival.",
        "Visitor registration is required {} hours in advance.",
        48,
        24,
        12,
        "Visitors need a sponsor.",
    ),
    (
        "Software",
        "Projects include {} GB of storage.",
        "Each project has {} GB of storage.",
        15,
        30,
        100,
        "There is a limit of ten projects.",
    ),
    (
        "Hospitality",
        "Guests must cancel {} hours before check-in.",
        "The cancellation deadline is {} hours before check-in.",
        36,
        24,
        72,
        "Breakfast is included.",
    ),
    (
        "Operations",
        "Equipment inspections occur every {} months.",
        "Equipment is inspected every {} months.",
        6,
        3,
        9,
        "Only senior staff may perform inspections.",
    ),
    (
        "Membership",
        "Members can invite {} guests per month.",
        "The monthly guest allowance is {}.",
        5,
        8,
        6,
        "Guest invitations roll over.",
    ),
    (
        "Logistics",
        "Parcels stay at collection points for {} days.",
        "Parcels must be collected within {} days.",
        7,
        5,
        12,
        "Collection points open on Sundays.",
    ),
    (
        "Events",
        "Each ticket includes {} meal vouchers.",
        "Ticket holders get {} meal vouchers.",
        3,
        1,
        2,
        "Children get free admission.",
    ),
]


def challenge():
    rows = []
    sources = []
    for title, rule, paraphrase, old, new, wrong, unknown in POLICIES:
        for value, day in ((old, "2026-01-01"), (new, "2026-07-01")):
            sources.append((title, day, "Official", rule.format(value)))
        for when, label, claim, v in [
            ("2026-06-30", "verified", paraphrase.format(old), 1),
            ("2026-07-01", "verified", paraphrase.format(new), 2),
            ("2026-07-01", "outdated", paraphrase.format(old), 2),
            ("2026-09-01", "outdated", rule.format(old), 2),
            ("2026-11-01", "contradiction", rule.format(wrong), 2),
            ("2026-06-30", "contradiction", paraphrase.format(new), 1),
            ("2026-12-01", "unsupported", unknown, None),
            ("2025-12-31", "unsupported", rule.format(old), None),
        ]:
            rows.append(dict(text=claim, date=when, label=label, genre=title, expected_version=v))
    # Exceptions and overlapping evidence are kept separate from ordinary duration changes.
    sources.extend(
        [
            ("Access", "2026-01-01", "Official", "Members can enter the lounge except on Sundays."),
            ("Parking", "2026-01-01", "Official", "Parking is free for residents."),
            ("Parking FAQ", "2026-01-01", "Official", "Parking is not free for residents."),
            ("Delivery", "2026-01-01", "Official", "Courier delivery takes 4 business days."),
        ]
    )
    for text, label, title in [
        ("Members can enter the lounge on Sundays.", "contradiction", "Access"),
        ("Parking is free for residents.", "unsupported", "Parking"),
        ("Courier delivery takes 4 calendar days.", "unsupported", "Delivery"),
        ("Courier delivery takes 4 working days.", "verified", "Delivery"),
    ]:
        rows.append(
            dict(
                text=text,
                date="2026-09-01",
                label=label,
                genre=title,
                expected_version=None if label == "unsupported" else 1,
            )
        )
    return rows, sources
