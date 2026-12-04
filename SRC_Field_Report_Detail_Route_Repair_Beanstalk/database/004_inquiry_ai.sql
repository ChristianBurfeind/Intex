-- Store AI-generated inquiry suggestions separately from staff review decisions.
-- Review records retain the suggestion and decision together with the reviewing staff account.
CREATE TABLE IF NOT EXISTS inquiry_ai (
  inquiry_ref text PRIMARY KEY REFERENCES inquiries(inquiry_ref),
  suggestion jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed jsonb,
  reply_body text,
  reply_state text,
  approved_by text REFERENCES staff_accounts(staff_ref),
  approved_at timestamptz
);
CREATE TABLE IF NOT EXISTS inquiry_ai_reviews (
  review_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  inquiry_ref text NOT NULL REFERENCES inquiry_ai(inquiry_ref),
  suggestion jsonb NOT NULL,
  decision jsonb NOT NULL,
  reviewed_by text NOT NULL REFERENCES staff_accounts(staff_ref),
  reviewed_at timestamptz NOT NULL DEFAULT now()
);
