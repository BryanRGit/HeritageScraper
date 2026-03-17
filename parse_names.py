import json

def parse_names():
    with open('stained_glass_places.json', 'r') as f:
        places = json.load(f)

    for place in places:
        name = place['name']
        if ', ' in name:
            location, building = name.split(', ', 1)
            place['location'] = location
            place['building'] = building
        else:
            # If no comma, perhaps location is empty or something
            place['location'] = ''
            place['building'] = name

    with open('stained_glass_places.json', 'w') as f:
        json.dump(places, f, indent=4)

    print("Parsed names into location and building.")

if __name__ == "__main__":
    parse_names()