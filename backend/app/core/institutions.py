from typing import Optional, Dict, List

CANONICAL_INSTITUTIONS: List[Dict[str, object]] = [
    {
        "id": 1,
        "name": "Faculty of Engineering and Technology",
        "short_code": "FET",
        "campus_code": "SRM-FET-01",
        "address": "SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
    },
    {
        "id": 2,
        "name": "FLABS",
        "short_code": "FLABS",
        "campus_code": "SRM-FLABS-02",
        "address": "SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
    },
    {
        "id": 3,
        "name": "Faculty of Management",
        "short_code": "FOM",
        "campus_code": "SRM-FOM-03",
        "address": "SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
    },
    {
        "id": 4,
        "name": "College of Physiotherapy",
        "short_code": "CPT",
        "campus_code": "SRM-CPT-04",
        "address": "SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
    },
    {
        "id": 5,
        "name": "College of Occupational Therapy",
        "short_code": "COT",
        "campus_code": "SRM-COT-05",
        "address": "SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
    },
    {
        "id": 6,
        "name": "Allied Health Sciences",
        "short_code": "AHS",
        "campus_code": "SRM-AHS-06",
        "address": "SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
    },
    {
        "id": 7,
        "name": "Institute of Hotel Management",
        "short_code": "IHM",
        "campus_code": "SRM-IHM-07",
        "address": "SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
    },
    {
        "id": 8,
        "name": "TSRMMCHRC",
        "short_code": "TSRMMCHRC",
        "campus_code": "TSRMMCHRC-08",
        "address": "SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
    },
    {
        "id": 9,
        "name": "TSRMMCHRC - Allied Health Sciences",
        "short_code": "TSRM-AHS",
        "campus_code": "TSRM-AHS-09",
        "address": "SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
    },
    {
        "id": 10,
        "name": "SRM TRP Engineering College",
        "short_code": "SRMTRP",
        "campus_code": "SRM-TRP-10",
        "address": "SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
    },
    {
        "id": 11,
        "name": "SRM Trichy Arts and Science College",
        "short_code": "SRMTASC",
        "campus_code": "SRM-TASC-11",
        "address": "SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
    },
    {
        "id": 12,
        "name": "SRM Trichy College of Nursing",
        "short_code": "SRMCON",
        "campus_code": "SRM-CON-12",
        "address": "SRM Nagar, Irungalur, Tiruchirappalli, Tamil Nadu 621105",
    },
]

DEFAULT_INSTITUTION_NAME = "Faculty of Engineering and Technology"

_ID_TO_NAME: Dict[int, str] = {int(item["id"]): str(item["name"]) for item in CANONICAL_INSTITUTIONS}
_LOWER_TO_CANONICAL: Dict[str, str] = {str(item["name"]).lower(): str(item["name"]) for item in CANONICAL_INSTITUTIONS}


def normalize_institution_name(
    raw: Optional[str],
    default: str = DEFAULT_INSTITUTION_NAME,
) -> str:
    val = (raw or "").strip()
    if not val:
        return default
    low = " ".join(val.lower().split())
    if low in _LOWER_TO_CANONICAL:
        return _LOWER_TO_CANONICAL[low]
    if "tsrmmchrc" in low or "mchrc" in low or "medical college" in low:
        return "TSRMMCHRC - Allied Health Sciences" if "allied" in low or "ahs" in low else "TSRMMCHRC"
    if "trp" in low or "easwari" in low or low == "institution c":
        return "SRM TRP Engineering College"
    if "arts and science" in low or "tasc" in low:
        return "SRM Trichy Arts and Science College"
    if "nursing" in low or "srmcon" in low:
        return "SRM Trichy College of Nursing"
    if "occupational" in low or low == "cot":
        return "College of Occupational Therapy"
    if "physiotherapy" in low or low == "cpt":
        return "College of Physiotherapy"
    if "hotel management" in low or low == "ihm":
        return "Institute of Hotel Management"
    if "allied health" in low or low == "ahs":
        return "Allied Health Sciences"
    if "management" in low or low == "fom":
        return "Faculty of Management"
    if "flabs" in low or "liberal arts" in low:
        return "FLABS"
    if (
        "engineering and technology" in low
        or low in ("fet", "srmist", "srmtrichy", "institution a", "institution b")
        or "science and technology" in low
        or "engineering" in low
    ):
        return "Faculty of Engineering and Technology"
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
