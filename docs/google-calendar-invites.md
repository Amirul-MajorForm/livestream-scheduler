# Host calendar invites: Google setup

The app sends each host a Google Calendar invite for every confirmed stream in the published
schedule, from **live@majorform.co**. Google emails the new invite and any cancellation; changes
(time, date, room…) update the same invite quietly, without an email. To do this the app uses a Google *service account* that is allowed to manage
live@majorform.co's calendar events.

This needs a **Google Workspace super admin** for majorform.co (about 15–30 minutes).

## 1. Google Cloud: project, API and service account

1. Go to <https://console.cloud.google.com/> signed in with a majorform.co admin account.
2. Create a project (top bar → project picker → **New project**), e.g. `Livestream scheduler`.
3. **APIs & Services → Library** → search **Google Calendar API** → **Enable**.
4. **IAM & Admin → Service accounts → Create service account**.
   - Name: `livestream-invites`. It needs no roles: click **Done**.
5. Open the new service account:
   - On **Details**, copy the **Unique ID** (a long number). You need it in step 2.
   - **Keys → Add key → Create new key → JSON**. A `.json` file downloads. Keep it private:
     anyone with it can manage live@majorform.co's calendar events.
   - If Google says **"Service account key creation is disabled"**
     (`iam.disableServiceAccountKeyCreation`), switch that policy off for this project only:
     1. Project picker → select the **organisation** (majorform.co) → **IAM & Admin → IAM** →
        **Grant access**: your own email, role **Organization Policy Administrator** → Save.
     2. Project picker → back to the **Livestream scheduler** project → **IAM & Admin →
        Organization policies** → search **Disable service account key creation** → open it →
        **Manage policy** → **Override parent's policy** → add a rule with **Enforcement: Off** →
        **Set policy**.
     3. Wait a minute or two, then create the JSON key again.
     4. Optional, recommended: set the policy back to **Inherit parent's policy** once the key is
        downloaded. The key you made keeps working; it only stops new keys being made.

## 2. Google Workspace admin: allow it to act for live@majorform.co

1. Go to <https://admin.google.com/> → **Security → Access and data control → API controls**.
2. **Manage domain wide delegation → Add new**.
   - Client ID: the **Unique ID** from step 1.5.
   - OAuth scopes: `https://www.googleapis.com/auth/calendar.events`
   - **Authorise**. It can take a few minutes (occasionally longer) to start working.
3. Check **live@majorform.co is a real Workspace user** with Google Calendar (not a group or alias).

## 3. Railway: give the app the key

1. Railway → the livestream app service → **Variables → New variable**:
   - `GOOGLE_SERVICE_ACCOUNT_JSON` = the whole contents of the downloaded `.json` file.
   - Optional: `GCAL_SENDER` if invites should come from an account other than live@majorform.co.
2. Let it redeploy, then delete the downloaded `.json` file from your computer.

## 4. Check and send

1. In the app: **Brands, rooms & team → Host calendar invites → Test connection**. It should say
   it's connected to live@majorform.co's calendar.
2. Open the month's **published** schedule version. The **Host calendar invites** bar shows how many
   invites, updates and cancellations are waiting. Press **Send invites**.
3. After confirming or changing streams later, press **Send invites** again: only what changed is sent.
4. To send only some streams: tick their rows and press **Send invites** in the bulk bar. Only those
   are sent (new or changed ones); the rest stay waiting. Each confirmed upcoming row shows
   **Invited** or **Invite to send**.

Notes
- Only confirmed streams from today onwards get invites; past streams are left alone.
- Cancellations are immediate: setting a stream to Cancelled or back to Tentative (one by one or
  in bulk), removing it, or publishing a different version without it, cancels its invite straight
  away; no need to press Send.
- A stream set to **Cancelled** stays in the schedule (struck through, with the reason you typed)
  so you can see what was cancelled and why. It counts for nothing: no hours, commitments, warnings,
  sales rows or room calendar. Its invite is always cancelled, never reused for another stream.
  Hosts see it marked Cancelled (without the reason). Set it back to Tentative or Confirmed to undo.
- Hosts without a calendar email on their host page are listed in the bar and skipped.
- Co-hosted streams invite every host on the stream.
- Each stream keeps one Google event (same event ID) for good. Changes patch that event quietly, so
  it simply moves in the host's calendar. This holds even when a different version is published or
  the sheet is re-imported: a stream whose time, date or brand changed is matched to the same
  host's existing invite (same day first, then same brand) instead of being cancelled and re-sent.
- Exceptions that do email: a brand-new invite, a cancellation, and a change of host (the new host
  must receive the invite; the old one gets a cancellation).
- Quiet updates show up in Google Calendar (Gmail and Workspace accounts). Hosts who only use the
  emailed .ics in another calendar app (Outlook, Apple) won't see quiet changes.
- Deleting an event by hand in live@'s calendar is fine: the next Send re-creates it if needed.
