import requests
from bs4 import BeautifulSoup
import json

def scrape_stained_glass():
    base_url = "https://heritage.clareheritage.org/category/places/clares-stained-glass"
    places = []

    headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
    }

    max_page = 7

    print(f"Found {max_page} pages")

    for page in range(1, max_page + 1):
        url = f"{base_url}/page/{page}" if page > 1 else base_url
        print(f"Scraping page {page}: {url}")
        response = requests.get(url, headers=headers)
        soup = BeautifulSoup(response.content, 'html.parser')

        # Find all links
        links = soup.find_all('a', href=True)
        for link in links:
            href = link['href']
            if '/places/clares-stained-glass/' in href and not href.endswith('/acknowledgements') and not href.endswith('/references-and-further-reading'):
                text = link.get_text().strip()
                if text and text not in [p['name'] for p in places]:
                    places.append({
                        'name': text,
                        'url': href
                    })

    return places

if __name__ == "__main__":
    places = scrape_stained_glass()
    with open('stained_glass_places.json', 'w') as f:
        json.dump(places, f, indent=4)
    print(f"Scraped {len(places)} places and saved to stained_glass_places.json")