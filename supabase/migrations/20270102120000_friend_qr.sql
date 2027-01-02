-- The secret in the QR on a player's Friends page. Whoever scans it is their friend at once, so it stops working soon after the page is closed.
alter table public.profiles
  add column friend_qr text unique,
  add column friend_qr_until timestamptz;
