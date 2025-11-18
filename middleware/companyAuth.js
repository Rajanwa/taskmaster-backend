// back/middleware/companyAuth.js - UPDATED FOR RENDER
import mysql from 'mysql2/promise';
import { getCompanyDbConfig } from '../utils/databaseConfig.js';

// Store connection pools by database name to reuse them
const connectionPools = new Map();

// Function to get or create connection pool for a database
const getConnectionPool = (databaseName) => {
  if (connectionPools.has(databaseName)) {
    return connectionPools.get(databaseName);
  }

  const poolConfig = getCompanyDbConfig(databaseName);
  const pool = mysql.createPool(poolConfig);

  connectionPools.set(databaseName, pool);
  return pool;
};

// Middleware to switch database based on company
const switchCompanyDatabase = async (req, res, next) => {
  const companyDatabase = req.headers['x-company-database'];

  if (!companyDatabase) {
    // For document routes that might not have company header, try to get from user context
    if (req.user && req.user.companyDatabase) {
      req.companyDatabase = req.user.companyDatabase;
    } else {
      console.log('⚠️ Company database not specified in headers, checking user context...');
      return res.status(400).json({ error: 'Company database not specified' });
    }
  } else {
    req.companyDatabase = companyDatabase;
  }

  try {
    // Get or create connection pool for the specific company database
    req.companyPool = getConnectionPool(req.companyDatabase);

    console.log(`✅ Using company database: ${req.companyDatabase}`);
    next();
  } catch (error) {
    console.error('❌ Database connection failed:', error.message);
    return res.status(500).json({ error: 'Database connection failed' });
  }
};

// UPDATED: Enhanced company access verification
const verifyCompanyAccess = async (req, res, next) => {
  const companyToken = req.headers['x-company-token'];
  const companyDatabase = req.headers['x-company-database'];

  console.log('🔐 Company Auth Check:', {
    hasCompanyToken: !!companyToken,
    companyDatabase: companyDatabase,
    hasUser: !!req.user
  });

  // If we have a company token, verify it
  if (companyToken) {
    try {
      const companyData = JSON.parse(Buffer.from(companyToken, 'base64').toString());

      // Verify token expiration (24 hours)
      const loginTime = new Date(companyData.loginTime);
      const currentTime = new Date();
      const hoursDiff = (currentTime - loginTime) / (1000 * 60 * 60);

      if (hoursDiff > 24) {
        return res.status(401).json({ error: 'Company token expired' });
      }

      // Add company data to request object
      req.company = {
        companyId: companyData.companyId,
        companyName: companyData.companyName,
        databaseName: companyData.databaseName,
        loginTime: companyData.loginTime
      };

      console.log(`✅ Company access verified via token: ${companyData.companyName}`);
      return next();
    } catch (error) {
      console.error('❌ Invalid company token:', error);
      return res.status(403).json({ error: 'Invalid company token' });
    }
  }

  // If no company token but we have company database and user is authenticated
  if (companyDatabase && req.user) {
    try {
      console.log(`🔍 Fetching company details for database: ${companyDatabase}`);

      // Fetch company details from main database
      const mainPool = mysql.createPool(getMainDbConfig());

      const [companies] = await mainPool.execute(
        'SELECT CompanyID, CompanyName FROM company_details WHERE DatabaseName = ?',
        [companyDatabase]
      );

      await mainPool.end();

      if (companies.length > 0) {
        req.company = {
          companyId: companies[0].CompanyID,
          companyName: companies[0].CompanyName,
          databaseName: companyDatabase
        };

        console.log(`✅ Company context set from database: ${companies[0].CompanyName}`);
        return next();
      } else {
        console.error('❌ Company not found for database:', companyDatabase);
        return res.status(400).json({ error: 'Company not found' });
      }
    } catch (error) {
      console.error('❌ Error fetching company details:', error);
      return res.status(500).json({ error: 'Failed to verify company access' });
    }
  }

  // If we reach here and user is authenticated, allow proceeding but log warning
  if (req.user) {
    console.log('⚠️ Company token not provided, proceeding without company context');
    // We'll still proceed but the route will need to handle missing company data
    return next();
  }

  console.error('❌ Company access token required');
  return res.status(401).json({ error: 'Company access token required' });
};

// Function to close all connection pools (useful for graceful shutdown)
const closeAllConnectionPools = async () => {
  for (const [databaseName, pool] of connectionPools.entries()) {
    try {
      await pool.end();
      console.log(`✅ Closed connection pool for: ${databaseName}`);
    } catch (error) {
      console.error(`❌ Error closing pool for ${databaseName}:`, error);
    }
  }
  connectionPools.clear();
};

export { switchCompanyDatabase, verifyCompanyAccess, closeAllConnectionPools };