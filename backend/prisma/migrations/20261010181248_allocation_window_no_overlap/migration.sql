-- At most one live (scheduled or open) allocation window per hostel at any moment.
-- Closed windows are history and may overlap anything.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "allocation_windows"
  ADD CONSTRAINT "window_no_overlap"
  EXCLUDE USING gist ("hostelId" WITH =, tsrange("startAt", "endAt") WITH &&)
  WHERE ("status" <> 'closed');
