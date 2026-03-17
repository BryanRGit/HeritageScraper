import json
import re
from difflib import SequenceMatcher
from datetime import datetime, timezone
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

SOURCE_URL = "https://heritage.clareheritage.org/places/clares-stained-glass/kilrush-st-senans-catholic-church"
OUTPUT_JSON = "kilrush_app_data.json"

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
    )
}

METADATA_LABELS = [
    "Church Name",
    "Address",
    "Eircode",
    "GPS Coordinates",
    "Date Church Built",
    "Parish",
    "Diocese",
    "Religion",
    "Architect",
]

STOPWORDS = {
    "of",
    "the",
    "and",
    "window",
    "windows",
    "pair",
}

SPECIAL_TITLE_HINTS = {
    "St. Senan and St. Timothy": ["st senan", "st timothy"],
    "Abstract, Pair of Windows": ["abstract"],
    "Rose Window of the Joyful Mysteries": ["joyful mysteries"],
    "Burrane Window": ["burrane"],
}


def normalize_text(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def normalize_for_match(value: str) -> str:
    value = re.sub(r"\[[^\]]+\]", "", value)
    value = value.lower()
    value = re.sub(r"[^a-z0-9\s]", " ", value)
    return normalize_text(value)


def tokenize(value: str) -> set[str]:
    return {token for token in re.findall(r"[a-z0-9]+", value) if token not in STOPWORDS}


def extract_metadata(lines: list[str]) -> dict[str, str]:
    metadata = {}
    for index, line in enumerate(lines):
        if line == "Building Description":
            break
        if line in METADATA_LABELS and index + 1 < len(lines):
            metadata[line] = normalize_text(lines[index + 1])
    return metadata


def extract_sections(article: BeautifulSoup) -> dict[str, list[str]]:
    sections: dict[str, list[str]] = {}
    for heading in article.find_all("h2"):
        title = normalize_text(heading.get_text(" ", strip=True))
        if not title:
            continue

        parts: list[str] = []
        for sibling in heading.next_siblings:
            if getattr(sibling, "name", None) == "h2":
                break
            if not getattr(sibling, "get_text", None):
                continue
            text = normalize_text(sibling.get_text(" ", strip=True))
            if text:
                parts.append(text)

        sections[title] = parts
    return sections


def extract_window_titles(stained_glass_parts: list[str]) -> list[str]:
    section_text = " ".join(stained_glass_parts)
    raw_titles = re.findall(r"Window Title\s*(.*?)\s*Artist", section_text, flags=re.IGNORECASE)

    titles: list[str] = []
    seen = set()
    for raw in raw_titles:
        title = normalize_text(raw)
        if title and title not in seen:
            seen.add(title)
            titles.append(title)
    return titles


def extract_gallery_images(article: BeautifulSoup) -> list[dict[str, str]]:
    gallery_images: list[dict[str, str]] = []
    seen_urls: set[str] = set()

    for image in article.select(".gallery img[title]"):
        image_title = normalize_text(image.get("title", ""))
        thumbnail_url = image.get("src", "")
        anchor = image.find_parent("a")
        full_url = anchor.get("href", "") if anchor else thumbnail_url

        if not image_title or not full_url:
            continue

        full_url = urljoin(SOURCE_URL, full_url)
        thumbnail_url = urljoin(SOURCE_URL, thumbnail_url) if thumbnail_url else full_url

        if full_url in seen_urls:
            continue
        seen_urls.add(full_url)

        gallery_images.append(
            {
                "title": image_title,
                "url": full_url,
                "thumbnailUrl": thumbnail_url,
            }
        )

    return gallery_images


def score_title_match(window_title: str, image_title: str) -> float:
    window_normalized = normalize_for_match(window_title)
    image_normalized = normalize_for_match(image_title)
    if not window_normalized or not image_normalized:
        return 0.0

    ratio = SequenceMatcher(None, window_normalized, image_normalized).ratio()
    window_tokens = tokenize(window_normalized)
    image_tokens = tokenize(image_normalized)

    overlap = 0.0
    if window_tokens:
        overlap = len(window_tokens & image_tokens) / len(window_tokens)

    contains_bonus = 1.0 if window_normalized in image_normalized or image_normalized in window_normalized else 0.0
    return (0.55 * overlap) + (0.35 * ratio) + (0.10 * contains_bonus)


def apply_special_hints(title: str, gallery_images: list[dict[str, str]]) -> list[dict[str, str]]:
    for key, hints in SPECIAL_TITLE_HINTS.items():
        if key in title:
            matches: list[dict[str, str]] = []
            for hint in hints:
                for image in gallery_images:
                    if hint in image["title"].lower() and image not in matches:
                        matches.append(image)
                        break
            if matches:
                return matches
    return []


def match_window_images(
    window_titles: list[str], gallery_images: list[dict[str, str]]
) -> list[dict[str, object]]:
    windows: list[dict[str, object]] = []

    for title in window_titles:
        hinted = apply_special_hints(title, gallery_images)
        if hinted:
            windows.append({"title": title, "images": hinted})
            continue

        scored = []
        for image in gallery_images:
            score = score_title_match(title, image["title"])
            scored.append((image, score))

        scored.sort(key=lambda item: item[1], reverse=True)

        matched_images: list[dict[str, str]] = []
        if scored and scored[0][1] >= 0.30:
            matched_images.append(scored[0][0])

            allow_second = " and " in title.lower() or "&" in title or "pair" in title.lower()
            if allow_second and len(scored) > 1 and scored[1][1] >= (scored[0][1] * 0.85):
                if scored[1][0] not in matched_images:
                    matched_images.append(scored[1][0])

        windows.append({"title": title, "images": matched_images})

    return windows


def parse_gps(gps_value: str | None) -> dict[str, float] | None:
    if not gps_value:
        return None
    match = re.search(r"([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)", gps_value)
    if not match:
        return None
    return {
        "latitude": float(match.group(1)),
        "longitude": float(match.group(2)),
    }


def main() -> None:
    response = requests.get(SOURCE_URL, timeout=25, headers=HEADERS)
    response.raise_for_status()

    soup = BeautifulSoup(response.text, "html.parser")
    article = soup.select_one("article#content")
    if article is None:
        raise RuntimeError("Could not find article content on source page.")

    title_tag = article.find("h1")
    title = normalize_text(title_tag.get_text(" ", strip=True)) if title_tag else "Kilrush, St Senan’s Catholic Church"

    article_text = article.get_text("\n", strip=True)
    lines = [normalize_text(line) for line in article_text.splitlines() if normalize_text(line)]

    metadata = extract_metadata(lines)
    sections = extract_sections(article)
    stained_glass_titles = extract_window_titles(sections.get("Stained Glass Windows", []))
    gallery_images = extract_gallery_images(article)
    stained_glass_windows = match_window_images(stained_glass_titles, gallery_images)

    output = {
        "sourceUrl": SOURCE_URL,
        "title": title,
        "metadata": metadata,
        "gps": parse_gps(metadata.get("GPS Coordinates")),
        "stainedGlassWindowTitles": stained_glass_titles,
        "stainedGlassWindows": stained_glass_windows,
        "sections": sections,
        "updatedAt": datetime.now(timezone.utc).isoformat(),
    }

    with open(OUTPUT_JSON, "w", encoding="utf-8") as file:
        json.dump(output, file, indent=2, ensure_ascii=False)

    print(f"Saved {OUTPUT_JSON}")
    print(f"Title: {output['title']}")
    print(f"Sections: {len(sections)}")
    print(f"Window titles: {len(stained_glass_titles)}")
    print(f"Gallery images: {len(gallery_images)}")


if __name__ == "__main__":
    main()
