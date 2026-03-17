import html
import json

import folium
from folium.plugins import MarkerCluster

INPUT_JSON = "stained_glass_places.json"
OUTPUT_MAP = "clare_stained_glass_map.html"


def build_map() -> None:
    with open(INPUT_JSON, "r", encoding="utf-8") as file:
        places = json.load(file)

    map_obj = folium.Map(location=[52.9045, -9.0], zoom_start=9)
    cluster = MarkerCluster().add_to(map_obj)

    added = 0
    skipped = 0

    for place in places:
        latitude = place.get("latitude")
        longitude = place.get("longitude")

        if not isinstance(latitude, (int, float)) or not isinstance(longitude, (int, float)):
            skipped += 1
            continue

        building = html.escape(str(place.get("building", "")))
        location = html.escape(str(place.get("location", "")))
        url = str(place.get("url", ""))

        popup = (
            f"<b>{building}</b><br>{location}<br>"
            f"<a href='{url}' target='_blank' rel='noopener noreferrer'>View Details</a>"
        )

        folium.Marker(
            [latitude, longitude],
            popup=popup,
            icon=folium.Icon(color="green"),
        ).add_to(cluster)
        added += 1

    map_obj.save(OUTPUT_MAP)
    print(f"Map rebuilt: {OUTPUT_MAP}")
    print(f"Markers added: {added}")
    print(f"Skipped (no coordinates): {skipped}")


if __name__ == "__main__":
    build_map()