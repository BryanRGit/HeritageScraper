import json
import re
import time
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup
from geopy.geocoders import ArcGIS

CATEGORY_URL = "https://heritage.clareheritage.org/category/places/clares-stained-glass"
PLACES_JSON_PATH = "stained_glass_places.json"
REQUEST_TIMEOUT = 20
REQUEST_DELAY_SECONDS = 0.35
GEOCODE_DELAY_SECONDS = 0.35

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
}

EXCLUDED_PLACE_SLUGS = {
    "acknowledgements",
    "references-and-further-reading",
    "__trashed",
}

EIRCODE_REGEX = re.compile(r"Eircode\s*([A-Z]\d{2}\s?[A-Z0-9]{4})", re.IGNORECASE)
GPS_REGEX = re.compile(
    r"GPS Coordinates\s*([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)",
    re.IGNORECASE,
)


def normalize_url(url: str) -> str:
    parsed = urlparse(url.strip())
    clean_path = parsed.path.rstrip("/")
    return f"{parsed.scheme}://{parsed.netloc}{clean_path}" if parsed.scheme and parsed.netloc else url.strip().rstrip("/")


def normalize_eircode(eircode: str) -> str:
    compact = re.sub(r"\s+", "", eircode).upper()
    if len(compact) == 7:
        return f"{compact[:3]} {compact[3:]}"
    return eircode.strip().upper()


def is_stained_glass_place_url(url: str) -> bool:
    parsed = urlparse(url)
    path = parsed.path.rstrip("/")

    if not path.startswith("/places/clares-stained-glass/"):
        return False

    slug = path.split("/places/clares-stained-glass/", maxsplit=1)[-1].strip("/")
    return bool(slug) and slug not in EXCLUDED_PLACE_SLUGS


def fetch_soup(session: requests.Session, url: str) -> BeautifulSoup | None:
    try:
        response = session.get(url, timeout=REQUEST_TIMEOUT)
        response.raise_for_status()
        return BeautifulSoup(response.content, "html.parser")
    except Exception as exc:
        print(f"Error fetching {url}: {exc}")
        return None


def extract_place_urls_from_category(session: requests.Session, category_url: str) -> list[str]:
    category_url = normalize_url(category_url)
    queue = [category_url]
    visited_pages = set()
    place_urls = set()

    while queue:
        page_url = normalize_url(queue.pop(0))
        if page_url in visited_pages:
            continue

        visited_pages.add(page_url)
        print(f"Reading category page: {page_url}")
        soup = fetch_soup(session, page_url)
        if soup is None:
            continue

        for anchor in soup.find_all("a", href=True):
            href = normalize_url(urljoin(page_url, anchor["href"]))

            if is_stained_glass_place_url(href):
                place_urls.add(href)

        for anchor in soup.find_all("a", href=True):
            href = normalize_url(urljoin(page_url, anchor["href"]))
            href_path = urlparse(href).path.rstrip("/")
            if (
                href_path.startswith("/category/places/clares-stained-glass/page/")
                and href not in visited_pages
                and href not in queue
            ):
                queue.append(href)

        time.sleep(REQUEST_DELAY_SECONDS)

    return sorted(place_urls)


def extract_eircode_and_page_gps(soup: BeautifulSoup) -> tuple[str | None, tuple[float, float] | None]:
    full_text = " ".join(soup.stripped_strings)

    eircode = None
    eircode_match = EIRCODE_REGEX.search(full_text)
    if eircode_match:
        eircode = normalize_eircode(eircode_match.group(1))

    page_gps = None
    gps_match = GPS_REGEX.search(full_text)
    if gps_match:
        try:
            page_gps = (float(gps_match.group(1)), float(gps_match.group(2)))
        except ValueError:
            page_gps = None

    return eircode, page_gps


def geocode_eircode(geolocator: ArcGIS, eircode: str) -> tuple[float, float] | None:
    try:
        location = geolocator.geocode(f"{eircode}, Ireland")
        if location:
            return location.latitude, location.longitude
    except Exception as exc:
        print(f"  Geocoding error for {eircode}: {exc}")
    return None


def main() -> None:
    with open(PLACES_JSON_PATH, "r", encoding="utf-8") as file:
        places = json.load(file)

    for place in places:
        if "url" in place and isinstance(place["url"], str):
            place["url"] = normalize_url(place["url"])

    places_by_url = {place.get("url"): place for place in places if place.get("url")}

    session = requests.Session()
    session.headers.update(HEADERS)
    geolocator = ArcGIS(timeout=10)

    category_urls = set(extract_place_urls_from_category(session, CATEGORY_URL))
    json_urls = {
        normalize_url(place["url"])
        for place in places
        if isinstance(place.get("url"), str) and is_stained_glass_place_url(normalize_url(place["url"]))
    }

    target_urls = sorted(category_urls | json_urls)
    print(f"Found {len(category_urls)} place URLs in category pages.")
    print(f"Found {len(json_urls)} place URLs in local JSON.")
    print(f"Processing {len(target_urls)} unique place URLs.")

    updated_from_eircode = 0
    updated_from_page_gps = 0
    missing_eircode = 0
    missing_place_record = 0

    for index, url in enumerate(target_urls, start=1):
        print(f"[{index}/{len(target_urls)}] Processing: {url}")

        place = places_by_url.get(url)
        if place is None:
            missing_place_record += 1
            print("  URL exists on website but not in local JSON, skipped.")
            continue

        soup = fetch_soup(session, url)
        if soup is None:
            continue

        eircode, page_gps = extract_eircode_and_page_gps(soup)

        if eircode:
            place["eircode"] = eircode
            eircode_coords = geocode_eircode(geolocator, eircode)
            if eircode_coords:
                place["latitude"], place["longitude"] = eircode_coords
                updated_from_eircode += 1
                print(f"  Eircode {eircode} -> {eircode_coords[0]}, {eircode_coords[1]}")
            elif page_gps:
                place["latitude"], place["longitude"] = page_gps
                updated_from_page_gps += 1
                print(f"  Eircode geocode failed; used page GPS {page_gps[0]}, {page_gps[1]}")
            else:
                print("  Eircode found but could not geocode and no page GPS fallback available.")

            time.sleep(GEOCODE_DELAY_SECONDS)
        else:
            missing_eircode += 1
            if page_gps:
                place["latitude"], place["longitude"] = page_gps
                updated_from_page_gps += 1
                print(f"  No Eircode; used page GPS {page_gps[0]}, {page_gps[1]}")
            else:
                print("  No Eircode or page GPS found; left existing coordinates unchanged.")

        time.sleep(REQUEST_DELAY_SECONDS)

    with open(PLACES_JSON_PATH, "w", encoding="utf-8") as file:
        json.dump(places, file, indent=4, ensure_ascii=False)

    print("\nDone.")
    print(f"Updated from Eircode geocoding: {updated_from_eircode}")
    print(f"Updated from page GPS fallback: {updated_from_page_gps}")
    print(f"Pages missing Eircode: {missing_eircode}")
    print(f"Category URLs missing in local JSON: {missing_place_record}")


if __name__ == "__main__":
    main()