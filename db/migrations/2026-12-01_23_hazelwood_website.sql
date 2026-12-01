-- Hazelwood posts its monthly reports at /618/Monthly-Reports (Code Violations PDF ~10th of the next month). The Cities page and the daily job pull new months from there.
update municipalities set channel='website', portal_url='https://www.hazelwoodmo.org/618/Monthly-Reports',
  answer_summary='Monthly Code Violations PDF posted on the city website (Monthly Reports page) by about the 10th of the next month; the clerk (Jennifer Watts) also emailed September. Loaded: Apr, May, Jun, Sep. July is not on the site.',
  next_step='Pulled automatically from the website every day; new months load by themselves.'
where muni_id='stl-hazelwood';
