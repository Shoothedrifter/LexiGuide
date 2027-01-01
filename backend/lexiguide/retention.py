"""UTC millisecond retention, inclusive through the last permitted instant."""
import time

DAY_MS = 86_400_000


def now_ms():
    return int(time.time() * 1000)


def is_expired(updated_ms, now_ms, days):
    if type(days) is not int or days < 0:
        raise ValueError("days")
    return days > 0 and now_ms - updated_ms > days * DAY_MS
