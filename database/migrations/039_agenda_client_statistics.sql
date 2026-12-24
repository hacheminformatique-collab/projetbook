ALTER TABLE salons
  ADD COLUMN agenda_show_colors BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN agenda_field_order VARCHAR(64) NOT NULL DEFAULT 'showTime,showClient,showServices,showNote';

ALTER TABLE salon_clients
  ADD COLUMN client_type ENUM('woman', 'man', 'child', 'other') NULL,
  ADD COLUMN wilaya_code CHAR(2) NULL;

ALTER TABLE appointments
  ADD COLUMN cancelled_at DATETIME NULL,
  ADD COLUMN cancelled_by ENUM('client', 'salon') NULL,
  ADD COLUMN rebooked_from_id BIGINT UNSIGNED NULL,
  ADD KEY appointments_cancellations (salon_id, status, cancelled_at, id),
  ADD UNIQUE KEY appointments_rebooking (rebooked_from_id),
  ADD CONSTRAINT appointments_rebooking_fk FOREIGN KEY (rebooked_from_id) REFERENCES appointments (id);

-- The cancellation message is created in the same transaction. Retries change send_after, not created_at.
SET @bookili_previous_zone = @@session.time_zone;
SET SESSION time_zone = '+01:00';
UPDATE appointments b
INNER JOIN notification_outbox n ON n.appointment_id = b.id
  AND n.appointment_version = b.notification_version AND n.kind = 'cancelled'
SET b.cancelled_at = n.created_at, b.updated_at = b.updated_at
WHERE b.status = 'cancelled' AND b.cancelled_at IS NULL;
SET SESSION time_zone = @bookili_previous_zone;
