import requests

url = "https://heritage.clareheritage.org/places/clares-stained-glass/kildysart-st-michaels-catholic-church"
response = requests.get(url)
print('GPSCoordinates' in response.text)
print('GPS Coordinates' in response.text)
# Find any line with GPS
for line in response.text.split('\n'):
    if 'GPS' in line:
        print(repr(line))