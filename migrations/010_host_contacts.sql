-- Contact details for calendar invites (the sheet's "Emails for GCal" tab). Separate from the login email.
ALTER TABLE hosts ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';
ALTER TABLE hosts ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '';
