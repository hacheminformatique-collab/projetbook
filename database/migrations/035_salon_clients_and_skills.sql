CREATE TABLE IF NOT EXISTS salon_clients (
  salon_id BIGINT UNSIGNED NOT NULL,
  client_id BIGINT UNSIGNED NOT NULL,
  added_manually BOOLEAN NOT NULL DEFAULT FALSE,
  merged_into BIGINT UNSIGNED NULL,
  PRIMARY KEY (salon_id, client_id),
  KEY salon_clients_primary (salon_id, merged_into),
  CONSTRAINT salon_clients_salon_fk FOREIGN KEY (salon_id) REFERENCES salons (id) ON DELETE CASCADE,
  CONSTRAINT salon_clients_profile_fk FOREIGN KEY (client_id) REFERENCES client_profiles (account_id),
  CONSTRAINT salon_clients_merge_fk FOREIGN KEY (salon_id, merged_into) REFERENCES salon_clients (salon_id, client_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO salon_clients (salon_id, client_id)
SELECT DISTINCT b.salon_id, b.client_id FROM appointments b
INNER JOIN client_profiles c ON c.account_id = b.client_id
LEFT JOIN salon_clients sc ON sc.salon_id = b.salon_id AND sc.client_id = b.client_id
WHERE sc.client_id IS NULL;

CREATE TABLE IF NOT EXISTS staff_services (
  staff_id BIGINT UNSIGNED NOT NULL,
  service_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (staff_id, service_id),
  CONSTRAINT staff_services_member_fk FOREIGN KEY (staff_id) REFERENCES staff_members (id) ON DELETE CASCADE,
  CONSTRAINT staff_services_service_fk FOREIGN KEY (service_id) REFERENCES services (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
