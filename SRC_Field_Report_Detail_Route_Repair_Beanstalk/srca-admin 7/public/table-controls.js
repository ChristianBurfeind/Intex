/* Shared accessible, compact table controls for admin data tables. */
(() => {
  const PAGE_SIZE = 25;
  const setups = new WeakMap();
  // Attach pagination once per table and retain independent state for each table.
  function setup(table) {
    if (setups.has(table) || !table.tBodies.length) return;
    const wrap = table.closest('.table-scroll');
    if (!wrap) return;
    wrap.classList.add('managed-table-scroll');
    table.classList.add('managed-table');
    const toolbar = document.createElement('div');
    toolbar.className = 'table-pagination';
    toolbar.setAttribute('aria-label', 'Table pagination');
    const prev = document.createElement('button'); prev.type = 'button'; prev.textContent = 'Previous';
    const info = document.createElement('span'); info.setAttribute('role', 'status'); info.setAttribute('aria-live', 'polite');
    const next = document.createElement('button'); next.type = 'button'; next.textContent = 'Next';
    toolbar.append(prev, info, next);
    wrap.before(toolbar);
    const state = { page: 0, heights: new WeakMap(), widths: new Map(), rows: [], busy: false };
    setups.set(table, state);
    const tbody = table.tBodies[0];
    function refresh(resetPage = false) {
      if (state.busy) return;
      state.busy = true;
      if (resetPage) state.page = 0;
      const rows = Array.from(tbody.rows);
      const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
      state.page = Math.min(state.page, totalPages - 1);
      rows.forEach((row, index) => {
        row.hidden = index < state.page * PAGE_SIZE || index >= (state.page + 1) * PAGE_SIZE;
        row.classList.add('managed-row');
        if (!row.querySelector(':scope > td > .row-size-grip')) {
          const cell = row.cells[row.cells.length - 1];
          if (cell) {
            const grip = document.createElement('span');
            grip.className = 'row-size-grip'; grip.tabIndex = 0; grip.setAttribute('role', 'slider');
            grip.setAttribute('aria-label', 'Resize row height'); grip.setAttribute('aria-valuemin', '40'); grip.setAttribute('aria-valuemax', '300');
            grip.setAttribute('aria-valuenow', '42');
            cell.append(grip);
            let startY = 0, startH = 42;
            const resize = height => {
              const h = Math.max(40, Math.min(300, Math.round(height)));
              row.style.setProperty('--row-height', h + 'px');
              row.classList.toggle('row-expanded', h > 44);
              grip.setAttribute('aria-valuenow', String(h));
            };
            grip.addEventListener('pointerdown', e => { e.preventDefault(); startY = e.clientY; startH = row.getBoundingClientRect().height; grip.setPointerCapture(e.pointerId); });
            grip.addEventListener('pointermove', e => { if (grip.hasPointerCapture(e.pointerId)) resize(startH + e.clientY - startY); });
            grip.addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); resize(Number(grip.getAttribute('aria-valuenow')) + (e.key === 'ArrowDown' ? 20 : -20)); } });
          }
        }
      });
      Array.from(table.tHead?.rows[0]?.cells || []).forEach((th, index) => {
        if (state.widths.has(index)) th.style.width = state.widths.get(index) + 'px';
        if (th.querySelector('.column-size-grip')) return;
        const grip = document.createElement('span'); grip.className = 'column-size-grip'; grip.tabIndex = 0;
        grip.setAttribute('role', 'slider'); grip.setAttribute('aria-label', `Resize ${th.textContent.trim()} column`);
        grip.setAttribute('aria-valuemin', '90'); grip.setAttribute('aria-valuemax', '800');
        grip.setAttribute('aria-valuenow', String(Math.round(th.getBoundingClientRect().width)));
        th.append(grip);
        let startX = 0, startW = 0;
        const resize = width => {
          const w = Math.max(90, Math.min(800, Math.round(width)));
          state.widths.set(index, w);
          th.style.width = w + 'px'; th.style.minWidth = w + 'px'; th.style.maxWidth = w + 'px';
          Array.from(tbody.rows).forEach(r => { if (r.cells[index]) { r.cells[index].style.width = w + 'px'; r.cells[index].style.minWidth = w + 'px'; r.cells[index].style.maxWidth = w + 'px'; } });
          grip.setAttribute('aria-valuenow', String(w));
        };
        grip.addEventListener('pointerdown', e => { e.preventDefault(); startX = e.clientX; startW = th.getBoundingClientRect().width; grip.setPointerCapture(e.pointerId); });
        grip.addEventListener('pointermove', e => { if (grip.hasPointerCapture(e.pointerId)) resize(startW + e.clientX - startX); });
        grip.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); resize(Number(grip.getAttribute('aria-valuenow')) + (e.key === 'ArrowRight' ? 20 : -20)); } });
      });
      const from = rows.length ? state.page * PAGE_SIZE + 1 : 0;
      const to = Math.min(rows.length, (state.page + 1) * PAGE_SIZE);
      info.textContent = `${from}-${to} of ${rows.length} records · Page ${state.page + 1} of ${totalPages}`;
      prev.disabled = state.page === 0; next.disabled = state.page >= totalPages - 1;
      toolbar.hidden = rows.length <= PAGE_SIZE;
      state.busy = false;
    }
    prev.addEventListener('click', () => { state.page--; refresh(); wrap.scrollTop = 0; });
    next.addEventListener('click', () => { state.page++; refresh(); wrap.scrollTop = 0; });
    let scheduled = false;
    const observer = new MutationObserver(mutations => {
      if (state.busy || scheduled || !mutations.some(m => m.type === 'childList' && Array.from(m.addedNodes).some(n => n.nodeType === 1 && !n.classList?.contains('row-size-grip') && !n.classList?.contains('column-size-grip')))) return;
      scheduled = true;
      queueMicrotask(() => { scheduled = false; refresh(true); });
    });
    observer.observe(tbody, { childList: true, subtree: false });
    refresh();
  }
  function scan() { document.querySelectorAll('.table-scroll table').forEach(setup); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan);
  else scan();
})();
