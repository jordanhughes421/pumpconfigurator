-- Two impeller and volute combinations of one size can now each have curves at the same
-- speed and diameter. "No combination" counts as a value, so a size still has at most
-- one unassigned set per speed and diameter.
DROP INDEX "performance_curve_set_size_id_speed_rpm_impeller_diameter_m_key";
CREATE UNIQUE INDEX "performance_curve_set_size_id_speed_rpm_impeller_diameter_m_key"
  ON "performance_curve_set"("size_id", "speed_rpm", "impeller_diameter_mm", "hydraulic_id") NULLS NOT DISTINCT;
