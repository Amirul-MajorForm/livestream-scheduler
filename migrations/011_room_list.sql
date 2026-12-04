-- The studio's rooms are now exactly these five. Streams already scheduled keep whatever room they
-- had (e.g. "Yellow Room" stays on older months); only the list of rooms to choose from changes.
CREATE TEMP TABLE new_rooms (name TEXT, sort_order INT);
INSERT INTO new_rooms VALUES ('MajorStudio Window', 0), ('MajorStudio Shelves', 1), ('MajorStudio Common', 2), ('Tanah Merah', 3), ('Dakota', 4);

-- Hosts limited to particular rooms: anyone allowed in an old studio room that's going away can use
-- the three MajorStudio rooms (Tanah Merah and Dakota keep their own setting).
UPDATE hosts h SET allowed_rooms = (
    SELECT array_agg(DISTINCT x) FROM unnest(
      array(SELECT r FROM unnest(h.allowed_rooms) r WHERE lower(r) IN (SELECT lower(name) FROM new_rooms))
      || ARRAY['MajorStudio Window', 'MajorStudio Shelves', 'MajorStudio Common']) x)
  WHERE h.allowed_rooms IS NOT NULL
    AND EXISTS (SELECT 1 FROM unnest(h.allowed_rooms) r WHERE lower(r) NOT IN (SELECT lower(name) FROM new_rooms));

DELETE FROM rooms WHERE lower(name) NOT IN (SELECT lower(name) FROM new_rooms);
UPDATE rooms r SET name = n.name, sort_order = n.sort_order FROM new_rooms n WHERE lower(r.name) = lower(n.name);
INSERT INTO rooms (name, sort_order) SELECT n.name, n.sort_order FROM new_rooms n
  WHERE NOT EXISTS (SELECT 1 FROM rooms r WHERE lower(r.name) = lower(n.name));
DROP TABLE new_rooms;
