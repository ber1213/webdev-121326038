INSERT INTO teachers (email, password_hash, name)
VALUES (
  'other@tu-sofia.bg',
  '$2b$10$l5GOgG/nXxFXyKjfm1sIK.cfqld2e/CQyku4GCIAjDSiccg2Wx3EO',
  'Other Teacher'
)
ON CONFLICT (email) DO NOTHING;
