CREATE TABLE IF NOT EXISTS client_favorites (
  client_id BIGINT UNSIGNED NOT NULL,
  salon_id BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (client_id, salon_id),
  CONSTRAINT client_favorites_client_fk FOREIGN KEY (client_id) REFERENCES client_profiles (account_id) ON DELETE CASCADE,
  CONSTRAINT client_favorites_salon_fk FOREIGN KEY (salon_id) REFERENCES salons (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
