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
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape")
    document.querySelectorAll("details[open]").forEach((menu) => {
      menu.open = false;
      menu.querySelector("summary")?.focus();
    });
});
if ("serviceWorker" in navigator)
  navigator.serviceWorker.register("/sw.js").catch(() => {});

// Leaflet needs no API key. Markers come only from approved public coordinates.
document.querySelectorAll('[data-project-map]').forEach((element) => {
  if (!window.L) { element.textContent = 'The interactive map could not load. Please check your internet connection and reload the page.'; return; }
  const payload = element.parentElement.querySelector('.map-project-data');
  let projects = [];
  try { projects = JSON.parse(payload?.textContent || '[]'); } catch (_) {}
  const map = L.map(element, {scrollWheelZoom:true}).setView([-9.6, 160.1], 6);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution:'&copy; OpenStreetMap contributors', maxZoom:18
  }).addTo(map);
  const bounds=[];
  projects.forEach((project) => {
    if (project.lat < -12.5 || project.lat > -4 || project.lon < 154 || project.lon > 171) return;
    const marker=L.marker([project.lat,project.lon]).addTo(map);
    const link=document.createElement('a'); link.href=project.url; link.textContent=project.name;
    const wrapper=document.createElement('div'); wrapper.append(link);
    if(project.location){const loc=document.createElement('p');loc.textContent=project.location;wrapper.append(loc);}
    marker.bindPopup(wrapper); bounds.push([project.lat,project.lon]);
  });
  if(bounds.length) map.fitBounds(bounds,{padding:[35,35],maxZoom:10});
  const status=element.parentElement.querySelector('.map-status');
  if(status) status.textContent=bounds.length ? `${bounds.length} published project location${bounds.length===1?'':'s'} on the map.` : 'Interactive map ready. No project locations have been approved for publication yet.';
  // Recalculate after layout, fonts, and viewport changes; Leaflet needs actual dimensions.
  requestAnimationFrame(() => map.invalidateSize(true));
  window.addEventListener('load', () => map.invalidateSize(true), {once:true});
  if ('ResizeObserver' in window) new ResizeObserver(() => map.invalidateSize(false)).observe(element);
  window.addEventListener('resize', () => map.invalidateSize(false));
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
