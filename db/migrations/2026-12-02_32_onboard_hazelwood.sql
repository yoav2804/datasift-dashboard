-- Hazelwood back on the Cities page with its rules (John 2026-12-02). Type A: the system pulls it from the city website.
update municipalities set onboarded = true, cadence_days = 30, backfill_from = '2026-04-01', email_to = coalesce(email_to, 'jalowery@hazelwoodmo.org'),
  playbook = array[
  'Channel: "Monthly Reports" page on the city website (hazelwoodmo.org/618/Monthly-Reports). Free and public. The system checks it every day and loads a new "Code Violations" report by itself.',
  'The page keeps only the last 3 months. Older reports stay in the Document Center but drop off the page, so a month must never be skipped. If one is missed, ask by email (jalowery@hazelwoodmo.org sent April–June in July).',
  'Publishing: a month''s report goes up about 3–5 weeks after the month ends (September on Oct 26, October by Dec 1).',
  'File: "Code Violations" PDF, one row per inspection: address, violation type, date, result. Read by the system (hz-web-1); condemned and citations are flagged.',
  'Lists: one per month, CITY_HAZELWOOD-YYYY-MM, under the parent list Hazelwood code violations. Growth = new doors vs all earlier months.',
  'Also on the same page, not pulled yet: Residential Occupancy Inspections (failed = rental or sale with problems), Commercial Occupancy, Building Permits. Candidate second list.',
  'Gap: July 2026 is missing (between the April–June email and the website months).'
] where muni_id = 'stl-hazelwood';
