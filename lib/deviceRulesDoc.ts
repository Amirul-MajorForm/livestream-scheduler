/** The default "How it decides" text for Phones, laptops & rooms on Planning rules (editable in the app). */
export const DEVICE_RULES_DOC = `- **One phone per platform.** TikTok or Shopee gets one phone; TikTok & Shopee gets two.
- **Logged-in phone first.** A stream gets a free phone that's logged in to the brand's account on that platform (the *TikTok logins* and *Shopee logins* below). Phones marked *only these brands* (e.g. the Oatside phone) are never lent out, and *last resort* phones are used only when nothing else is free. If no logged-in phone is free, it hands out another and says it needs logging in.
- **Brand preferences come first.** Brands with a preference (e.g. Shiseido, Schwarzkopf and The Ordinary: Phone 6 + the silver laptop, else the pink laptop) get those devices when they're free, even if the login lists don't show the brand.
- **Shared Shopee logins.** A Shopee account can only be logged in once, so brands on a shared login (Sebamed, Shiseido, Schwarzkopf, Lycocelle) are flagged if two are live together, and a stream right after another on the same login keeps that phone.
- **TikTok gets its paired laptop.** OBS / TikTok LIVE Studio runs on the laptop paired with the phone, so a phone whose laptop is free is preferred. Every stream gets one laptop: its phone's pair, else a spare (e.g. Chromebook), else any free laptop not needed by another phone at that time. A laptop with logins set is only given to brands it's logged in to (TikTok for a TikTok stream, else Shopee).
- **Some rooms need no devices.** Streams in a room set as needing no phone or laptop (below) get neither, and any they had are taken off.
- **Rooms** follow the room order, within the rooms the host may use and the brand rules below; the most restricted streams on a day are placed first.
- **Nothing is double-booked.** A phone, laptop or room is only used once at any time, including by streams the button doesn't change. Anything it can't place is listed for you to sort out.
`;
