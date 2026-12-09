-- The question-and-answer games' text (packages/templates content.ts). Packs belong to one game; items to one pack.
CREATE TABLE content_packs (
  id         TEXT PRIMARY KEY,
  game_id    TEXT NOT NULL,
  name       TEXT NOT NULL,
  about      TEXT NOT NULL DEFAULT '',
  builtin    INTEGER NOT NULL DEFAULT 0 CHECK (builtin IN (0, 1)),
  enabled    INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  position   INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
CREATE INDEX content_packs_game ON content_packs (game_id, position);

CREATE TABLE content_items (
  id         INTEGER PRIMARY KEY,
  pack_id    TEXT NOT NULL REFERENCES content_packs (id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('prompt', 'answer')),
  text       TEXT NOT NULL,
  enabled    INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  position   INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
CREATE INDEX content_items_pack ON content_items (pack_id, kind, position);
CREATE UNIQUE INDEX content_items_text ON content_items (pack_id, kind, text COLLATE NOCASE);
