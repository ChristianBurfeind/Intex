// Render consistent staff navigation while preserving role-dependent visibility.
// One server-rendered sidebar for every authenticated admin screen. This is
// presentation only: the individual API routes still enforce permissions.
function renderNavigation(route, view, session, permissions) {
    const activeView = ['open', 'partners', 'overdue'].includes(view) ? view : 'all';
    const link = (href, label, active, extra = '') => `<a class="sidebar-tab ${extra}" href="${href}"${active ? ' aria-current="page"' : ''}>${label}</a>`;
    const crm = route === '/admin';
    return `<aside class="sidebar staff-nav" aria-label="Admin navigation">
        <nav class="staff-nav-group" aria-label="Contacts and inquiries">
            ${link('/admin', 'Contacts &amp; inquiries', crm && activeView === 'all')}
            <div class="inquiry-subnav">
                ${link('/admin?view=open', 'Open inquiries', crm && activeView === 'open')}
                ${link('/admin?view=partners', 'Partners &amp; donors', crm && activeView === 'partners')}
                ${link('/admin?view=overdue', 'Flagged follow-ups', crm && activeView === 'overdue')}
            </div>
        </nav>
        <nav class="staff-nav-group" aria-label="Staff tools">
            ${permissions.review ? link('/admin/field-review', 'Field Reports', route === '/admin/field-review') + link('/admin/public-photos', 'Public Photo Approval', route === '/admin/public-photos') : ''}
            ${link('/admin/content', 'Website Editor', route === '/admin/content')}
            <div class="inquiry-subnav">
                ${link('/admin/listings', 'Projects &amp; businesses', route === '/admin/listings')}
            </div>
            ${session.role === 'admin' ? link('/admin/staff', 'Staff', route === '/admin/staff') : ''}
        </nav>
        <nav class="staff-nav-group" aria-label="Public pages">
            ${link('/contact', 'Public Contact Us <span aria-hidden="true">&#8599;</span>', false, 'staff-nav-public')}
        </nav>
    </aside>`;
}
module.exports = { renderNavigation };
