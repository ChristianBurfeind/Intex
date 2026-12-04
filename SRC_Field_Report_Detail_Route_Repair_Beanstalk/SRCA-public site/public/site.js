// Initialize public browser interactions, conditional form fields and combined impact-map filters.
// Show only the inquiry fields applicable to the selected inquiry type.
const type = document.querySelector("#inquiry-type");
if (type) {
    function updateFields() {
        document.querySelectorAll("[data-types]").forEach((group) => {
            const visible = group.dataset.types.split(",").includes(type.value);
            group.hidden = !visible;
            group.querySelectorAll("input,select").forEach((field) => {
                field.disabled = !visible;
                field.required = visible && field.dataset.requiredWhenVisible === "true";
            });
        });
    }
    type.addEventListener("change", updateFields);
    updateFields();
}
// Close open navigation disclosures with Escape and return focus to their controls.
document.addEventListener("keydown", (e) => {
    if (e.key === "Escape")
        document.querySelectorAll("details[open]").forEach((menu) => {
            menu.open = false;
            menu.querySelector("summary")?.focus();
        });
});
// Register the offline shell when the browser supports service workers.
if ("serviceWorker" in navigator)
    navigator.serviceWorker.register("/sw.js").catch(() => { });
// Use one predicate for the map markers and the dedicated page's location directory.
// Comparison totals remain tied to the selected historical/current snapshot.
function matchesMapFilters(location, type, category) {
    const categories = location.categories || [];
    return (type === "all" || location.type === type) && (
        category === "all" ||
        (category === "uncategorized" ? categories.length === 0 : categories.includes(category))
    );
}

// Initialize each map independently. The home map has no paginated directory.
document.querySelectorAll("[data-project-map]").forEach((element) => {
    const container = element.parentElement;
    const status = container.querySelector(".map-status");
    const backgroundStatus = container.querySelector(".map-background-status");
    if (!window.L) {
        status.textContent = "The interactive map could not load. Please reload the page.";
        return;
    }
    const payload = container.querySelector(".map-project-data");
    let locations;
    try {
        locations = JSON.parse(payload.textContent);
        if (!Array.isArray(locations))
            throw new Error("Invalid map data");
    }
    catch (_) {
        status.textContent = "Published map locations could not be loaded.";
        return;
    }
    const center = [-9.6, 160.1];
    const map = L.map(element, { scrollWheelZoom: true }).setView(center, 6);
    // Explicit panes keep geographic polygons behind markers regardless of load order.
    map.createPane("landmassPane");
    map.getPane("landmassPane").style.zIndex = "350";
    map.getPane("landmassPane").style.pointerEvents = "none";
    map.createPane("locationPane");
    map.getPane("locationPane").style.zIndex = "650";
    map.getPane("tooltipPane").style.zIndex = "850";
    map.getPane("popupPane").style.zIndex = "900";
    // Keep the geographic background separate from the filtered marker layer.
    fetch("/assets/solomon-region.geojson")
        .then(response => {
            if (!response.ok)
                throw new Error("Map outlines unavailable");
            return response.json();
        })
        .then(outlines => {
            L.geoJSON(outlines, {
                pane: "landmassPane",
                interactive: false,
                style: {
                    color: "#47796b",
                    weight: 1.3,
                    fillColor: "#c4d9aa",
                    fillOpacity: 1,
                },
                attribution: 'Map outlines: <a href="https://www.naturalearthdata.com/">Natural Earth</a>',
            }).addTo(map);
        })
        .catch(() => {
            backgroundStatus.hidden = false;
            backgroundStatus.textContent = "The map background is unavailable.";
        });
    const markerIcons = {
        project: L.divIcon({ className: "project-map-marker project-map-marker--project", iconSize: [20, 20], iconAnchor: [10, 10] }),
        business: L.divIcon({ className: "project-map-marker project-map-marker--business", iconSize: [20, 20], iconAnchor: [10, 10] }),
    };
    const markers = L.layerGroup().addTo(map);
    const typeFilter = container.querySelector("[data-map-type]");
    const categoryFilter = container.querySelector("[data-map-category]");
    // Combine both filters and retain the existing Solomon Islands bounds.
    function renderMarkers() {
        markers.clearLayers();
        const bounds = [];
        for (const location of locations) {
            if (!matchesMapFilters(location, typeFilter.value, categoryFilter.value))
                continue;
            const categories = location.categories || [];
            if (location.lat < -12.5 || location.lat > -4 ||
                location.lon < 154 || location.lon > 171)
                continue;
            const marker = L.marker([location.lat, location.lon], {
                pane: "locationPane",
                icon: markerIcons[location.type] || markerIcons.project,
                title: location.name,
                alt: `${location.type === "business" ? "Business" : "Project"}: ${location.name}`,
            }).addTo(markers);
            // Build popups with text nodes, never untrusted HTML.
            const link = document.createElement("a");
            link.href = location.url;
            link.textContent = location.name;
            const wrapper = document.createElement("div");
            const kind = document.createElement("p");
            kind.className = "map-popup-kind";
            kind.textContent = location.type === "business" ? "Business" : "Project";
            wrapper.append(kind, link);
            if (location.location) {
                const label = document.createElement("p");
                label.textContent = location.location;
                wrapper.append(label);
            }
            if (location.summary) {
                const summary = document.createElement("p");
                summary.textContent = location.summary;
                wrapper.append(summary);
            }
            if (categories.length) {
                const categoryText = document.createElement("p");
                categoryText.textContent = categories.join(" · ");
                wrapper.append(categoryText);
            }
            marker.bindPopup(wrapper, { maxWidth: 300 });
            marker.bindTooltip(`${location.type === "business" ? "Business" : "Project"}: ${location.name}`, { direction: "top", offset: [0, -12] });
            bounds.push([location.lat, location.lon]);
        }
        if (bounds.length) {
            map.fitBounds(bounds, { padding: [35, 35], maxZoom: 8 });
        }
        else {
            map.setView(center, 6);
        }
        status.textContent = bounds.length
            ? `${bounds.length} published location${bounds.length === 1 ? "" : "s"} on the map.`
            : "No published locations match these filters.";
    }
    typeFilter.disabled = false;
    categoryFilter.disabled = false;
    typeFilter.addEventListener("change", renderMarkers);
    categoryFilter.addEventListener("change", renderMarkers);
    renderMarkers();
    // Leaflet must recalculate its dimensions after layout and viewport changes.
    requestAnimationFrame(() => map.invalidateSize(true));
    window.addEventListener("load", () => map.invalidateSize(true), { once: true });
    if ("ResizeObserver" in window) {
        new ResizeObserver(() => map.invalidateSize(false)).observe(element);
    }
    window.addEventListener("resize", () => map.invalidateSize(false));
});
// Paginate the directory, not the geographic overview. Filtering resets to page
// one; changing pages never removes matching pins from the map.
document.querySelectorAll("[data-impact-directory]").forEach((directory) => {
    const pageSize = 10;
    const page = directory.closest(".impact-page");
    const type = page.querySelector("[data-map-type]");
    const category = page.querySelector("[data-map-category]");
    const knownCategories = new Set(Array.from(category.options, option => option.value));
    knownCategories.delete("all");
    knownCategories.delete("uncategorized");
    const rows = Array.from(directory.querySelectorAll("[data-impact-location]"), element => ({
        element,
        type: element.dataset.type,
        categories: JSON.parse(element.dataset.categories).filter(value => knownCategories.has(value)),
    }));
    const count = directory.querySelector("[data-directory-count]");
    const empty = directory.querySelector("[data-directory-empty]");
    const pagination = directory.querySelector("[data-directory-pagination]");
    const previous = directory.querySelector("[data-directory-prev]");
    const next = directory.querySelector("[data-directory-next]");
    const pageLabel = directory.querySelector("[data-directory-page]");
    let current = 1;

    function renderDirectory() {
        const matching = rows.filter(row => matchesMapFilters(row, type.value, category.value));
        const pages = Math.max(1, Math.ceil(matching.length / pageSize));
        current = Math.min(Math.max(current, 1), pages);
        const start = (current - 1) * pageSize;
        const visible = new Set(matching.slice(start, start + pageSize));
        for (const row of rows) {
            row.element.hidden = !visible.has(row);
        }
        count.textContent = matching.length
            ? `Showing ${start + 1}–${Math.min(start + pageSize, matching.length)} of ${matching.length} locations`
            : "0 matching locations";
        empty.hidden = matching.length !== 0;
        pagination.hidden = pages <= 1;
        pageLabel.textContent = `Page ${current} of ${pages}`;
        previous.disabled = current === 1;
        next.disabled = current === pages;
    }

    function resetDirectory() {
        current = 1;
        renderDirectory();
    }

    previous.addEventListener("click", () => {
        current -= 1;
        renderDirectory();
    });
    next.addEventListener("click", () => {
        current += 1;
        renderDirectory();
    });
    // The directory also works when the external map library is unavailable.
    type.disabled = false;
    category.disabled = false;
    type.addEventListener("change", resetDirectory);
    category.addEventListener("change", resetDirectory);
    renderDirectory();
});

// Native checkboxes use Space; additionally support Enter for keyboard-only visitors.
document.querySelectorAll('.form input[type="checkbox"]').forEach((checkbox) => {
    checkbox.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.repeat) {
            event.preventDefault();
            checkbox.click();
        }
    });
});
