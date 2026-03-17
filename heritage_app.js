const { useCallback, useEffect, useMemo, useRef, useState } = React;

const VISITED_STORAGE_KEY = "heritageVisitedPlaceSlugs";
const DEFAULT_MARKER_ICON_URL = "https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-blue.png";
const VISITED_MARKER_ICON_URL = "https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-green.png";
const MARKER_SHADOW_URL = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png";

// ---------------------------------------------------------------------------
// Shared: Section card
// ---------------------------------------------------------------------------
function Section({ title, paragraphs }) {
  if (!paragraphs || paragraphs.length === 0) return null;
  return (
    <section className="card section-card">
      <h2>{title}</h2>
      {paragraphs.map((para, i) => (
        <p key={`${title}-${i}`}>{para}</p>
      ))}
    </section>
  );
}

// ---------------------------------------------------------------------------
// PlaceDetail – mirrors the Kilrush app layout
// ---------------------------------------------------------------------------
const SECTION_ORDER = ["Building Description", "Protected Structure", "Stained Glass Windows", "References"];

function normalizeForLookup(value) {
  return (value || "")
    .toLowerCase()
    .replace(/\[[^\]]+\]/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function paragraphMatchesQuery(paragraph, query) {
  if (!paragraph || !query) return false;
  if (paragraph.includes(query)) return true;

  const queryTokens = query.split(" ").filter((token) => token.length > 2);
  if (queryTokens.length === 0) return false;

  const hits = queryTokens.filter((token) => paragraph.includes(token)).length;
  const requiredHits = queryTokens.length === 1
    ? 1
    : Math.max(2, Math.ceil(queryTokens.length * 0.7));
  return hits >= requiredHits;
}

function PlaceDetail({ slug, onBack, onVisited }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedImage, setSelectedImage] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const modalCloseLockRef = useRef(false);
  const modalCloseTimerRef = useRef(null);

  useEffect(() => {
    if (slug) {
      onVisited(slug);
    }
  }, [slug, onVisited]);

  const openModal = (event) => {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (!selectedImage) return;
    if (modalCloseLockRef.current) return;
    setIsModalOpen(true);
  };

  const closeModal = (event) => {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    modalCloseLockRef.current = true;
    if (modalCloseTimerRef.current) {
      window.clearTimeout(modalCloseTimerRef.current);
    }
    modalCloseTimerRef.current = window.setTimeout(() => {
      modalCloseLockRef.current = false;
      modalCloseTimerRef.current = null;
    }, 300);
    setIsModalOpen(false);
  };

  useEffect(() => {
    return () => {
      if (modalCloseTimerRef.current) {
        window.clearTimeout(modalCloseTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setLoading(true);
    setData(null);
    setError("");
    setSelectedImage(null);
    setIsModalOpen(false);
    modalCloseLockRef.current = false;
    if (modalCloseTimerRef.current) {
      window.clearTimeout(modalCloseTimerRef.current);
      modalCloseTimerRef.current = null;
    }
    fetch(`data/${slug}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((json) => {
        setData(json);
        setLoading(false);
      })
      .catch((e) => {
        setError(e.message || "Could not load place data.");
        setLoading(false);
      });
  }, [slug]);

  const metadataEntries = useMemo(
    () => (data?.metadata ? Object.entries(data.metadata) : []),
    [data]
  );

  const stainedGlassWindows = useMemo(() => {
    if (Array.isArray(data?.stainedGlassWindows) && data.stainedGlassWindows.length > 0) {
      return data.stainedGlassWindows;
    }
    return (data?.stainedGlassWindowTitles || []).map((title) => ({ title, images: [] }));
  }, [data]);

  const galleryCards = useMemo(() => {
    const galleryImages = Array.isArray(data?.galleryImages) ? data.galleryImages : [];
    if (galleryImages.length === 0) return [];

    const usedUrls = new Set();
    for (const win of stainedGlassWindows) {
      for (const img of win.images || []) {
        if (img?.url) usedUrls.add(img.url);
      }
    }

    return galleryImages
      .filter((img) => img?.url && !usedUrls.has(img.url))
      .map((img, index) => ({
        title: img.title || `Photo Gallery ${index + 1}`,
        images: [img],
        sourceType: "gallery",
      }));
  }, [data, stainedGlassWindows]);

  const imageGroups = useMemo(
    () => [...stainedGlassWindows, ...galleryCards],
    [stainedGlassWindows, galleryCards]
  );

  const imageSectionTitle = useMemo(() => {
    if (stainedGlassWindows.length > 0 && galleryCards.length > 0) {
      return "Stained Glass Windows & Photo Gallery";
    }
    if (galleryCards.length > 0) {
      return "Photo Gallery";
    }
    return "Stained Glass Windows";
  }, [stainedGlassWindows, galleryCards]);

  const selectedRelevantText = useMemo(() => {
    const paragraphs = Array.isArray(data?.sections?.["Stained Glass Windows"])
      ? data.sections["Stained Glass Windows"]
      : [];
    if (!selectedImage || paragraphs.length === 0) return [];

    const queries = [selectedImage.windowTitle, selectedImage.title]
      .map(normalizeForLookup)
      .filter(Boolean);
    if (queries.length === 0) return [];

    const matches = [];
    for (const paragraph of paragraphs) {
      const normalizedParagraph = normalizeForLookup(paragraph);
      if (!normalizedParagraph) continue;

      const isMatch = queries.some((query) => paragraphMatchesQuery(normalizedParagraph, query));
      if (isMatch) matches.push(paragraph);
    }

    const uniqueMatches = [...new Set(matches)];
    if (uniqueMatches.length > 0) return uniqueMatches;

    return paragraphs;
  }, [data, selectedImage]);

  // Auto-select first matched image on load
  useEffect(() => {
    const first = imageGroups.find((w) => w.images?.length > 0);
    if (!first) {
      setSelectedImage(null);
      return;
    }
    setSelectedImage((cur) => {
      if (cur && first.images.some((img) => img.url === cur.url)) return cur;
      return {
        ...first.images[0],
        windowTitle: first.title,
        sourceType: first.sourceType || "window",
      };
    });
  }, [imageGroups]);

  useEffect(() => {
    if (!selectedImage) setIsModalOpen(false);
  }, [selectedImage]);

  // Escape key closes modal
  useEffect(() => {
    if (!isModalOpen) return;
    const handler = (e) => {
      if (e.key === "Escape") {
        closeModal(e);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isModalOpen]);

  if (loading) {
    return (
      <main className="app loading-state">
        <p>Loading place data…</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="app error-state">
        <button type="button" className="back-button" onClick={onBack}>
          ← All Places
        </button>
        <h1>Could not load data</h1>
        <p>{error}</p>
      </main>
    );
  }

  const gps = data?.gps;
  const mapsUrl = gps
    ? `https://www.google.com/maps?q=${gps.latitude},${gps.longitude}`
    : null;

  return (
    <React.Fragment>
      <main className="app">
        <header className="hero card">
          <button type="button" className="back-button" onClick={onBack}>
            ← All Places
          </button>
          <p className="kicker">Clare's Stained Glass</p>
          <h1>{data?.title}</h1>
          <div className="hero-links">
            <a href={data?.sourceUrl} target="_blank" rel="noopener noreferrer">
              Open original page
            </a>
            {mapsUrl && (
              <a href={mapsUrl} target="_blank" rel="noopener noreferrer">
                Open in Google Maps
              </a>
            )}
          </div>
        </header>

        {metadataEntries.length > 0 && (
          <section className="card">
            <h2>Church Details</h2>
            <div className="metadata-grid">
              {metadataEntries.map(([label, value]) => (
                <article className="meta-item" key={label}>
                  <h3>{label}</h3>
                  <p>{value}</p>
                </article>
              ))}
            </div>
          </section>
        )}

        {imageGroups.length > 0 && (
          <section className="card">
            <h2>{imageSectionTitle}</h2>

            <div className="embedded-viewer">
              <h3>Selected Image</h3>
              {selectedImage ? (
                <div className="embedded-viewer-content">
                  <div className="embedded-frame">
                    <button
                      type="button"
                      className="embedded-image-button"
                      onClick={openModal}
                      title="Open fullscreen preview"
                    >
                      <img
                        src={selectedImage.url}
                        alt={selectedImage.title || selectedImage.windowTitle}
                      />
                    </button>
                  </div>
                  <p className="embedded-caption">
                    {selectedImage.title || selectedImage.windowTitle}
                  </p>
                  <p className="embedded-source">
                    {selectedImage.sourceType === "gallery"
                      ? "From: Photo Gallery"
                      : `From: ${selectedImage.windowTitle}`}
                  </p>

                  {selectedRelevantText.length > 0 && (
                    <div className="embedded-relevant-text">
                      <h4>Relevant Text</h4>
                      {selectedRelevantText.map((text, index) => (
                        <p key={`${selectedImage.url}-relevant-${index}`}>{text}</p>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p className="no-image">Select a thumbnail to preview it here.</p>
              )}
            </div>

            <div className="window-grid">
              {imageGroups.map((win, winIndex) => (
                <article
                  className="window-card"
                  key={`${win.sourceType || "window"}-${win.title}-${winIndex}`}
                >
                  <h3>{win.title}</h3>
                  {win.images?.length > 0 ? (
                    <div className="window-images">
                      {win.images.map((img) => (
                        <button
                          type="button"
                          key={`${win.title}-${img.url}`}
                          className={`window-image-button${selectedImage?.url === img.url ? " is-selected" : ""}`}
                          onClick={() =>
                            setSelectedImage({
                              ...img,
                              windowTitle: win.title,
                              sourceType: win.sourceType || "window",
                            })
                          }
                          title={`Preview ${img.title || win.title}`}
                        >
                          <img
                            src={img.thumbnailUrl || img.url}
                            alt={img.title || win.title}
                            loading="lazy"
                          />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="no-image">No image matched for this entry.</p>
                  )}
                </article>
              ))}
            </div>
          </section>
        )}

        {SECTION_ORDER.map((name) => (
          <Section key={name} title={name} paragraphs={data?.sections?.[name] || []} />
        ))}

        <footer className="footer-text">
          <p>
            Data sourced from{" "}
            <a href="https://heritage.clareheritage.org" target="_blank" rel="noopener noreferrer">
              Clare Heritage
            </a>
            . Last updated: {new Date(data?.updatedAt).toLocaleString()}
          </p>
        </footer>
      </main>

      {isModalOpen && selectedImage && (
        <div
          className="image-modal-backdrop"
          role="button"
          tabIndex={0}
          aria-label="Close image preview"
          onClick={closeModal}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") closeModal(e);
          }}
        >
          <div className="image-modal" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="image-modal-close"
              onClick={closeModal}
              aria-label="Close"
            >
              ×
            </button>
            <img
              src={selectedImage.url}
              alt={selectedImage.title || selectedImage.windowTitle}
            />
            <p className="image-modal-caption">
              {selectedImage.title || selectedImage.windowTitle}
            </p>
          </div>
        </div>
      )}
    </React.Fragment>
  );
}

// ---------------------------------------------------------------------------
// PlaceIndex – searchable grid of all places
// ---------------------------------------------------------------------------
function PlaceIndex({ onSelect, visitedSlugs }) {
  const [index, setIndex] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [selectedArtists, setSelectedArtists] = useState(new Set());
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerLayerRef = useRef(null);

  useEffect(() => {
    fetch("data/index.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((json) => {
        setIndex(json);
        setLoading(false);
      })
      .catch((e) => {
        setError(e.message || "Could not load index.");
        setLoading(false);
      });
  }, []);

  const allArtists = useMemo(() => {
    if (!index) return [];
    const artists = new Set();
    for (const place of index) {
      for (const artist of place.artists || []) {
        artists.add(artist);
      }
    }
    return Array.from(artists).sort();
  }, [index]);

  const filtered = useMemo(() => {
    if (!index) return [];
    let results = index;
    if (query.trim()) {
      const q = query.toLowerCase();
      results = results.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          (p.location || "").toLowerCase().includes(q) ||
          (p.eircode || "").toLowerCase().includes(q)
      );
    }
    if (selectedArtists.size > 0) {
      results = results.filter((p) =>
        (p.artists || []).some((a) => selectedArtists.has(a))
      );
    }
    return results;
  }, [index, query, selectedArtists]);

  const mapPoints = useMemo(
    () =>
      filtered.filter(
        (place) =>
          Number.isFinite(Number(place.latitude)) &&
          Number.isFinite(Number(place.longitude))
      ),
    [filtered]
  );

  const hasActiveMapFilter = selectedArtists.size > 0 || query.trim().length > 0;

  const toggleArtist = (artist) => {
    const newSelected = new Set(selectedArtists);
    if (newSelected.has(artist)) {
      newSelected.delete(artist);
    } else {
      newSelected.add(artist);
    }
    setSelectedArtists(newSelected);
  };

  const clearArtistFilters = () => {
    setSelectedArtists(new Set());
  };

  useEffect(() => {
    if (loading) return;
    if (!mapContainerRef.current || mapInstanceRef.current) return;
    if (typeof L === "undefined") return;

    const map = L.map(mapContainerRef.current).setView([52.9045, -9.0], 9);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap contributors",
    }).addTo(map);

    const layer = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    markerLayerRef.current = layer;

    window.setTimeout(() => map.invalidateSize(), 0);

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      markerLayerRef.current = null;
    };
  }, [loading]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const markerLayer = markerLayerRef.current;
    if (!map || !markerLayer || typeof L === "undefined") return;

    markerLayer.clearLayers();

    const boundsPoints = [];
    for (const place of mapPoints) {
      const lat = Number(place.latitude);
      const lng = Number(place.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      boundsPoints.push([lat, lng]);
      const marker = L.marker([lat, lng], {
        icon: L.icon({
          iconUrl: visitedSlugs.has(place.slug)
            ? VISITED_MARKER_ICON_URL
            : DEFAULT_MARKER_ICON_URL,
          shadowUrl: MARKER_SHADOW_URL,
          iconSize: [25, 41],
          iconAnchor: [12, 41],
          popupAnchor: [1, -34],
          shadowSize: [41, 41],
        }),
      });
      marker.on("click", () => onSelect(place.slug));
      marker.addTo(markerLayer);
    }

    if (boundsPoints.length > 0 && hasActiveMapFilter) {
      map.fitBounds(L.latLngBounds(boundsPoints).pad(0.18), { maxZoom: 12 });
    } else {
      map.setView([52.9045, -9.0], 9);
    }

    map.invalidateSize();
  }, [mapPoints, onSelect, hasActiveMapFilter, visitedSlugs]);

  if (loading) {
    return (
      <main className="app loading-state">
        <p>Loading index…</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="app error-state">
        <h1>Could not load index</h1>
        <p>{error}</p>
      </main>
    );
  }

  return (
    <main className="app">
      <header className="hero card">
        <p className="kicker">Clare Heritage</p>
        <h1>Clare's Stained Glass</h1>
        <p className="hero-subtitle">
          {index.length} places across County Clare
        </p>
      </header>

      <div className="search-bar card">
        <input
          type="search"
          className="search-input"
          placeholder="Search by name, location or Eircode…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query.trim() && (
          <p className="search-count">
            {filtered.length} result{filtered.length !== 1 ? "s" : ""}
          </p>
        )}
      </div>

      {allArtists.length > 0 && (
        <div className="filter-bar card">
          <div className="filter-header">
            <h3>Filter by Artist</h3>
            {selectedArtists.size > 0 && (
              <button
                type="button"
                className="filter-clear"
                onClick={clearArtistFilters}
              >
                Clear all ({selectedArtists.size})
              </button>
            )}
          </div>
          <div className="artist-checkboxes">
            {allArtists.map((artist) => (
              <label key={artist} className="artist-checkbox-label">
                <input
                  type="checkbox"
                  className="artist-checkbox"
                  checked={selectedArtists.has(artist)}
                  onChange={() => toggleArtist(artist)}
                />
                <span>{artist}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      <section className="card index-map-card">
        <div className="index-map-header">
          <h3>Map</h3>
          <p className="index-map-meta">
            {mapPoints.length} mapped place{mapPoints.length !== 1 ? "s" : ""} shown
          </p>
        </div>
        <div ref={mapContainerRef} className="index-map-canvas" />
        {mapPoints.length === 0 && (
          <p className="index-map-empty">No mapped places for the current filters.</p>
        )}
      </section>

      <div className="place-grid">
        {filtered.map((place) => (
          <button
            type="button"
            key={place.slug}
            className={`place-card${place.error ? " place-card--error" : ""}${visitedSlugs.has(place.slug) ? " place-card--visited" : ""}`}
            onClick={() => onSelect(place.slug)}
          >
            {place.coverImage && (
              <div className="place-card-cover">
                <img
                  src={place.coverImage.thumbnailUrl || place.coverImage.url}
                  alt={place.coverImage.title || place.title}
                  loading="lazy"
                />
              </div>
            )}
            <div className="place-card-body">
              <h2>{place.title}</h2>
              {place.location && <p className="place-location">{place.location}</p>}
              {place.eircode && <p className="place-eircode">{place.eircode}</p>}
              <p className="place-stats">
                {place.windowCount > 0
                  ? `${place.windowCount} window${place.windowCount !== 1 ? "s" : ""}`
                  : "No windows recorded"}
                {place.imageCount > 0
                  ? ` · ${place.imageCount} image${place.imageCount !== 1 ? "s" : ""}`
                  : ""}
                {place.galleryImageCount > 0
                  ? ` · ${place.galleryImageCount} gallery photo${place.galleryImageCount !== 1 ? "s" : ""}`
                  : ""}
              </p>
            </div>
          </button>
        ))}
      </div>

      {filtered.length === 0 && (
        <p className="no-results">No places match "{query}".</p>
      )}
    </main>
  );
}

// ---------------------------------------------------------------------------
// App – hash-based router
// ---------------------------------------------------------------------------
function App() {
  const [slug, setSlug] = useState(
    () => window.location.hash.replace(/^#\/?/, "") || ""
  );
  const [visitedSlugs, setVisitedSlugs] = useState(() => {
    try {
      const stored = window.localStorage.getItem(VISITED_STORAGE_KEY);
      return new Set(stored ? JSON.parse(stored) : []);
    } catch (error) {
      return new Set();
    }
  });

  const markVisited = useCallback((visitedSlug) => {
    if (!visitedSlug) return;
    setVisitedSlugs((current) => {
      if (current.has(visitedSlug)) return current;
      const next = new Set(current);
      next.add(visitedSlug);
      try {
        window.localStorage.setItem(
          VISITED_STORAGE_KEY,
          JSON.stringify(Array.from(next))
        );
      } catch (error) {
        // Ignore localStorage write errors.
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onHashChange = () =>
      setSlug(window.location.hash.replace(/^#\/?/, "") || "");
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const navigateTo = useCallback((newSlug) => {
    if (newSlug) {
      markVisited(newSlug);
    }
    window.location.hash = newSlug ? `#${newSlug}` : "#";
  }, [markVisited]);

  const handleBack = useCallback(() => navigateTo(""), [navigateTo]);

  if (slug) {
    return <PlaceDetail slug={slug} onBack={handleBack} onVisited={markVisited} />;
  }

  return <PlaceIndex onSelect={navigateTo} visitedSlugs={visitedSlugs} />;
}

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
