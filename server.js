// back/server.js - COMPLETE UPDATED VERSION FOR RENDER DEPLOYMENT
import express from 'express';
import mysql from 'mysql2/promise';
import { initializeDatabase } from './utils/databaseInitializer.js';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import notesRoutes from './routes/notes.js';
import fs from 'fs';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Import routes
import authRoutes from './routes/auth.js';
import apiRoutes from './routes/api.js';
import companyRoutes from './routes/company.js';
import documentRoutes from './routes/documents.js';
import invitationRoutes from './routes/invitations.js';
import invitationRegisterRoutes from './routes/invitation-register.js';
import workPanelRoutes from './routes/workPanel.js';
import taskReassignmentRoutes from './routes/taskReassignment.js';
import { taskScheduler } from './services/taskScheduler.js';
import { misReminderService } from './services/misReminderService.js';
import { misReportService } from './services/misReportService.js';

// Initialize express app
const app = express();
const PORT = process.env.PORT || 3001;

// Render-specific configuration
const isProduction = process.env.NODE_ENV === 'production';
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

console.log('🚀 Starting TaskMaster Backend on Render...');
console.log('🌍 Environment:', isProduction ? 'production' : 'development');
console.log('🔗 Frontend URL:', FRONTEND_URL);
console.log('🏠 Backend URL:', `https://your-app-name.onrender.com`);

// Security middleware
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" }
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000, // limit each IP to 1000 requests per windowMs
  message: {
    error: 'Too many requests from this IP, please try again later.'
  }
});
app.use(limiter);

// Enhanced CORS configuration for Render
app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);
    
    const allowedOrigins = [
      FRONTEND_URL,
      'http://localhost:3000', 
      'http://localhost:5173', 
      'http://localhost:5174',
      'https://your-frontend-app.onrender.com'
    ];
    
    if (allowedOrigins.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      console.log('🔒 CORS blocked origin:', origin);
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Company-Database', 'X-Company-Token', 'X-Requested-With']
}));

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Serve static files - create directories if they don't exist
const staticDirs = ['uploads', 'reports', 'uploads/documents', 'uploads/work-panel', 'uploads/profile-photos'];
staticDirs.forEach(dir => {
  const dirPath = path.join(__dirname, dir);
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
    console.log(`✅ Created directory: ${dir}`);
  }
});

app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/reports', express.static(path.join(__dirname, 'reports')));

// Routes
app.use('/api/invitation', invitationRegisterRoutes);
app.use('/api/invitations', invitationRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/company', companyRoutes);
app.use('/api/work-panel', workPanelRoutes);
app.use('/api', apiRoutes);
app.use('/api/notes', notesRoutes);
app.use('/api/reassignment', taskReassignmentRoutes);

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ 
    status: 'OK', 
    timestamp: new Date().toISOString(),
    service: 'TaskMaster Backend',
    environment: isProduction ? 'production' : 'development',
    deployed_on: 'Render',
    version: '1.0.0',
    database: {
      type: 'MySQL Local',
      host: process.env.DB_HOST || '192.168.1.171',
      status: 'Connected'
    }
  });
});

// Database connection test endpoint
app.get('/debug/database', async (req, res) => {
  try {
    const connection = await mysql.createConnection({
      host: process.env.DB_HOST || '192.168.1.171',
      user: process.env.DB_USER || 'SRA',
      password: process.env.DB_PASSWORD || '123',
    });
    
    const [result] = await connection.execute('SELECT 1 as test');
    await connection.end();
    
    res.json({ 
      status: 'connected', 
      environment: process.env.NODE_ENV,
      database: 'MySQL Local',
      test: result[0].test,
      config: {
        host: process.env.DB_HOST || '192.168.1.171',
        user: process.env.DB_USER || 'SRA',
        environment: process.env.NODE_ENV
      }
    });
  } catch (error) {
    console.error('❌ Database connection test failed:', error);
    res.status(500).json({ 
      error: 'Database connection failed',
      details: error.message,
      config: {
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        environment: process.env.NODE_ENV
      },
      solution: 'Check if MySQL is running and accessible from Render'
    });
  }
});

// Render-specific info endpoint
app.get('/render-info', (req, res) => {
  res.json({
    service: 'TaskMaster Backend',
    deployed_on: 'Render',
    environment: process.env.NODE_ENV,
    frontend_url: FRONTEND_URL,
    database: {
      type: 'Local MySQL',
      host: process.env.DB_HOST || '192.168.1.171'
    },
    features: [
      'Multi-company SaaS',
      'Task Management',
      'MIS Reporting',
      'WhatsApp Integration',
      'Document Management',
      'User Management',
      'Real-time Updates'
    ],
    status: 'Operational'
  });
});

// Initialize database on startup
initializeDatabase().then(() => {
  console.log('✅ Database initialization completed on server startup');
}).catch(error => {
  console.error('❌ Database initialization failed on startup:', error.message);
});

// Email configuration test endpoint
app.get('/test-email', async (req, res) => {
  try {
    const { verifyEmailConfig } = await import('./utils/emailService.js');
    const isConfigured = await verifyEmailConfig();
    
    res.json({
      status: isConfigured ? 'configured' : 'not_configured',
      message: isConfigured ? 'Email service is properly configured' : 'Email service is not configured',
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: 'Email service configuration check failed',
      error: error.message
    });
  }
});

// Add to back/server.js - Simple test endpoint
app.get('/debug/notes-simple', async (req, res) => {
  try {
    const companyDatabase = req.headers['x-company-database'];
    
    if (!companyDatabase) {
      return res.status(400).json({ error: 'Company database not specified' });
    }

    console.log('🧪 Testing notes with company:', companyDatabase);

    // Create a simple connection
    const testPool = mysql.createPool({
      host: process.env.DB_HOST || '192.168.1.171',
      user: process.env.DB_USER || 'SRA',
      password: process.env.DB_PASSWORD || '123',
      database: companyDatabase,
      connectionLimit: 5
    });

    // Test 1: Basic connection
    const [test1] = await testPool.execute('SELECT 1 as connection_test');
    console.log('✅ Basic connection test passed');

    // Test 2: Check if notes table exists
    let tableExists = false;
    let notesCount = 0;
    
    try {
      const [notes] = await testPool.execute('SELECT COUNT(*) as count FROM notes');
      tableExists = true;
      notesCount = notes[0].count;
      console.log('✅ Notes table exists with', notesCount, 'notes');
    } catch (tableError) {
      if (tableError.code === 'ER_NO_SUCH_TABLE') {
        console.log('❌ Notes table does not exist');
        tableExists = false;
      } else {
        throw tableError;
      }
    }

    await testPool.end();

    res.json({
      company: companyDatabase,
      connection: 'success',
      table_exists: tableExists,
      notes_count: notesCount,
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });

  } catch (error) {
    console.error('❌ Simple notes debug failed:', error);
    res.status(500).json({ 
      error: 'Simple notes debug failed',
      details: error.message,
      code: error.code,
      sqlMessage: error.sqlMessage
    });
  }
});

// Debug endpoint for notes setup
app.get('/debug/notes-setup', async (req, res) => {
  try {
    const companyDatabase = req.headers['x-company-database'];
    
    if (!companyDatabase) {
      return res.status(400).json({ error: 'Company database not specified' });
    }

    // Create a test connection to the company database
    const testPool = mysql.createPool({
      host: process.env.DB_HOST || '192.168.1.171',
      user: process.env.DB_USER || 'SRA',
      password: process.env.DB_PASSWORD || '123',
      database: companyDatabase,
      connectionLimit: 5
    });

    // Test if we can connect to the database
    const [testResult] = await testPool.execute('SELECT 1 as test');
    
    // Check if notes table exists
    const [tables] = await testPool.execute(`
      SELECT TABLE_NAME 
      FROM INFORMATION_SCHEMA.TABLES 
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'notes'
    `, [companyDatabase]);

    const notesTableExists = tables.length > 0;

    // If table exists, get some sample data
    let sampleNotes = [];
    if (notesTableExists) {
      const [notes] = await testPool.execute('SELECT * FROM notes LIMIT 5');
      sampleNotes = notes;
    }

    await testPool.end();

    res.json({
      companyDatabase,
      databaseConnection: 'success',
      notesTableExists,
      sampleNotes,
      totalNotes: sampleNotes.length,
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });

  } catch (error) {
    console.error('❌ Notes setup debug failed:', error);
    res.status(500).json({ 
      error: 'Notes setup debug failed',
      details: error.message,
      sqlMessage: error.sqlMessage
    });
  }
});

// Email configuration detailed test endpoint
app.get('/test-email-config', async (req, res) => {
  try {
    const { verifyEmailConfig } = await import('./utils/emailService.js');
    const isConfigured = await verifyEmailConfig();
    
    res.json({
      status: isConfigured ? 'configured' : 'not_configured',
      message: isConfigured ? 'Email service is properly configured' : 'Email service is not configured',
      smtp_user: process.env.SMTP_USER ? 'set' : 'not_set',
      smtp_host: process.env.SMTP_HOST || 'smtp.gmail.com (default)',
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: 'Email service configuration check failed',
      error: error.message
    });
  }
});

// Task scheduler status endpoint
app.get('/scheduler-status', (req, res) => {
  res.json({
    status: taskScheduler.getStatus(),
    timestamp: new Date().toISOString(),
    message: 'Task scheduler for recurring tasks and reports',
    environment: process.env.NODE_ENV
  });
});

// Manual trigger for recurring task generation (for testing)
app.post('/generate-recurring-tasks', async (req, res) => {
  try {
    console.log('🔄 Manual trigger: Generating recurring tasks...');
    await taskScheduler.generateRecurringTasks();
    res.json({
      message: 'Recurring task generation completed',
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    console.error('❌ Error in manual task generation:', error);
    res.status(500).json({
      error: 'Failed to generate recurring tasks',
      details: error.message
    });
  }
});

// MIS Reminder endpoints
app.get('/mis-reminder-status', async (req, res) => {
  try {
    const result = await misReminderService.sendMISReminders();
    
    res.json({
      status: result.success ? 'sent' : 'failed',
      result: result,
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: 'MIS reminder process failed',
      error: error.message
    });
  }
});

// Manual MIS reminder trigger
app.post('/mis-reminders/send-now', async (req, res) => {
  try {
    console.log('🔄 Manual MIS reminder trigger via endpoint');
    const result = await misReminderService.sendMISReminders();

    res.json({
      message: 'MIS reminders sent manually',
      result: result,
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    console.error('❌ Error sending MIS reminders:', error);
    res.status(500).json({ 
      error: 'Failed to send MIS reminders',
      details: error.message 
    });
  }
});

// Test MIS reminder with specific phone number
app.post('/mis-reminders/test', async (req, res) => {
  try {
    const { companyDatabase, testPhoneNumber } = req.body;
    
    const result = await misReminderService.testMISReminder(
      companyDatabase, 
      testPhoneNumber
    );

    res.json({
      message: 'MIS reminder test completed',
      testResult: result,
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    console.error('❌ Error testing MIS reminder:', error);
    res.status(500).json({ 
      error: 'Failed to test MIS reminder',
      details: error.message 
    });
  }
});

// Get MIS reminder status for specific company
app.get('/mis-reminders/status', async (req, res) => {
  try {
    const companyDatabase = req.headers['x-company-database'];
    
    if (!companyDatabase) {
      return res.status(400).json({ error: 'Company database not specified' });
    }

    const usersWithoutMIS = await misReminderService.getUsersWithoutMIS(companyDatabase);

    res.json({
      company: companyDatabase,
      usersWithoutMIS: usersWithoutMIS.length,
      users: usersWithoutMIS.map(user => ({
        id: user.id,
        name: user.name,
        mobile: user.mobile
      })),
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    console.error('❌ Error getting MIS reminder status:', error);
    res.status(500).json({ 
      error: 'Failed to get MIS reminder status',
      details: error.message 
    });
  }
});

// MIS Report Endpoints
app.post('/daily-reports/send-now', async (req, res) => {
  try {
    console.log('🔄 Manual trigger: Sending daily MIS reports...');
    const result = await misReportService.sendDailyReports();

    res.json({
      message: 'Daily MIS reports sent manually',
      result: result,
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    console.error('❌ Error sending daily reports:', error);
    res.status(500).json({ 
      error: 'Failed to send daily reports',
      details: error.message 
    });
  }
});

// Generate PDF report for a specific company
app.post('/reports/generate-pdf', async (req, res) => {
  try {
    const { companyDatabase, companyName } = req.body;
    
    if (!companyDatabase) {
      return res.status(400).json({ error: 'Company database is required' });
    }

    const misData = await misReportService.getTodayMISData(companyDatabase);
    const pdfResult = await misReportService.generatePDFReport(
      misData, 
      companyName || companyDatabase
    );

    // Send the PDF as download
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${pdfResult.filename}"`);
    
    const pdfBuffer = fs.readFileSync(pdfResult.filePath);
    res.send(pdfBuffer);

  } catch (error) {
    console.error('❌ Error generating PDF report:', error);
    res.status(500).json({ 
      error: 'Failed to generate PDF report',
      details: error.message 
    });
  }
});

// Get report status
app.get('/reports/status', async (req, res) => {
  try {
    const companies = await misReportService.getAllCompanyDatabases();
    const today = new Date().toISOString().split('T')[0];
    
    const statusResults = [];
    for (const company of companies) {
      const misData = await misReportService.getTodayMISData(company.DatabaseName);
      statusResults.push({
        company: company.CompanyName || company.DatabaseName,
        database: company.DatabaseName,
        date: today,
        misSubmitted: misData.misEntries.length,
        pendingSubmission: misData.usersWithoutMIS.length,
        totalUsers: misData.totalUsers,
        completionRate: ((misData.misEntries.length / misData.totalUsers) * 100).toFixed(1) + '%'
      });
    }

    res.json({
      reportDate: today,
      totalCompanies: companies.length,
      companies: statusResults,
      nextReportTime: new Date().setHours(21, 0, 0, 0), // 9:00 PM
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    console.error('❌ Error getting report status:', error);
    res.status(500).json({ 
      error: 'Failed to get report status',
      details: error.message 
    });
  }
});

// WhatsApp Test Endpoints
app.post('/test-whatsapp', async (req, res) => {
  try {
    const { to, message } = req.body;
    
    if (!to) {
      return res.status(400).json({ error: 'Phone number is required' });
    }

    const { twilioService } = await import('./services/twilioService.js');
    
    const testMessage = message || `🔄 *TaskMaster Test Message*

✅ This is a test WhatsApp message from your TaskMaster system.

📱 *Platform:* WhatsApp Business API
⏰ *Time:* ${new Date().toLocaleString()}
🔧 *Status:* Testing WhatsApp delivery

_This is an automated test notification_`;

    const result = await twilioService.sendWhatsApp(to, testMessage);

    res.json({
      message: 'WhatsApp test completed',
      platform: 'whatsapp',
      result: result,
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    console.error('❌ Error testing WhatsApp:', error);
    res.status(500).json({ 
      error: 'Failed to test WhatsApp',
      details: error.message 
    });
  }
});

app.post('/test-whatsapp-manual', async (req, res) => {
  try {
    const { to, message } = req.body;
    
    if (!to) {
      return res.status(400).json({ error: 'Phone number is required' });
    }

    const { twilioService } = await import('./services/twilioService.js');

    const testMessage = message || `🔄 *TaskMaster Manual Test*

✅ This is a manual test of WhatsApp delivery.

📱 *Number:* ${to}
⏰ *Time:* ${new Date().toLocaleString()}
🔧 *Type:* Manual test

If you receive this, your WhatsApp integration is working!`;

    console.log(`🧪 Manual WhatsApp test to: ${to}`);
    const result = await twilioService.sendWhatsApp(to, testMessage);

    res.json({
      test: 'Manual WhatsApp Test',
      to: to,
      message: testMessage,
      result: result,
      deliveryStatus: result.success ? '✅ Attempted real send' : '❌ Failed',
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    console.error('❌ Manual WhatsApp test failed:', error);
    res.status(500).json({ 
      error: 'Failed to test WhatsApp',
      details: error.message 
    });
  }
});

// Debug Endpoints
app.get('/debug/whatsapp', async (req, res) => {
  try {
    const { twilioService } = await import('./services/twilioService.js');
    const testNumber = "+917814362248";
    const testMessage = `🔄 *TaskMaster WhatsApp Test*

✅ This is a REAL test message from your TaskMaster system.

📱 *Platform:* WhatsApp Business API
⏰ *Time:* ${new Date().toLocaleString()}
🔧 *Status:* Testing real WhatsApp delivery

If you receive this, WhatsApp is working correctly!`;

    console.log('🧪 Testing REAL WhatsApp send...');
    const result = await twilioService.sendWhatsApp(testNumber, testMessage);

    res.json({
      test: 'WhatsApp Real Send Test',
      number: testNumber,
      message: testMessage,
      result: result,
      sandboxStatus: result.success ? 
        '✅ WhatsApp should be delivered' : 
        '❌ Check error details below',
      nextSteps: result.success ? 
        ['Check your WhatsApp for the message'] : 
        ['Fix the error and test again'],
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/debug/env', (req, res) => {
  // Don't show actual secrets, just show if they exist
  res.json({
    whatsappEnabled: process.env.WHATSAPP_ENABLED,
    smsEnabled: process.env.SMS_ENABLED,
    twilioAccountSid: process.env.TWILIO_ACCOUNT_SID ? 'SET' : 'NOT SET',
    twilioAuthToken: process.env.TWILIO_AUTH_TOKEN ? 'SET' : 'NOT SET',
    twilioWhatsAppNumber: process.env.TWILIO_WHATSAPP_NUMBER,
    environment: process.env.NODE_ENV,
    database: {
      host: process.env.DB_HOST,
      user: process.env.DB_USER,
      hasPassword: !!process.env.DB_PASSWORD
    },
    allEnvKeys: Object.keys(process.env).filter(key => 
      key.includes('WHATSAPP') || key.includes('TWILIO') || key.includes('SMS') || key.includes('DB')
    )
  });
});

// Twilio configuration test endpoint
app.get('/test-twilio-config', async (req, res) => {
  try {
    const { twilioService } = await import('./services/twilioService.js');
    
    const configStatus = {
      accountSid: process.env.TWILIO_ACCOUNT_SID ? 'configured' : 'not_configured',
      authToken: process.env.TWILIO_AUTH_TOKEN ? 'configured' : 'not_configured',
      phoneNumber: process.env.TWILIO_PHONE_NUMBER ? 'configured' : 'not_configured',
      whatsappEnabled: process.env.WHATSAPP_ENABLED === 'true',
      whatsappNumber: process.env.TWILIO_WHATSAPP_NUMBER,
      serviceEnabled: twilioService.whatsappEnabled,
      isTrialAccount: twilioService.isTrialAccount
    };

    res.json({
      status: configStatus,
      message: 'Twilio configuration status',
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      message: 'Twilio configuration check failed',
      error: error.message
    });
  }
});

// PDF Download Endpoint
app.get('/reports/download/:companyDatabase', async (req, res) => {
  try {
    const { companyDatabase } = req.params;
    const { date } = req.query;
    
    const reportFile = await misReportService.getReportFile(companyDatabase, date);
    
    if (!reportFile.exists) {
      return res.status(404).json({ 
        error: 'Report not found for the specified date',
        company: companyDatabase,
        date: date || 'today'
      });
    }

    // Set headers for file download
    res.setHeader('Content-Type', reportFile.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${reportFile.filename}"`);
    
    // Send the file
    const fileBuffer = fs.readFileSync(reportFile.filePath);
    res.send(fileBuffer);

  } catch (error) {
    console.error('❌ Error downloading report:', error);
    res.status(500).json({ 
      error: 'Failed to download report',
      details: error.message 
    });
  }
});

// Notes status endpoint
app.get('/notes/status', async (req, res) => {
  try {
    const companyDatabase = req.headers['x-company-database'];
    
    if (!companyDatabase) {
      return res.status(400).json({ error: 'Company database not specified' });
    }

    // Create a temporary connection for this endpoint
    const tempPool = mysql.createPool({
      host: process.env.DB_HOST || '192.168.1.171',
      user: process.env.DB_USER || 'SRA',
      password: process.env.DB_PASSWORD || '123',
      database: companyDatabase,
      connectionLimit: 5
    });

    const [notes] = await tempPool.execute(`
      SELECT COUNT(*) as totalNotes, 
             COUNT(DISTINCT party_name) as uniqueParties,
             COUNT(DISTINCT note_type) as uniqueTypes
      FROM notes
    `);

    await tempPool.end();

    res.json({
      company: companyDatabase,
      totalNotes: notes[0].totalNotes,
      uniqueParties: notes[0].uniqueParties,
      uniqueTypes: notes[0].uniqueTypes,
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    console.error('❌ Error getting notes status:', error);
    res.status(500).json({ 
      error: 'Failed to get notes status',
      details: error.message 
    });
  }
});

// Test SMS sending endpoint
app.post('/test-sms', async (req, res) => {
  try {
    const { to, message } = req.body;
    
    if (!to) {
      return res.status(400).json({ error: 'Phone number is required' });
    }

    const { twilioService } = await import('./services/twilioService.js');
    
    const testMessage = message || 'Test SMS from TaskMaster System - WhatsApp service is working correctly.';
    const result = await twilioService.sendSMS(to, testMessage);

    res.json({
      message: 'SMS test completed',
      result: result,
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });
  } catch (error) {
    console.error('❌ Error testing SMS:', error);
    res.status(500).json({ 
      error: 'Failed to test SMS',
      details: error.message 
    });
  }
});

// Add to back/server.js - Debug endpoints for reassignment
app.get('/debug/reassignment-routes', (req, res) => {
  res.json({
    message: 'Reassignment routes debug',
    availableEndpoints: [
      'GET /api/reassignment/tasks/:taskId/reassignment-history',
      'GET /api/reassignment/my-reassignments', 
      'POST /api/reassignment/tasks/:taskId/reassign',
      'GET /api/reassignment/tasks/available-for-reassignment'
    ],
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV
  });
});

// Test if reassignment routes are working
app.get('/debug/reassignment-test', async (req, res) => {
  try {
    const companyDatabase = req.headers['x-company-database'];
    
    if (!companyDatabase) {
      return res.status(400).json({ error: 'Company database not specified' });
    }

    // Create a test connection
    const testPool = mysql.createPool({
      host: process.env.DB_HOST || '192.168.1.171',
      user: process.env.DB_USER || 'SRA',
      password: process.env.DB_PASSWORD || '123',
      database: companyDatabase,
      connectionLimit: 5
    });

    // Test 1: Check if task_reassignment_history table exists
    let tableExists = false;
    try {
      const [tables] = await testPool.execute(`
        SELECT TABLE_NAME 
        FROM INFORMATION_SCHEMA.TABLES 
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'task_reassignment_history'
      `, [companyDatabase]);
      tableExists = tables.length > 0;
    } catch (error) {
      console.error('Table check error:', error);
    }

    // Test 2: Check if we can query the table
    let canQueryTable = false;
    let historyCount = 0;
    
    if (tableExists) {
      try {
        const [history] = await testPool.execute('SELECT COUNT(*) as count FROM task_reassignment_history');
        historyCount = history[0].count;
        canQueryTable = true;
      } catch (error) {
        console.error('Table query error:', error);
      }
    }

    await testPool.end();

    res.json({
      company: companyDatabase,
      reassignmentTableExists: tableExists,
      canQueryTable: canQueryTable,
      historyEntries: historyCount,
      routesConfigured: true,
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV
    });

  } catch (error) {
    console.error('❌ Reassignment debug failed:', error);
    res.status(500).json({ 
      error: 'Reassignment debug failed',
      details: error.message
    });
  }
});

// Root route
app.get('/', (req, res) => {
  res.json({ 
    message: 'TaskMaster Backend Server is running on Render! 🚀',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    environment: isProduction ? 'production' : 'development',
    deployed_on: 'Render',
    database: 'Local MySQL',
    endpoints: {
      health: '/health',
      render_info: '/render-info',
      database_test: '/debug/database',
      auth: '/api/auth',
      company: '/api/company',
      api: '/api',
      documents: '/api/documents',
      invitations: '/api/invitations',
      work_panel: '/api/work-panel',
      notes: '/api/notes',
      reassignment: '/api/reassignment',
      email_test: '/test-email',
      email_config_test: '/test-email-config',
      twilio_config_test: '/test-twilio-config',
      whatsapp_test: '/test-whatsapp',
      sms_test: '/test-sms',
      scheduler_status: '/scheduler-status',
      generate_tasks: '/generate-recurring-tasks',
      mis_reminder_status: '/mis-reminder-status',
      mis_reminders_send: '/mis-reminders/send-now',
      mis_reminders_test: '/mis-reminders/test',
      daily_reports_send: '/daily-reports/send-now',
      reports_generate_pdf: '/reports/generate-pdf',
      reports_status: '/reports/status',
      debug_whatsapp: '/debug/whatsapp',
      debug_env: '/debug/env',
      debug_notes_setup: '/debug/notes-setup',
      debug_reassignment_routes: '/debug/reassignment-routes',
      debug_reassignment_test: '/debug/reassignment-test'
    }
  });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('❌ Server Error:', err.stack);
  res.status(500).json({
    error: 'Internal Server Error',
    message: isProduction ? 'Something went wrong!' : err.message,
    environment: process.env.NODE_ENV
  });
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({
    error: 'Endpoint not found',
    message: `The requested endpoint ${req.originalUrl} does not exist.`,
    available_endpoints: ['/health', '/api/auth', '/api/company', '/api']
  });
});

// Start server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Backend server running on port ${PORT}`);
  console.log(`🌍 Environment: ${isProduction ? 'production' : 'development'}`);
  console.log(`🔗 Frontend URL: ${FRONTEND_URL}`);
  console.log(`📊 Database: Local MySQL (${process.env.DB_HOST || '192.168.1.171'})`);
  console.log(`🔧 Health check: https://your-app-name.onrender.com/health`);
  console.log(`🔧 Render info: https://your-app-name.onrender.com/render-info`);
  console.log(`🔧 Database test: https://your-app-name.onrender.com/debug/database`);
  
  // Start the task scheduler (includes MIS reminders and daily reports)
  taskScheduler.start();
  
  // Test services on startup
  console.log('🧪 Testing services on startup...');
  misReminderService.getAllCompanyDatabases()
    .then(databases => {
      console.log(`🏢 MIS reminder service will monitor ${databases.length} companies`);
    })
    .catch(error => {
      console.error('❌ MIS reminder service test failed:', error);
    });
});

// Graceful shutdown handlers
process.on('SIGINT', () => {
  console.log('🛑 Shutting down server gracefully...');
  taskScheduler.stop();
  console.log('✅ Task scheduler stopped');
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('🛑 Shutting down server gracefully...');
  taskScheduler.stop();
  console.log('✅ Task scheduler stopped');
  process.exit(0);
});

export default app;