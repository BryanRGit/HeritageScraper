const { useEffect, useMemo, useRef, useState } = React;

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

function Section({ title, paragraphs }) {
  if (!paragraphs || paragraphs.length === 0) {
    return null;
  }

  return (
    <section className="card section-card">
      <h2>{title}</h2>
      {paragraphs.map((paragraph, index) => (
        <p key={`${title}-${index}`}>{paragraph}</p>
      ))}
    </section>
  );
}

function App() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedImage, setSelectedImage] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const modalCloseLockRef = useRef(false);
  const modalCloseTimerRef = useRef(null);

  const openModal = (event) => {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    if (!selectedImage) {
      return;
    }
    if (modalCloseLockRef.current) {
      return;
    }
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
    fetch("kilrush_app_data.json")
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Failed to load data: ${response.status}`);
        }
        return response.json();
      })
      .then((json) => {
        setData(json);
        setLoading(false);
      })
      .catch((fetchError) => {
        setError(fetchError.message || "Could not load app data.");
        setLoading(false);
      });
  }, []);

  const metadataEntries = useMemo(() => {
    if (!data?.metadata) {
      return [];
    }
    return Object.entries(data.metadata);
  }, [data]);

  const stainedGlassWindows = useMemo(() => {
    if (Array.isArray(data?.stainedGlassWindows) && data.stainedGlassWindows.length > 0) {
      return data.stainedGlassWindows;
    }

    return (data?.stainedGlassWindowTitles || []).map((title) => ({
      title,
      images: [],
    }));
  }, [data]);

  const galleryCards = useMemo(() => {
    const galleryImages = Array.isArray(data?.galleryImages) ? data.galleryImages : [];
    if (galleryImages.length === 0) {
      return [];
    }

    const usedUrls = new Set();
    for (const windowItem of stainedGlassWindows) {
      for (const image of windowItem.images || []) {
        if (image?.url) {
          usedUrls.add(image.url);
        }
      }
    }

    return galleryImages
      .filter((image) => image?.url && !usedUrls.has(image.url))
      .map((image, index) => ({
        title: image.title || `Photo Gallery ${index + 1}`,
        images: [image],
        sourceType: "gallery",
      }));
  }, [data, stainedGlassWindows]);

  const imageGroups = useMemo(() => {
    return [...stainedGlassWindows, ...galleryCards];
  }, [stainedGlassWindows, galleryCards]);

  const imageSectionTitle = useMemo(() => {
    if (stainedGlassWindows.length > 0 && galleryCards.length > 0) {
      return "Stained Glass Windows & Photo Gallery";
    }
    if (galleryCards.length > 0) {
      return "Photo Gallery";
    }
    return "Stained Glass Window Titles";
  }, [stainedGlassWindows, galleryCards]);

  const selectedRelevantText = useMemo(() => {
    const paragraphs = Array.isArray(data?.sections?.["Stained Glass Windows"])
      ? data.sections["Stained Glass Windows"]
      : [];
    if (!selectedImage || paragraphs.length === 0) {
      return [];
    }

    const queries = [selectedImage.windowTitle, selectedImage.title]
      .map(normalizeForLookup)
      .filter(Boolean);
    if (queries.length === 0) {
      return [];
    }

    const matches = [];
    for (const paragraph of paragraphs) {
      const normalizedParagraph = normalizeForLookup(paragraph);
      if (!normalizedParagraph) {
        continue;
      }

      const isMatch = queries.some((query) => paragraphMatchesQuery(normalizedParagraph, query));
      if (isMatch) {
        matches.push(paragraph);
      }
    }

    const uniqueMatches = [...new Set(matches)];
    if (uniqueMatches.length > 0) {
      return uniqueMatches;
    }

    return paragraphs;
  }, [data, selectedImage]);

  useEffect(() => {
    const firstWithImage = imageGroups.find((windowItem) => windowItem.images?.length > 0);
    if (!firstWithImage) {
      setSelectedImage(null);
      return;
    }

    setSelectedImage((current) => {
      if (current && firstWithImage.images.some((image) => image.url === current.url)) {
        return current;
      }

      const firstImage = firstWithImage.images[0];
      return {
        ...firstImage,
        windowTitle: firstWithImage.title,
        sourceType: firstWithImage.sourceType || "window",
      };
    });
  }, [imageGroups]);

  useEffect(() => {
    if (!selectedImage) {
      setIsModalOpen(false);
    }
  }, [selectedImage]);

  useEffect(() => {
    if (!isModalOpen) {
      return;
    }

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        closeModal(event);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isModalOpen]);

  const sectionOrder = [
    "Building Description",
    "Protected Structure",
    "Stained Glass Windows",
    "References",
  ];

  if (loading) {
    return (
      <main className="app loading-state">
        <p>Loading Kilrush page data…</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="app error-state">
        <h1>Could not load page data</h1>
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
        <p className="kicker">Converted to React app</p>
        <h1>{data?.title}</h1>
        <div className="hero-links">
          <a href={data?.sourceUrl} target="_blank" rel="noopener noreferrer">
            Open original page
          </a>
          {mapsUrl && (
            <a href={mapsUrl} target="_blank" rel="noopener noreferrer">
              Open GPS in Google Maps
            </a>
          )}
        </div>
      </header>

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
              <p className="embedded-caption">{selectedImage.title || selectedImage.windowTitle}</p>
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
          {imageGroups.map((windowItem, windowIndex) => (
            <article
              className="window-card"
              key={`${windowItem.sourceType || "window"}-${windowItem.title}-${windowIndex}`}
            >
              <h3>{windowItem.title}</h3>

              {windowItem.images?.length > 0 ? (
                <div className="window-images">
                  {windowItem.images.map((image) => (
                    <button
                      type="button"
                      key={`${windowItem.title}-${image.url}`}
                      className={`window-image-button ${selectedImage?.url === image.url ? "is-selected" : ""}`}
                      onClick={() =>
                        setSelectedImage({
                          ...image,
                          windowTitle: windowItem.title,
                          sourceType: windowItem.sourceType || "window",
                        })
                      }
                      title={`Preview ${image.title || windowItem.title}`}
                    >
                      <img
                        src={image.thumbnailUrl || image.url}
                        alt={image.title || windowItem.title}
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

      {sectionOrder.map((sectionName) => (
        <Section
          key={sectionName}
          title={sectionName}
          paragraphs={data?.sections?.[sectionName] || []}
        />
      ))}

      <footer className="footer-text">
        <p>Data generated from source page at build time.</p>
        <p>Last updated: {new Date(data?.updatedAt).toLocaleString()}</p>
      </footer>
      </main>

      {isModalOpen && selectedImage && (
        <div
          className="image-modal-backdrop"
          role="button"
          tabIndex={0}
          aria-label="Close image preview"
          onClick={closeModal}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              closeModal(event);
            }
          }}
        >
          <div className="image-modal" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="image-modal-close"
              onClick={closeModal}
              aria-label="Close"
            >
              ×
            </button>
            <img src={selectedImage.url} alt={selectedImage.title || selectedImage.windowTitle} />
            <p className="image-modal-caption">{selectedImage.title || selectedImage.windowTitle}</p>
          </div>
        </div>
      )}
    </React.Fragment>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
