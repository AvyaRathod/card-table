-- One row per game the admin has switched; a game with no row is on.
CREATE TABLE game_settings (
  game_id    TEXT PRIMARY KEY,
  enabled    INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
