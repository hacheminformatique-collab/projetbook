ALTER TABLE salon_clients
  ADD COLUMN deleted_at DATETIME NULL,
  ADD KEY salon_clients_deleted (salon_id, deleted_at);

CREATE TABLE IF NOT EXISTS salon_client_fields (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  salon_id BIGINT UNSIGNED NOT NULL,
  label VARCHAR(80) NOT NULL,
  field_type ENUM('text', 'date', 'yes_no') NOT NULL,
  is_required BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (id),
  UNIQUE KEY client_field_salon_id (salon_id, id),
  UNIQUE KEY client_field_label (salon_id, label),
  CONSTRAINT client_field_salon_fk FOREIGN KEY (salon_id) REFERENCES salons (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS salon_client_values (
  salon_id BIGINT UNSIGNED NOT NULL,
  client_id BIGINT UNSIGNED NOT NULL,
  field_id BIGINT UNSIGNED NOT NULL,
  field_value VARCHAR(255) NOT NULL,
  PRIMARY KEY (salon_id, client_id, field_id),
  CONSTRAINT client_value_client_fk FOREIGN KEY (salon_id, client_id) REFERENCES salon_clients (salon_id, client_id) ON DELETE CASCADE,
  CONSTRAINT client_value_field_fk FOREIGN KEY (salon_id, field_id) REFERENCES salon_client_fields (salon_id, id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE services
  ADD COLUMN display_order INT UNSIGNED NULL,
  ADD COLUMN agenda_color CHAR(7) NULL;

ALTER TABLE staff_members
  ADD COLUMN display_order INT UNSIGNED NULL,
  ADD COLUMN agenda_color CHAR(7) NULL;
