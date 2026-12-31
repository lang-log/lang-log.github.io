-- The branches of the atlas, each cut into parts that fit one SQL statement
-- (tools/build_branches.py); server/pages.mjs joins the parts of a segment in order.
CREATE TABLE branch_parts (
  segment TEXT NOT NULL,
  part INTEGER NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (segment, part)
);
