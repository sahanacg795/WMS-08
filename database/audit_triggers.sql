-- ====================================================================
-- E4: make audit_log append-only (Sprint 1 4.18). Any UPDATE or DELETE
-- on audit_log fails with SQLSTATE 45000. Run by db/init.js on start.
-- If your MySQL user cannot create triggers (binary logging on and no
-- SUPER / log_bin_trust_function_creators), the backend logs a warning
-- and the API still never issues UPDATE/DELETE on this table.
-- ====================================================================
DROP TRIGGER IF EXISTS trg_audit_no_update;
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE ON audit_log FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only: UPDATE is not allowed';
DROP TRIGGER IF EXISTS trg_audit_no_delete;
CREATE TRIGGER trg_audit_no_delete BEFORE DELETE ON audit_log FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only: DELETE is not allowed';
