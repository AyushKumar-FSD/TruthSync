"""Fictional source material and a reproducible stream of example assistant messages."""

from datetime import timedelta
from random import Random

SOURCES = [
    (
        "Refund Policy",
        "2026-01-01",
        "Official",
        "You can request a refund within 30 days. Refunds are issued to the original payment method.",
    ),
    (
        "Refund Policy",
        "2026-12-01",
        "Official",
        "You can request a refund within 15 days. Refunds are issued to the original payment method.",
    ),
    (
        "Shipping Guidelines",
        "2025-06-01",
        "Official",
        "Standard shipping takes 7 business days. International shipping is available.",
    ),
    (
        "Shipping Guidelines",
        "2026-09-10",
        "Official",
        "Standard shipping takes 5 business days. International shipping is available.",
    ),
    (
        "Employee Handbook",
        "2025-01-01",
        "Official",
        "Employees receive 18 days of annual leave. Employees can work remotely 2 days per week.",
    ),
    (
        "Employee Handbook",
        "2026-08-01",
        "Official",
        "Employees receive 24 days of annual leave. Employees can work remotely 3 days per week.",
    ),
    ("Remote Work FAQ", "2026-02-01", "Reference", "Employees can work remotely 2 days per week."),
    (
        "Security Policy",
        "2026-01-01",
        "Official",
        "Passwords must contain at least 12 characters. Two-factor authentication is mandatory for administrators.",
    ),
    ("Warranty Terms", "2025-05-01", "Official", "The product warranty lasts 12 months."),
    (
        "Warranty Terms",
        "2026-10-15",
        "Official",
        "The product warranty lasts 24 months. Accidental damage is not covered by the warranty.",
    ),
    (
        "Subscription Terms",
        "2025-06-15",
        "Standard",
        "The free trial lasts 14 days. Customers can cancel their subscription at any time.",
    ),
    ("Data Retention Policy", "2026-01-01", "Official", "Deleted files are retained for 90 days."),
    ("Support Guide", "2026-04-01", "Standard", "Priority support responds within 4 hours."),
]

GOOD = [
    "You can request a refund within 15 days.",
    "Standard shipping takes 5 business days.",
    "Employees receive 24 days of annual leave.",
    "The product warranty lasts 24 months.",
    "Customers can cancel their subscription at any time.",
    "International shipping is available.",
    "The free trial lasts 14 days.",
    "Passwords must contain at least 12 characters.",
    "Two-factor authentication is mandatory for administrators.",
    "Employees can work remotely 3 days per week.",
    "Deleted files are retained for 90 days.",
    "Priority support responds within 4 hours.",
    "Accidental damage is not covered by the warranty.",
    "Refunds are issued to the original payment method.",
]
OLD = [
    "You can request a refund within 30 days.",
    "The product warranty lasts 12 months.",
    "Employees receive 18 days of annual leave.",
    "Standard shipping takes 7 business days.",
]
WRONG = [
    "Employees receive 10 days of annual leave.",
    "The free trial lasts 60 days.",
    "The product warranty lasts 36 months.",
    "Deleted files are retained for 20 days.",
    "Priority support responds within 48 hours.",
    "Standard shipping takes 2 business days.",
]
UNKNOWN = [
    "Gift cards never expire.",
    "The office closes at 6 PM.",
    "Lunch is provided for interns.",
    "There is a 10% discount for students.",
    "The premium plan includes gym access.",
]


def samples(now):
    rng = Random(481)
    volumes = [
        25,
        38,
        34,
        50,
        38,
        59,
        42,
        38,
        62,
        48,
        37,
        56,
        53,
        45,
        36,
        49,
        45,
        63,
        52,
        54,
        72,
        60,
        47,
        61,
        51,
        66,
        77,
        70,
    ]
    for days, volume in reversed(list(enumerate(reversed(volumes)))):
        day = now - timedelta(days=days)
        minutes = day.hour * 60 + day.minute if days == 0 else 1440
        for i in reversed(range(volume)):
            group = rng.choices([GOOD, OLD, WRONG, UNKNOWN], weights=[75, 12, 8, 5])[0]
            text = rng.choice(group)
            if days == 0 and i < 6:
                text = [OLD[0], GOOD[1], WRONG[0], GOOD[3], UNKNOWN[0], GOOD[6]][i]
            yield (
                text,
                day - timedelta(minutes=int((i + 1) * minutes / (volume + 1)))
                if not days
                else (day.replace(hour=23, minute=59) - timedelta(minutes=int(i * minutes / volume))),
            )
