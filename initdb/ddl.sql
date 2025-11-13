-- ============================================
-- 이커머스 시스템 DDL
-- ============================================
use develop;

--  ANCHOR Users Table: 사용자 정보 및 잔액 관리
CREATE TABLE users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    balance DECIMAL(13, 0) NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_id (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================