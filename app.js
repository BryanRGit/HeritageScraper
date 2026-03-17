const { useEffect, useMemo, useState, createElement } = React;

function App() {
  const [places, setPlaces] = useState([]);
  const [selectedArtists, setSelectedArtists] = useState(new Set());
  const [visited, setVisited] = useState(new Set());

  const mapRef = React.useRef(null);
  const markersRef = React.useRef([]);

  useEffect(() => {
    fetch('data/index.json')
      .then((res) => res.json())
      .then((data) => setPlaces(data))
      .catch((err) => console.error('Error loading data:', err));

    // Load visited from localStorage
    const visitedStr = localStorage.getItem('visitedPlaces');
    if (visitedStr) {
      setVisited(new Set(JSON.parse(visitedStr)));
    }
  }, []);

  useEffect(() => {
    if (places.length > 0 && !mapRef.current) {
      const map = L.map('map').setView([52.9045, -9.0], 9);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors'
      }).addTo(map);
      mapRef.current = map;
      markersRef.current = places.filter((p) => p.latitude && p.longitude).map((place) => {
        const isVisited = visited.has(place.url);
        const icon = L.icon({
          iconUrl: isVisited ? 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-green.png' : 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-blue.png',
          shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
          iconSize: [25, 41],
          iconAnchor: [12, 41],
          popupAnchor: [1, -34],
          shadowSize: [41, 41]
        });
        const marker = L.marker([place.latitude, place.longitude], { icon }).addTo(map);
        marker.bindPopup(`<b>${place.title || 'Untitled'}</b><br>${place.location || ''}<br><a href="${place.url}" target="_blank" rel="noopener noreferrer">View Details</a>`);
        return { marker, url: place.url };
      });
    }
  }, [places, visited]);

  useEffect(() => {
    if (mapRef.current) {
      markersRef.current.forEach(({ marker, url }) => {
        const isVisited = visited.has(url);
        const icon = L.icon({
          iconUrl: isVisited ? 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-green.png' : 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-blue.png',
          shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
          iconSize: [25, 41],
          iconAnchor: [12, 41],
          popupAnchor: [1, -34],
          shadowSize: [41, 41]
        });
        marker.setIcon(icon);
      });
    }
  }, [visited]);

  const markVisited = (url) => {
    const newVisited = new Set(visited);
    newVisited.add(url);
    setVisited(newVisited);
    localStorage.setItem('visitedPlaces', JSON.stringify([...newVisited]));
  };

  const allArtists = useMemo(() => {
    const uniq = new Set();
    places.forEach((place) => {
      (place.artists || []).forEach((artist) => {
        if (artist) uniq.add(artist);
      });
    });
    return Array.from(uniq).sort((a, b) => a.localeCompare(b));
  }, [places]);

  const filtered = useMemo(() => {
    if (selectedArtists.size === 0) return places;
    return places.filter((p) => {
      const artists = p.artists || [];
      return artists.some((artist) => selectedArtists.has(artist));
    });
  }, [places, selectedArtists]);

  useEffect(() => {
    if (!mapRef.current) return;
    const visibleUrls = new Set(filtered.map((place) => place.url));
    markersRef.current.forEach(({ marker, url }) => {
      const shouldBeVisible = visibleUrls.has(url);
      const isVisible = mapRef.current.hasLayer(marker);
      if (shouldBeVisible && !isVisible) {
        marker.addTo(mapRef.current);
      }
      if (!shouldBeVisible && isVisible) {
        mapRef.current.removeLayer(marker);
      }
    });
  }, [filtered]);

  const toggleArtist = (artist) => {
    setSelectedArtists((current) => {
      const next = new Set(current);
      if (next.has(artist)) {
        next.delete(artist);
      } else {
        next.add(artist);
      }
      return next;
    });
  };

  const clearFilters = () => {
    setSelectedArtists(new Set());
  };

  return createElement(
    React.Fragment,
    null,
    createElement(
      'header',
      null,
      createElement('h1', null, 'Clare Stained Glass Explorer'),
      createElement('p', null, 'Use artist checkboxes to filter both the list and map.')
    ),
    createElement(
      'main',
      { className: 'container' },
      createElement(
        'div',
        { className: 'controls' },
        createElement(
          'div',
          { className: 'filter-block' },
          createElement(
            'div',
            { className: 'filter-title' },
            `Artist${selectedArtists.size > 0 ? ` (${selectedArtists.size} selected)` : ''}`
          ),
          createElement(
            'button',
            {
              type: 'button',
              className: 'clear-filters',
              onClick: clearFilters,
              disabled: selectedArtists.size === 0,
            },
            'Clear filters'
          ),
          createElement(
            'div',
            { className: 'checkbox-group' },
            allArtists.map((artist) =>
              createElement(
                'label',
                { key: artist, className: 'checkbox-item' },
                createElement('input', {
                  type: 'checkbox',
                  checked: selectedArtists.has(artist),
                  onChange: () => toggleArtist(artist),
                }),
                createElement('span', null, artist)
              )
            )
          )
        )
      ),
      createElement(
        'div',
        { className: 'list' },
        filtered.length === 0
          ? createElement('div', null, 'No results match your filters.')
          : filtered.map((place) =>
              createElement(
                'div',
                { className: visited.has(place.url) ? 'card visited' : 'card', key: place.url },
                createElement(
                  'a',
                  { 
                    href: place.url, 
                    onClick: (e) => { 
                      e.preventDefault(); 
                      markVisited(place.url); 
                      window.open(place.url, '_blank'); 
                    } 
                  },
                  createElement('strong', null, place.title || 'Untitled')
                ),
                createElement('div', null, place.location),
                createElement(
                  'div',
                  { className: 'artist-summary' },
                  place.artists && place.artists.length > 0
                    ? place.artists.join(', ')
                    : 'Artist unknown'
                ),
                visited.has(place.url) ? createElement('span', { className: 'visited-icon' }, '✓') : null
              )
            )
      ),
      createElement('div', { id: 'map', style: { height: '400px', marginTop: '20px' } })
    )
  );
}

const root = document.getElementById('root');
if (root) {
  root.textContent = 'Loading...';
  try {
    ReactDOM.createRoot(root).render(createElement(App));
  } catch (error) {
    root.textContent = 'Error rendering app: ' + (error.message || error);
    console.error(error);
  }
} else {
  console.error('Root element not found');
}
