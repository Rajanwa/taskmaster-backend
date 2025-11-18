// routes/auth.js - FIXED REGISTRATION ROUTE
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { switchCompanyDatabase } from '../middleware/companyAuth.js';
import { verifyInvitationToken } from './invitations.js';

import multer from 'multer';
import path from 'path';
import fs from 'fs';

const router = express.Router();

const JWT_SECRET = 'your-jwt-secret-key-change-in-production';

// Configure multer for file uploads during registration
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = 'uploads/documents';
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const timestamp = Date.now();
    const fileExtension = path.extname(file.originalname);
    const filename = `register_${timestamp}${fileExtension}`;
    cb(null, filename);
  }
});

const fileFilter = (req, file, cb) => {
  const allowedMimes = {
    'image/jpeg': true,
    'image/jpg': true,
    'image/png': true,
    'image/gif': true,
    'application/pdf': true
  };
  
  if (allowedMimes[file.mimetype]) {
    cb(null, true);
  } else {
    cb(new Error('Invalid file type. Only JPEG, PNG, GIF, and PDF files are allowed.'), false);
  }
};

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
  },
  fileFilter: fileFilter
});

// Apply company database switching to all auth routes
router.use(switchCompanyDatabase);

// Test database connection
router.get('/test', async (req, res) => {
  try {
    const [rows] = await req.companyPool.execute('SELECT 1 as test');
    res.json({ 
      message: '✅ Auth API is working!', 
      database: 'Connected successfully',
      test: rows[0].test 
    });
  } catch (error) {
    res.status(500).json({ error: 'Database connection failed: ' + error.message });
  }
});

// Register route - FIXED JSON RESPONSE
// routes/auth.js - FIXED REGISTRATION ROUTE
router.post('/register', upload.fields([
  { name: 'profile_photo', maxCount: 1 },
  { name: 'pan_card', maxCount: 1 },
  { name: 'aadhar_card', maxCount: 1 }
]), async (req, res) => {
  try {
    console.log('👤 User registration request with documents:', {
      body: req.body,
      files: req.files ? Object.keys(req.files) : 'No files'
    });
    
    const { name, email, mobile, userId, password, role = 'user', pan_card_number, aadhar_card_number } = req.body;
    const files = req.files;

    // Validate input
    if (!name || !email || !mobile || !userId || !password) {
      return res.status(400).json({ 
        error: 'All fields are required: name, email, mobile, userId, and password' 
      });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long' });
    }

    // Validate mobile number format
    const mobileRegex = /^[0-9]{10}$/;
    if (!mobileRegex.test(mobile)) {
      return res.status(400).json({ error: 'Mobile number must be 10 digits' });
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ error: 'Invalid email format' });
    }

    // Validate PAN card number if provided
    if (pan_card_number && !/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(pan_card_number)) {
      return res.status(400).json({ error: 'Invalid PAN card number format' });
    }

    // Validate Aadhar card number if provided
    if (aadhar_card_number && !/^\d{12}$/.test(aadhar_card_number)) {
      return res.status(400).json({ error: 'Invalid Aadhar card number format' });
    }

    // Check if user already exists with email or user ID
    const [existingUsers] = await req.companyPool.execute(
      'SELECT id FROM users WHERE email = ? OR user_id = ?',
      [email, userId]
    );

    if (existingUsers.length > 0) {
      return res.status(400).json({ error: 'User with this email or user ID already exists' });
    }

    // Hash password
    const saltRounds = 10;
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    // Prepare document URLs
    let profile_photo_url = null;
    let pan_card_url = null;
    let aadhar_card_url = null;

    // Handle uploaded files
    if (files) {
      if (files.profile_photo) {
        profile_photo_url = `/uploads/documents/${files.profile_photo[0].filename}`;
      }
      if (files.pan_card) {
        pan_card_url = `/uploads/documents/${files.pan_card[0].filename}`;
      }
      if (files.aadhar_card) {
        aadhar_card_url = `/uploads/documents/${files.aadhar_card[0].filename}`;
      }
    }

    // Create user with document fields
    const [result] = await req.companyPool.execute(
      `INSERT INTO users 
       (name, email, mobile, user_id, password, role, 
        profile_photo_url, pan_card_url, aadhar_card_url, 
        pan_card_number, aadhar_card_number, createdAt) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        name, email, mobile, userId, hashedPassword, role,
        profile_photo_url, pan_card_url, aadhar_card_url,
        pan_card_number || null, aadhar_card_number || null
      ]
    );

    // Generate JWT token - FIXED: Use simple response without complex parsing
    const token = jwt.sign(
      { 
        userId: result.insertId, 
        userCustomId: userId,
        email: email, 
        role: role,
        name: name
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    // Get the created user with document fields
    // In the registration route, update the SELECT query after user creation:
const [users] = await req.companyPool.execute(
  `SELECT id, user_id, name, email, mobile, role, status, permissions,
          profile_photo_url, pan_card_url, aadhar_card_url,
          pan_card_number, aadhar_card_number, documents_updated_at,
          createdAt 
   FROM users WHERE id = ?`,
  [result.insertId]
);

    const user = users[0];

    // Parse permissions safely
    let userPermissions = {
      canAccessTasks: true,
      canAccessMIS: true,
      canAccessLeave: true,
      canSubmitReports: true,
      canViewDashboard: true
    };

    if (user.permissions) {
      try {
        let parsed = user.permissions;
        if (typeof parsed === 'string') {
          parsed = JSON.parse(parsed);
          if (typeof parsed === 'string') {
            parsed = JSON.parse(parsed);
          }
        }
        userPermissions = { ...userPermissions, ...parsed };
      } catch (error) {
        console.error('Error parsing permissions during registration:', error);
      }
    }

    console.log('✅ User registered successfully with documents:', {
      id: user.id,
      email: user.email,
      documents: {
        profile_photo: !!user.profile_photo_url,
        pan_card: !!user.pan_card_url,
        aadhar_card: !!user.aadhar_card_url
      }
    });
    

// back/routes/auth.js - UPDATED REGISTRATION WITH INVITATION

router.post('/register-with-invitation', upload.fields([
  { name: 'profile_photo', maxCount: 1 },
  { name: 'pan_card', maxCount: 1 },
  { name: 'aadhar_card', maxCount: 1 }
]), async (req, res) => {
  let companyPool;
  try {
    const { token, name, mobile, password, pan_card_number, aadhar_card_number } = req.body;
    const files = req.files;

    console.log('👤 Registration with invitation:', { token, name, mobile });

    // Verify invitation token
    let decodedToken;
    try {
      decodedToken = verifyInvitationToken(token);
    } catch (error) {
      return res.status(400).json({ error: 'Invalid or expired invitation token' });
    }

    const { email, companyId, invitedBy } = decodedToken;

    // Validate required fields
    if (!name || !mobile || !password) {
      return res.status(400).json({ 
        error: 'Name, mobile, and password are required' 
      });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long' });
    }

    // Validate mobile number format
    const mobileRegex = /^[0-9]{10}$/;
    if (!mobileRegex.test(mobile)) {
      return res.status(400).json({ error: 'Mobile number must be 10 digits' });
    }

    // Get company database name from main database
    const mainPool = mysql.createPool({
      host: '192.168.1.171',
      user: 'SRA',
      password: '123',
      
      database: 'task_master' 
    });

    const [companies] = await mainPool.execute(
      'SELECT DatabaseName FROM company_details WHERE CompanyID = ?',
      [companyId]
    );
    
    await mainPool.end();

    if (companies.length === 0) {
      return res.status(400).json({ error: 'Company not found' });
    }

    const databaseName = companies[0].DatabaseName;

    // Create connection to the specific company database
    companyPool = mysql.createPool({
      host: '192.168.1.171',
      user: 'SRA',
      password: '123',
      
      database: databaseName,
      connectionLimit: 5
    });

    // Check if user already exists with this email
    const [existingUsers] = await companyPool.execute(
      'SELECT id FROM users WHERE email = ?',
      [email]
    );

    if (existingUsers.length > 0) {
      return res.status(400).json({ error: 'User with this email already exists' });
    }

    // Generate user ID
    const userId = `USER${Date.now().toString().slice(-6)}`;

    // Hash password
    const saltRounds = 10;
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    // Prepare document URLs
    let profile_photo_url = null;
    let pan_card_url = null;
    let aadhar_card_url = null;

    // Handle uploaded files
    if (files) {
      if (files.profile_photo) {
        profile_photo_url = `/uploads/documents/${files.profile_photo[0].filename}`;
      }
      if (files.pan_card) {
        pan_card_url = `/uploads/documents/${files.pan_card[0].filename}`;
      }
      if (files.aadhar_card) {
        aadhar_card_url = `/uploads/documents/${files.aadhar_card[0].filename}`;
      }
    }

    // Create user with invitation data
    const [result] = await companyPool.execute(
      `INSERT INTO users 
       (name, email, mobile, user_id, password, role, status,
        profile_photo_url, pan_card_url, aadhar_card_url, 
        pan_card_number, aadhar_card_number, invited_by, createdAt) 
       VALUES (?, ?, ?, ?, ?, 'user', 'active', ?, ?, ?, ?, ?, ?, NOW())`,
      [
        name, email, mobile, userId, hashedPassword,
        profile_photo_url, pan_card_url, aadhar_card_url,
        pan_card_number || null, aadhar_card_number || null, invitedBy
      ]
    );

    // Generate JWT token
    const authToken = jwt.sign(
      { 
        userId: result.insertId, 
        userCustomId: userId,
        email: email, 
        role: 'user',
        name: name
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    // Get the created user
    const [users] = await companyPool.execute(
      `SELECT id, user_id, name, email, mobile, role, status, permissions,
              profile_photo_url, pan_card_url, aadhar_card_url,
              pan_card_number, aadhar_card_number, documents_updated_at,
              createdAt 
       FROM users WHERE id = ?`,
      [result.insertId]
    );

    const user = users[0];

    // Parse permissions safely
    let userPermissions = {
      canAccessTasks: true,
      canAccessMIS: true,
      canAccessLeave: true,
      canSubmitReports: true,
      canViewDashboard: true
    };

    if (user.permissions) {
      try {
        let parsed = user.permissions;
        if (typeof parsed === 'string') {
          parsed = JSON.parse(parsed);
          if (typeof parsed === 'string') {
            parsed = JSON.parse(parsed);
          }
        }
        userPermissions = { ...userPermissions, ...parsed };
      } catch (error) {
        console.error('Error parsing permissions during registration:', error);
      }
    }

    console.log('✅ User registered via invitation:', {
      id: user.id,
      email: user.email,
      invitedBy: invitedBy,
      company: companyId,
      database: databaseName
    });

    res.status(201).json({
      message: 'User registered successfully via invitation',
      user: {
        id: user.id,
        userId: user.user_id,
        name: user.name,
        email: user.email,
        mobile: user.mobile,
        role: user.role,
        status: user.status,
        permissions: userPermissions,
        profile_photo_url: user.profile_photo_url,
        pan_card_url: user.pan_card_url,
        aadhar_card_url: user.aadhar_card_url,
        pan_card_number: user.pan_card_number,
        aadhar_card_number: user.aadhar_card_number,
        documents_updated_at: user.documents_updated_at,
        createdAt: user.createdAt
      },
      token: authToken,
      company: {
        id: companyId,
        databaseName: databaseName
      }
    });

  } catch (error) {
    console.error('❌ Error registering user via invitation:', error);
    
    // Delete uploaded files if registration failed
    if (req.files) {
      Object.values(req.files).forEach(fileArray => {
        fileArray.forEach(file => {
          const filePath = `uploads/documents/${file.filename}`;
          if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
          }
        });
      });
    }
    
    res.status(500).json({ 
      error: 'Failed to register user: ' + error.message,
      code: error.code
    });
  } finally {
    if (companyPool) {
      await companyPool.end();
    }
  }
});



    // FIXED: Return simple, clean response
    res.status(201).json({
      message: 'User registered successfully',
      user: {
        id: user.id,
        userId: user.user_id,
        name: user.name,
        email: user.email,
        mobile: user.mobile,
        role: user.role,
        status: user.status,
        permissions: userPermissions,
        profile_photo_url: user.profile_photo_url,
        pan_card_url: user.pan_card_url,
        aadhar_card_url: user.aadhar_card_url,
        pan_card_number: user.pan_card_number,
        aadhar_card_number: user.aadhar_card_number,
        documents_updated_at: user.documents_updated_at,
        createdAt: user.createdAt
      },
      token: token
    });

  } catch (error) {
    console.error('❌ Error registering user:', error);
    
    // Delete uploaded files if registration failed
    if (req.files) {
      Object.values(req.files).forEach(fileArray => {
        fileArray.forEach(file => {
          const filePath = `uploads/documents/${file.filename}`;
          if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
          }
        });
      });
    }
    
    res.status(500).json({ 
      error: 'Failed to register user: ' + error.message,
      code: error.code
    });
  }
});

// Login route - Updated for company context
router.post('/login', async (req, res) => {
  try {
    console.log('🔐 User login request:', { login: req.body.login });
    
    const { login, password } = req.body;

    // Validate input
    if (!login || !password) {
      return res.status(400).json({ error: 'Login ID/Email and password are required' });
    }

    // Find user by email or user_id - ONLY ACTIVE USERS
    const [users] = await req.companyPool.execute(
      'SELECT * FROM users WHERE (email = ? OR user_id = ?) AND status = "active"',
      [login, login]
    );

    if (users.length === 0) {
      console.log('❌ Login failed: Invalid credentials or inactive account');
      return res.status(401).json({ 
        error: 'Invalid login ID/email, password, or account is inactive' 
      });
    }

    const user = users[0];

    // Check password
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      console.log('❌ Login failed: Invalid password');
      return res.status(401).json({ error: 'Invalid login ID/email or password' });
    }

    // Parse permissions
    let permissions = {
      canAccessTasks: true,
      canAccessMIS: true,
      canAccessLeave: true,
      canSubmitReports: true,
      canViewDashboard: true
    };
    
    if (user.permissions) {
      try {
        let parsed = user.permissions;
        if (typeof parsed === 'string') {
          parsed = JSON.parse(parsed);
          if (typeof parsed === 'string') {
            parsed = JSON.parse(parsed);
          }
        }
        permissions = { ...permissions, ...parsed };
      } catch (error) {
        console.error('Error parsing permissions during login:', error);
      }
    }

    // Generate JWT token
    const token = jwt.sign(
      { 
        userId: user.id, 
        userCustomId: user.user_id,
        email: user.email, 
        role: user.role,
        name: user.name,
        status: user.status
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    // Return user data (without password)
    const userResponse = {
      id: user.id,
      userId: user.user_id,
      name: user.name,
      email: user.email,
      mobile: user.mobile,
      role: user.role,
      status: user.status,
      permissions: permissions,
      profile_photo_url: user.profile_photo_url,
      pan_card_url: user.pan_card_url,
      aadhar_card_url: user.aadhar_card_url,
      pan_card_number: user.pan_card_number,
      aadhar_card_number: user.aadhar_card_number,
      documents_updated_at: user.documents_updated_at,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt
    };

    console.log('✅ User logged in successfully:', user.email);
    
    res.json({
      message: 'Login successful',
      user: userResponse,
      token: token
    });

  } catch (error) {
    console.error('❌ Error logging in:', error);
    res.status(500).json({ 
      error: 'Failed to login: ' + (error.message || 'Internal server error')
    });
  }
});

export default router;