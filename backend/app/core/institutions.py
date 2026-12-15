from typing import Optional, Dict, List

CANONICAL_INSTITUTIONS: List[Dict[str, object]] = [
    {
        "id": 1,
        "name": "SRM Institute of Science and Technology",
        "short_code": "SRMIST",
        "campus_code": "SRM-IST-01",
        "address": "SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
    },
    {
        "id": 2,
        "name": "SRM TRP Engineering College",
        "short_code": "SRMTRP",
        "campus_code": "SRM-TRP-01",
        "address": "SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
    },
    {
        "id": 3,
        "name": "TSRMMCHRC",
        "short_code": "TSRMMCHRC",
        "campus_code": "TSRMMCHRC-01",
        "address": "SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
    },
]

DEFAULT_INSTITUTION_NAME = "SRM Institute of Science and Technology"

_ID_TO_NAME: Dict[int, str] = {int(item["id"]): str(item["name"]) for item in CANONICAL_INSTITUTIONS}


def normalize_institution_name(
    raw: Optional[str],
    default: str = DEFAULT_INSTITUTION_NAME,
) -> str:
    val = (raw or "").strip()
    if not val:
        return default
    low = val.lower()
    if low in ("institution b", "institution a", "srm group of institutions trichy", "srmtrichy", "srmist") or (
        "science and technology" in low
    ):
        return "SRM Institute of Science and Technology"
    if low in ("institution c", "easwari engineering college", "srm trp engineering college", "srmtrp", "eec") or (
        "trp" in low or "easwari" in low or "engineering" in low
    ):
        return "SRM TRP Engineering College"
    if low in ("institution d", "tsrmmchrc", "mchrc") or "tsrmmchrc" in low or "medical" in low:
        return "TSRMMCHRC"
    return default


def resolve_institution_id(raw: Optional[str], default_id: int = 1) -> int:
    if not raw or not raw.strip():
        return default_id
    canonical = normalize_institution_name(raw, default=_ID_TO_NAME.get(default_id, DEFAULT_INSTITUTION_NAME))
    for item in CANONICAL_INSTITUTIONS:
        if item["name"] == canonical:
            return int(item["id"])
    return default_id


def get_institution_name_by_id(inst_id: Optional[int], default: str = DEFAULT_INSTITUTION_NAME) -> str:
    if inst_id is None:
        return default
    return _ID_TO_NAME.get(int(inst_id), default)
