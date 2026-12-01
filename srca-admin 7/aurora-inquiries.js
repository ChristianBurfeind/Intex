// Use the same PostgreSQL connection configuration as the public site.
const db = require('../SRCA-public site/lib/db');

async function listInquiries() {
  const rows = await db.all(`
    SELECT i.inquiry_ref, i.email, concat_ws(' ', c.first_name, c.last_name) AS name,
           i.inquiry_type_code, i.message, i.submitted_at,
           coalesce(f.current_status, 'new') AS status, coalesce(f.overdue, false) AS overdue,
           coalesce(p.names, 'Unspecified') AS pillar,
           coalesce(nullif(concat_ws(' ', s.first_name, s.last_name), ''), 'Unassigned') AS owner,
           coalesce(n.notes, '[]'::jsonb) AS notes
    FROM inquiries i
    JOIN contacts c ON c.email = i.email
    LEFT JOIN inquiry_follow_up_view f USING (inquiry_ref)
    LEFT JOIN staff_accounts s ON s.staff_ref = i.assigned_staff_ref
    LEFT JOIN LATERAL (
      SELECT string_agg(pillars.name, ', ' ORDER BY pillars.name) AS names
      FROM inquiry_pillars ip JOIN pillars USING (pillar_code)
      WHERE ip.inquiry_ref = i.inquiry_ref
    ) p ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('text', note, 'date', created_at)
                       ORDER BY note_no DESC) AS notes
      FROM inquiry_notes WHERE inquiry_ref = i.inquiry_ref
    ) n ON true
    ORDER BY i.submitted_at DESC, i.inquiry_ref
  `);
  const statuses = {
    new: 'New', contacted: 'Contacted', in_conversation: 'In conversation',
    partner_donor: 'Partner/Donor', closed: 'Closed',
  };
  return rows.map(row => ({
    id: row.inquiry_ref,
    name: row.name,
    email: row.email,
    type: row.inquiry_type_code === 'donor' ? 'Donor' : 'Inquiry',
    pillar: row.pillar,
    owner: row.owner,
    status: statuses[row.status.toLowerCase()] ?? row.status,
    overdue: row.overdue,
    notes: row.notes,
    inquiries: [{ message: row.message, pillar: row.pillar, date: row.submitted_at }],
  }));
}

module.exports = { listInquiries };
