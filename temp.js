const { useEffect, useMemo, useState, createElement } = React;

function App() {
  const [places, setPlaces] = useState([]);
  const [locationFilter, setLocationFilter] = useState('');
  const [buildingFilter, setBuildingFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    fetch('stained_glass_places.json')
      .then((res) => res.json())
      .then((data) => setPlaces(data))
      .catch((err) => console.error('Error loading data:', err));
  }, []);

  const locations = useMemo(() => {
    const uniq = new Set(places.map((p) => p.location).filter(Boolean));
    return Array.from(uniq).sort((a, b) => a.localeCompare(b));
  }, [places]);

  const buildings = useMemo(() => {
    const uniq = new Set(
      places
        .filter((p) => (locationFilter ? p.location === locationFilter : true))
        .map((p) => p.building)
        .filter(Boolean)
    );
    return Array.from(uniq).sort((a, b) => a.localeCompare(b));
  }, [places, locationFilter]);

  const filtered = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return places.filter((p) => {
      const matchesLocation = locationFilter ? p.location === locationFilter : true;
      const matchesBuilding = buildingFilter ? p.building === buildingFilter : true;
      const matchesSearch = term
        ? (p.location + ' ' + p.building).toLowerCase().includes(term)
        : true;
      return matchesLocation && matchesBuilding && matchesSearch;
    });
  }, [places, locationFilter, buildingFilter, searchTerm]);

  return createElement(
    React.Fragment,
    null,
    createElement(
      'header',
      null,
      createElement('h1', null, 'Clare Stained Glass Explorer'),
      createElement('p', null, 'Select a location and/or building to filter.')
    ),
    createElement(
      'main',
      { className: 'container' },
      createElement(
        'div',
        { className: 'controls' },
        createElement(
          'div',
          null,
          createElement(
            'label',
            null,
            'Location',
            createElement('br'),
            createElement(
              'select',
              {
                value: locationFilter,
                onChange: (e) => setLocationFilter(e.target.value),
              },
              createElement('option', { value: '' }, 'All locations'),
              locations.map((loc) => createElement('option', { key: loc, value: loc }, loc))
            )
          )
        ),
        createElement(
          'div',
          null,
          createElement(
            'label',
            null,
            'Building',
            createElement('br'),
            createElement(
              'select',
              {
                value: buildingFilter,
                onChange: (e) => setBuildingFilter(e.target.value),
              },
              createElement('option', { value: '' }, 'All buildings'),
              buildings.map((bld) => createElement('option', { key: bld, value: bld }, bld))
            )
          )
        ),
        createElement(
          'div',
          null,
          createElement(
            'label',
            null,
            'Search',
            createElement('br'),
            createElement('input', {
              type: 'text',
              placeholder: 'Filter by location or building...',
              value: searchTerm,
              onChange: (e) => setSearchTerm(e.target.value),
            })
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
                { className: 'card', key: place.url },
                createElement(
                  'a',
                  { href: place.url, target: '_blank', rel: 'noreferrer' },
                  createElement('strong', null, place.building)
                ),
                createElement('div', null, place.location)
              )
            )
      )
    )
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(createElement(App));
