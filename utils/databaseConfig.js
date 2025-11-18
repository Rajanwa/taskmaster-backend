// back/utils/databaseConfig.js
export const getDatabaseConfig = (databaseName = null) => {
  const isProduction = process.env.NODE_ENV === 'production';
  
  // Base configuration
  const baseConfig = {
    host: process.env.DB_HOST || '192.168.1.171',
    user: process.env.DB_USER || 'SRA',
    password: process.env.DB_PASSWORD || '123',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    acquireTimeout: 60000,
    timeout: 60000,
    reconnect: true
  };

  // Add database name if provided
  if (databaseName) {
    baseConfig.database = databaseName;
  }

  console.log(`🔧 Database config for ${databaseName || 'main'}:`, {
    host: baseConfig.host,
    user: baseConfig.user,
    database: baseConfig.database,
    environment: isProduction ? 'production' : 'development'
  });

  return baseConfig;
};

// For main database connection (task_master)
export const getMainDbConfig = () => {
  return {
    ...getDatabaseConfig(),
    database: 'task_master'
  };
};

// For company-specific database connection
export const getCompanyDbConfig = (databaseName) => {
  return getDatabaseConfig(databaseName);
};