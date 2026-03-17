"""
Batch extract data from all Clare Heritage stained glass place URLs.

Reads URLs from stained_glass_places.json, scrapes each page,
saves per-place JSON to data/{slug}.json, and writes data/index.json.
Already-extracted files are skipped; re-run at any time to resume.
"""

import json
import re
import time
from datetime import datetime, timezone
from difflib import SequenceMatcher
from pathlib import Path
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

INPUT_JSON = "stained_glass_places.json"
OUTPUT_DIR = Path("data")
INDEX_JSON = OUTPUT_DIR / "index.json"
REQUEST_DELAY = 1.2  # seconds between requests (be polite)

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

STOPWORDS = {"of", "the", "and", "window", "windows", "pair"}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def normalize_text(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def normalize_for_match(value: str) -> str:
    value = re.sub(r"\[[^\]]+\]", "", value)
    value = value.lower()
    value = re.sub(r"[^a-z0-9\s]", " ", value)
    return normalize_text(value)


def tokenize(value: str) -> set:
    return {token for token in re.findall(r"[a-z0-9]+", value) if token not in STOPWORDS}


def url_to_slug(url: str) -> str:
    return url.rstrip("/").split("/")[-1]


# ---------------------------------------------------------------------------
# Extraction
# ---------------------------------------------------------------------------

def extract_metadata(lines: list, labels: list) -> dict:
    metadata = {}
    for index, line in enumerate(lines):
        if line == "Building Description":
            break
        if line in labels and index + 1 < len(lines):
            metadata[line] = normalize_text(lines[index + 1])
    return metadata


def extract_sections(article) -> dict:
    sections = {}
    for heading in article.find_all("h2"):
        title = normalize_text(heading.get_text(" ", strip=True))
        if not title:
            continue
        parts = []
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


def extract_window_titles(stained_glass_parts: list) -> list:
    section_text = " ".join(stained_glass_parts)
    raw_titles = re.findall(r"Window Title\s*(.*?)\s*Artist", section_text, flags=re.IGNORECASE)
    titles = []
    seen = set()
    for raw in raw_titles:
        title = normalize_text(raw)
        if title and title not in seen:
            seen.add(title)
            titles.append(title)
    return titles


def extract_gallery_images(article, source_url: str) -> list:
    gallery_images = []
    seen_urls = set()
    for image in article.select(".gallery img[title]"):
        image_title = normalize_text(image.get("title", ""))
        thumbnail_url = image.get("src", "")
        anchor = image.find_parent("a")
        full_url = anchor.get("href", "") if anchor else thumbnail_url
        if not image_title or not full_url:
            continue
        full_url = urljoin(source_url, full_url)
        thumbnail_url = urljoin(source_url, thumbnail_url) if thumbnail_url else full_url
        if full_url in seen_urls:
            continue
        seen_urls.add(full_url)
        gallery_images.append({"title": image_title, "url": full_url, "thumbnailUrl": thumbnail_url})
    return gallery_images


def score_title_match(window_title: str, image_title: str) -> float:
    window_norm = normalize_for_match(window_title)
    image_norm = normalize_for_match(image_title)
    if not window_norm or not image_norm:
        return 0.0
    ratio = SequenceMatcher(None, window_norm, image_norm).ratio()
    window_tokens = tokenize(window_norm)
    image_tokens = tokenize(image_norm)
    overlap = len(window_tokens & image_tokens) / len(window_tokens) if window_tokens else 0.0
    contains_bonus = 1.0 if window_norm in image_norm or image_norm in window_norm else 0.0
    return (0.55 * overlap) + (0.35 * ratio) + (0.10 * contains_bonus)


def match_window_images(window_titles: list, gallery_images: list) -> list:
    windows = []
    for title in window_titles:
        scored = sorted(
            ((img, score_title_match(title, img["title"])) for img in gallery_images),
            key=lambda item: item[1],
            reverse=True,
        )
        matched = []
        if scored and scored[0][1] >= 0.30:
            matched.append(scored[0][0])
            allow_second = " and " in title.lower() or "&" in title or "pair" in title.lower()
            if allow_second and len(scored) > 1 and scored[1][1] >= scored[0][1] * 0.85:
                if scored[1][0] not in matched:
                    matched.append(scored[1][0])
        windows.append({"title": title, "images": matched})
    return windows


def parse_gps(gps_value) -> dict | None:
    if not gps_value:
        return None
    m = re.search(r"([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)", gps_value)
    if not m:
        return None
    return {"latitude": float(m.group(1)), "longitude": float(m.group(2))}


def scrape_place(source_url: str) -> dict:
    response = requests.get(source_url, timeout=30, headers=HEADERS)
    response.raise_for_status()
    soup = BeautifulSoup(response.text, "html.parser")
    article = soup.select_one("article#content")
    if article is None:
        raise RuntimeError("Could not find article#content on page")

    title_tag = article.find("h1")
    title = normalize_text(title_tag.get_text(" ", strip=True)) if title_tag else url_to_slug(source_url)

    lines = [normalize_text(ln) for ln in article.get_text("\n", strip=True).splitlines() if normalize_text(ln)]
    metadata = extract_metadata(lines, METADATA_LABELS)
    sections = extract_sections(article)
    window_titles = extract_window_titles(sections.get("Stained Glass Windows", []))
    gallery_images = extract_gallery_images(article, source_url)
    windows = match_window_images(window_titles, gallery_images)

    # Try to get a first gallery image as a cover even when no windows matched
    cover_image = None
    for win in windows:
        if win["images"]:
            cover_image = win["images"][0]
            break
    if cover_image is None and gallery_images:
        cover_image = gallery_images[0]

    return {
        "sourceUrl": source_url,
        "slug": url_to_slug(source_url),
        "title": title,
        "metadata": metadata,
        "gps": parse_gps(metadata.get("GPS Coordinates")),
        "stainedGlassWindowTitles": window_titles,
        "stainedGlassWindows": windows,
        "galleryImages": gallery_images,
        "coverImage": cover_image,
        "sections": sections,
        "updatedAt": datetime.now(timezone.utc).isoformat(),
    }


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def extract_artists(sections: dict) -> list:
    """Extract unique artist names from Stained Glass Windows section."""
    artists = set()
    parts = sections.get("Stained Glass Windows", [])
    if not parts:
        return []

    full_text = " ".join(parts)
    artist_matches = re.findall(r"Artist\s+([^.]+?)(?:\s*(?:Date|Window|Location|Ordered|Donor|Archive|Reverse|From:|\d{4}|Window Number|$))", full_text, flags=re.IGNORECASE)
    for match in artist_matches:
        artist = normalize_text(match).strip()
        if artist and len(artist) > 2:
            artists.add(artist)

    return sorted(list(artists))


def build_index_entry(place_meta: dict, data: dict) -> dict:
    windows = data.get("stainedGlassWindows", [])
    image_count = sum(len(w.get("images", [])) for w in windows)
    gallery_image_count = len(data.get("galleryImages", []) or [])
    artists = extract_artists(data.get("sections", {}))
    return {
        "slug": data["slug"],
        "title": data["title"],
        "url": place_meta.get("url", data["sourceUrl"]),
        "location": place_meta.get("location", ""),
        "eircode": place_meta.get("eircode", ""),
        "latitude": place_meta.get("latitude"),
        "longitude": place_meta.get("longitude"),
        "windowCount": len(windows),
        "imageCount": image_count,
        "galleryImageCount": gallery_image_count,
        "artists": artists,
        "coverImage": data.get("coverImage"),
    }


def main() -> None:
    OUTPUT_DIR.mkdir(exist_ok=True)

    with open(INPUT_JSON, encoding="utf-8") as f:
        places = json.load(f)

    print(f"Loaded {len(places)} places from {INPUT_JSON}")

    index = []
    failed = []

    for i, place in enumerate(places, start=1):
        url = place["url"]
        slug = url_to_slug(url)
        output_path = OUTPUT_DIR / f"{slug}.json"

        if output_path.exists():
            print(f"[{i}/{len(places)}] SKIP (exists): {slug}")
            try:
                with open(output_path, encoding="utf-8") as f:
                    existing = json.load(f)
                index.append(build_index_entry(place, existing))
            except Exception as e:
                print(f"  Warning reading existing file: {e}")
            continue

        try:
            print(f"[{i}/{len(places)}] Scraping: {slug} ...", end=" ", flush=True)
            data = scrape_place(url)
            with open(output_path, "w", encoding="utf-8") as f:
                json.dump(data, f, indent=2, ensure_ascii=False)
            windows = data["stainedGlassWindows"]
            imgs = sum(len(w.get("images", [])) for w in windows)
            print(f"{len(windows)} windows, {imgs} images")
            index.append(build_index_entry(place, data))
        except Exception as e:
            print(f"ERROR: {e}")
            failed.append({"url": url, "slug": slug, "error": str(e)})
            index.append({
                "slug": slug,
                "title": place.get("name", slug),
                "url": url,
                "location": place.get("location", ""),
                "eircode": place.get("eircode", ""),
                "latitude": place.get("latitude"),
                "longitude": place.get("longitude"),
                "windowCount": 0,
                "imageCount": 0,
                "galleryImageCount": 0,
                "artists": [],
                "coverImage": None,
                "error": str(e),
            })

        time.sleep(REQUEST_DELAY)

    with open(INDEX_JSON, "w", encoding="utf-8") as f:
        json.dump(index, f, indent=2, ensure_ascii=False)

    print(f"\nDone. {len(places) - len(failed)} succeeded, {len(failed)} failed.")
    print(f"Index → {INDEX_JSON}")

    if failed:
        print("\nFailed:")
        for item in failed:
            print(f"  {item['slug']}: {item['error']}")


if __name__ == "__main__":
    main()
