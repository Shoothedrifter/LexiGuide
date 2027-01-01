"""Compatibility projection for historical attempts. New work must use practice_versions()."""
from .pack_catalog import CATALOG, ReadingLesson, resolve_pack

LESSONS: dict[str, ReadingLesson] = {
    version: resolve_pack(version).lesson()
    for version, pack in CATALOG.packs.items()
    if pack.pool == "practice" and pack.review_status != "draft"
}
CITY = LESSONS["reading-01.v1"]
SEED_SHELF = LESSONS["seed-shelf.v1"]
