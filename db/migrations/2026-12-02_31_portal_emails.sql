-- Portal emails update their request (John 2026-12-02): the submission email confirms it, a staff message is shown
-- ("received, answer within 7–10 business days" sets the due date), "document released" means files wait on the portal.
alter table muni_pulls add column if not exists confirmed_at timestamptz, add column if not exists acknowledged_at timestamptz,
  add column if not exists due_by date, add column if not exists last_city_message text,
  add column if not exists last_city_message_at timestamptz, add column if not exists closed_at timestamptz;

-- the three Berkeley emails read before this rule existed
update muni_messages set kind = 'portal_confirmed', handled = true, extracted = coalesce(extracted, '{}'::jsonb) || '{"portal_ref":"26-749"}'
  where muni_id = 'stl-berkeley' and subject ilike '%#26-749 has been submitted%';
update muni_messages set extracted = coalesce(extracted, '{}'::jsonb) || '{"portal_ref":"26-734"}'
  where muni_id = 'stl-berkeley' and subject ilike '%#26-734 has been submitted%';
update muni_messages set kind = 'portal_message', handled = true, extracted = coalesce(extracted, '{}'::jsonb) || jsonb_build_object('portal_ref', '26-734', 'due_business_days', 10,
    'city_message', 'Hello, your request has been received. The request has to be reviewed and responded to within 7 to 10 business days, excluding observed holidays.')
  where muni_id = 'stl-berkeley' and subject ilike '%External Message Added%26-734%';

update muni_pulls set confirmed_at = '2026-11-26T19:44:16Z', acknowledged_at = '2026-12-02T19:50:51Z', due_by = '2026-12-16', last_city_message_at = '2026-12-02T19:50:51Z',
  last_city_message = 'Hello, your request has been received. The request has to be reviewed and responded to within 7 to 10 business days, excluding observed holidays.'
  where list_id = 'CITY_BERKELEY-2026-10';
update muni_pulls set confirmed_at = '2026-12-02T07:36:25Z' where list_id = 'CITY_BERKELEY-2026-11';

update municipalities set playbook[4] = 'Answer time: Berkeley says 7–10 business days (staff message on #26-734). The page sets the due date from their message and warns only after it passes.'
  where muni_id = 'stl-berkeley';
