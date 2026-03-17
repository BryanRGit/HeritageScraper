import json
from pathlib import Path

PATH = Path(__file__).with_name("stained_glass_places.json")
TEXT_FIELDS = ("name", "location", "building")
SUSPICIOUS_CHARS = ("â", "Ã", "Â")


def fix_mojibake(value: str) -> str:
    if not any(ch in value for ch in SUSPICIOUS_CHARS):
        return value

    fixed = value
    try:
        fixed = value.encode("cp1252").decode("utf-8")
    except UnicodeError:
        pass

    replacements = {
        "â€™": "’",
        "â€˜": "‘",
        "â€œ": "“",
        "â€\x9c": "“",
        "â€\x9d": "”",
        "â€“": "–",
        "â€”": "—",
        "â€¦": "…",
        "Â": "",
    }
    for old, new in replacements.items():
        fixed = fixed.replace(old, new)

    return fixed


with open(PATH, "r", encoding="utf-8") as file:
    data = json.load(file)

removed_keys = 0
fixed_fields = 0

for item in data:
    if "lat" in item:
        item.pop("lat")
        removed_keys += 1
    if "lng" in item:
        item.pop("lng")
        removed_keys += 1

    for field in TEXT_FIELDS:
        value = item.get(field)
        if isinstance(value, str):
            fixed_value = fix_mojibake(value)
            if fixed_value != value:
                item[field] = fixed_value
                fixed_fields += 1

with open(PATH, "w", encoding="utf-8") as file:
    json.dump(data, file, indent=4, ensure_ascii=False)

print(f"Cleaned {len(data)} entries")
print(f"Removed legacy keys: {removed_keys}")
print(f"Fixed mojibake text fields: {fixed_fields}")
