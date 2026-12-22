/** Shared by unit, database and browser tests. None of it is secret or used outside tests. */
export const testEnv = {
  DATABASE_URL: "postgres://crm:crm@127.0.0.1:5440/crm_test",
  APP_URL: "http://localhost:3101",
  AUTH_SECRET: "only-for-tests-only-for-tests-only-for-tests",
  COMPANY_EMAIL_DOMAIN: "abdallah-bakhit.com",
  SMTP_URL: "smtp://127.0.0.1:1035",
  MAIL_FROM: "test@abdallah-bakhit.com",
  STORAGE_DIR: "./test-results/storage",
  LEADS_TOKEN: "only-for-tests-only-for-tests",
};
