ALTER TABLE appointments
  ADD COLUMN booking_source ENUM('online', 'salon') NULL DEFAULT NULL,
  ADD KEY appointments_review_invitations (booking_source, status, ends_at);

ALTER TABLE notification_outbox
  MODIFY COLUMN kind ENUM('confirmation', 'rescheduled', 'cancelled', 'reminder_7d', 'reminder_1d', 'review_invitation', 'review_rejected') NOT NULL;

CREATE TABLE IF NOT EXISTS appointment_reviews (
  appointment_id BIGINT UNSIGNED NOT NULL,
  welcome TINYINT UNSIGNED NOT NULL,
  cleanliness TINYINT UNSIGNED NOT NULL,
  atmosphere TINYINT UNSIGNED NOT NULL,
  quality TINYINT UNSIGNED NOT NULL,
  review_text VARCHAR(1000) NOT NULL DEFAULT '',
  submitted_at DATETIME NOT NULL,
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  rejection_reason ENUM('inappropriate', 'spam', 'unrelated', 'commercial') NULL,
  salon_reply VARCHAR(1000) NOT NULL DEFAULT '',
  moderated_at DATETIME NULL,
  moderated_by BIGINT UNSIGNED NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (appointment_id),
  KEY appointment_reviews_queue (status, submitted_at, appointment_id),
  CONSTRAINT appointment_reviews_scores CHECK (welcome BETWEEN 1 AND 5 AND cleanliness BETWEEN 1 AND 5
    AND atmosphere BETWEEN 1 AND 5 AND quality BETWEEN 1 AND 5),
  CONSTRAINT appointment_reviews_appointment_fk FOREIGN KEY (appointment_id) REFERENCES appointments (id),
  CONSTRAINT appointment_reviews_moderator_fk FOREIGN KEY (moderated_by) REFERENCES accounts (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
