ALTER TABLE services ADD COLUMN catalog_version INT UNSIGNED NOT NULL DEFAULT 1;
ALTER TABLE salons ADD COLUMN waitlist_enabled BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS service_price_batches (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  salon_id BIGINT UNSIGNED NOT NULL,
  actor_id BIGINT UNSIGNED NOT NULL,
  operation ENUM('edit', 'set', 'delta', 'percent') NOT NULL,
  amount INT NOT NULL,
  request_key CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  request_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  changed_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY service_price_batches_request (salon_id, request_key),
  KEY service_price_batches_history (salon_id, id),
  CONSTRAINT service_price_batches_salon_fk FOREIGN KEY (salon_id) REFERENCES salons (id),
  CONSTRAINT service_price_batches_actor_fk FOREIGN KEY (actor_id) REFERENCES accounts (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS service_price_changes (
  batch_id BIGINT UNSIGNED NOT NULL,
  service_id BIGINT UNSIGNED NOT NULL,
  service_name VARCHAR(180) NOT NULL,
  old_price_dzd BIGINT UNSIGNED NOT NULL,
  new_price_dzd BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (batch_id, service_id),
  CONSTRAINT service_price_changes_batch_fk FOREIGN KEY (batch_id) REFERENCES service_price_batches (id),
  CONSTRAINT service_price_changes_service_fk FOREIGN KEY (service_id) REFERENCES services (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS waitlist_entries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  salon_id BIGINT UNSIGNED NOT NULL,
  client_id BIGINT UNSIGNED NOT NULL,
  requested_date DATE NOT NULL,
  staff_id BIGINT UNSIGNED NULL,
  joined_by_salon BOOLEAN NOT NULL,
  created_at DATETIME NOT NULL,
  mail_after DATETIME NULL,
  mail_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  notified_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY waitlist_salon (salon_id, requested_date, id),
  KEY waitlist_client (client_id, requested_date, id),
  KEY waitlist_queue (mail_after, id),
  KEY waitlist_expiry (requested_date),
  CONSTRAINT waitlist_entries_salon_fk FOREIGN KEY (salon_id) REFERENCES salons (id),
  CONSTRAINT waitlist_entries_client_fk FOREIGN KEY (client_id) REFERENCES client_profiles (account_id),
  CONSTRAINT waitlist_entries_staff_fk FOREIGN KEY (staff_id) REFERENCES staff_members (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS waitlist_services (
  entry_id BIGINT UNSIGNED NOT NULL,
  position TINYINT UNSIGNED NOT NULL,
  service_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (entry_id, position),
  UNIQUE KEY waitlist_services_unique (entry_id, service_id),
  CONSTRAINT waitlist_services_entry_fk FOREIGN KEY (entry_id) REFERENCES waitlist_entries (id) ON DELETE CASCADE,
  CONSTRAINT waitlist_services_service_fk FOREIGN KEY (service_id) REFERENCES services (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
