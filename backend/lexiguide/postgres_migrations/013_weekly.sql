-- PostgreSQL can extend the check in place, preserving forms and child event FKs.
ALTER TABLE probe_forms DROP CONSTRAINT probe_forms_wave_check;
ALTER TABLE probe_forms ADD CONSTRAINT probe_forms_wave_check
    CHECK (wave IN ('baseline','weekly','weekly-2','weekly-3','weekly-4','weekly-5','endline'));
