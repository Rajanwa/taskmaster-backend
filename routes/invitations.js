// back/routes/invitations.js - COMPLETE UPDATED VERSION
import express from 'express';
import mysql from 'mysql2/promise';
import { sendInvitationEmail, sendInvitationFallback, verifyEmailConfig } from '../utils/emailService.js';
import { switchCompanyDatabase, verifyCompanyAccess } from '../middleware/companyAuth.js';
import authenticateToken from '../middleware/auth.js';
import jwt from 'jwt-simple';

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'your-jwt-secret-key-change-in-production';

// Apply company database switching and authentication to protected routes ONLY

// Generate invitation token - MODIFIED TO INCLUDE USER_ID
const generateInvitationToken = (email, companyId, invitedBy, userId, role = 'user') => {
  return jwt.encode(
    {
      email,
      companyId,
      invitedBy,
      userId, // ADDED: Include user_id in token
      role,
      type: 'invitation',
      exp: Math.floor(Date.now() / 1000) + (7 * 24 * 60 * 60) // 7 days
    },
    JWT_SECRET
  );
};

// Verify invitation token - MODIFIED
export const verifyInvitationToken = (token) => {
  try {
    const decoded = jwt.decode(token, JWT_SECRET);
    
    // Check if token is expired
    if (decoded.exp && Date.now() >= decoded.exp * 1000) {
      throw new Error('Invitation token has expired');
    }
    
    if (decoded.type !== 'invitation') {
      throw new Error('Invalid token type');
    }
    
    return decoded;
  } catch (error) {
    console.error('Token verification error:', error);
    throw new Error('Invalid or expired invitation token');
  }
};

// Check email configuration endpoint
router.get('/email-status', async (req, res) => {
  try {
    const isConfigured = await verifyEmailConfig();
    
    res.json({
      configured: isConfigured,
      smtp_user: process.env.SMTP_USER ? 'set' : 'not_set',
      message: isConfigured ? 'Email service is ready' : 'Email service not configured',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    res.status(500).json({
      configured: false,
      error: error.message
    });
  }
});

// UPDATED: Send invitation email with better company handling
router.post('/send-invitation', switchCompanyDatabase, authenticateToken, verifyCompanyAccess, async (req, res) => {
  try {
    const { email, userId, role = 'user' } = req.body;
    const currentUser = req.user;
    
    console.log('📧 Sending invitation request:', { 
      email, 
      userId,
      role, 
      admin: currentUser.name,
      company: req.company
    });

    // Check if current user is admin
    if (currentUser.role !== 'admin') {
      return res.status(403).json({ 
        error: 'Only administrators can send invitations' 
      });
    }

    // Validate email
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Valid email is required' });
    }

    // Validate userId - ADDED: userId validation
    if (!userId || userId.trim().length < 3) {
      return res.status(400).json({ error: 'Valid User ID is required (minimum 3 characters)' });
    }

    // ENHANCED: Get company data with multiple fallback options
    let company = req.company;
    
    // If company is not available from middleware, try to get it from database
    if (!company) {
      const companyDatabase = req.headers['x-company-database'];
      if (companyDatabase) {
        try {
          console.log(`🔍 Fetching company details for: ${companyDatabase}`);
          const mainPool = mysql.createPool({
        host: '192.168.1.171',
      user: 'SRA',
      password: '123',
      
            database: 'task_master'
          });
          
          const [companies] = await mainPool.execute(
            'SELECT CompanyID, CompanyName FROM company_details WHERE DatabaseName = ?',
            [companyDatabase]
          );
          
          await mainPool.end();
          
          if (companies.length > 0) {
            company = {
              companyId: companies[0].CompanyID,
              companyName: companies[0].CompanyName,
              databaseName: companyDatabase
            };
            console.log(`✅ Company details fetched: ${company.companyName}`);
          }
        } catch (dbError) {
          console.error('❌ Error fetching company details:', dbError);
        }
      }
    }

    // Final validation - ensure we have company data
    if (!company || !company.companyId) {
      return res.status(400).json({ 
        error: 'Company context is required to send invitations. Please ensure you are logged into a company.' 
      });
    }

    // Check if user already exists with email or userId - MODIFIED: Check both email and userId
    const [existingUsers] = await req.companyPool.execute(
      'SELECT id FROM users WHERE email = ? OR user_id = ?',
      [email, userId]
    );

    if (existingUsers.length > 0) {
      return res.status(400).json({ 
        error: 'User with this email or User ID already exists' 
      });
    }

    // Generate invitation token - MODIFIED: Include userId
    const invitationToken = generateInvitationToken(
      email,
      company.companyId,
      currentUser.id,
      userId, // ADDED: Pass userId to token
      role
    );

    // Check email configuration first
    const emailConfigured = await verifyEmailConfig();
    
    let emailSent = false;
    let emailMethod = 'none';

    // Try to send email if configured, otherwise use fallback
    if (emailConfigured) {
      try {
        await sendInvitationEmail(
          email,
          invitationToken,
          company.companyName,
          currentUser.name,
          userId // ADDED: Pass userId to email
        );
        emailSent = true;
        emailMethod = 'smtp';
        console.log(`✅ Email sent via SMTP to: ${email} with User ID: ${userId}`);
      } catch (emailError) {
        console.error('❌ Email sending failed, using fallback:', emailError.message);
        // Fall back to console method
        await sendInvitationFallback(
          email,
          invitationToken,
          company.companyName,
          currentUser.name,
          userId // ADDED: Pass userId to fallback
        );
        emailSent = true;
        emailMethod = 'fallback';
        console.log(`✅ Invitation created (fallback) for: ${email} with User ID: ${userId}`);
      }
    } else {
      // Use fallback method
      await sendInvitationFallback(
        email,
        invitationToken,
        company.companyName,
        currentUser.name,
        userId // ADDED: Pass userId to fallback
      );
      emailSent = true;
      emailMethod = 'fallback';
      console.log(`✅ Invitation created (fallback) for: ${email} with User ID: ${userId}`);
    }

    res.json({
      message: 'Invitation sent successfully',
      email: email,
      userId: userId, // ADDED: Return userId in response
      role: role,
      method: emailMethod,
      company: company.companyName,
      expiresIn: '7 days',
      note: emailMethod === 'fallback' ? 'Check server console for invitation link' : 'Email sent successfully'
    });

  } catch (error) {
    console.error('❌ Error sending invitation:', error);
    
    res.status(500).json({ 
      error: 'Failed to send invitation',
      details: error.message,
      code: error.code
    });
  }
});

// Verify invitation route - MODIFIED TO RETURN USER_ID
router.get('/verify-invitation/:token', async (req, res) => {
  try {
    const { token } = req.params;
    console.log('🔍 Verifying invitation token:', token);

    const decoded = verifyInvitationToken(token);
    console.log('✅ Token decoded successfully:', decoded);
    
    // Get company details from the main database
    const mainPool = mysql.createPool({
      host: '192.168.1.171',
      user: 'SRA',
      password: '123',
      
      database: 'task_master'
    });
    
    const [companies] = await mainPool.execute(
      'SELECT CompanyID, CompanyName, DatabaseName FROM company_details WHERE CompanyID = ?',
      [decoded.companyId]
    );
    
    await mainPool.end();
    
    if (companies.length === 0) {
      return res.status(400).json({
        valid: false,
        error: 'Company not found'
      });
    }
    
    const company = companies[0];
    
    res.json({
      valid: true,
      email: decoded.email,
      userId: decoded.userId, // ADDED: Return userId in verification
      companyId: decoded.companyId,
      companyName: company.CompanyName,
      databaseName: company.DatabaseName,
      invitedBy: decoded.invitedBy,
      role: decoded.role
    });

  } catch (error) {
    console.error('❌ Token verification failed:', error);
    res.status(400).json({
      valid: false,
      error: error.message
    });
  }
});

// Get pending invitations (admin only) - PROTECTED ROUTE
router.get('/pending-invitations', switchCompanyDatabase, authenticateToken, verifyCompanyAccess, async (req, res) => {
  try {
    const currentUser = req.user;

    if (currentUser.role !== 'admin') {
      return res.status(403).json({ 
        error: 'Only administrators can view pending invitations' 
      });
    }

    // In a real application, you might store invitations in database
    // For now, we'll return an empty array since we're using JWT tokens
    res.json([]);

  } catch (error) {
    console.error('❌ Error fetching pending invitations:', error);
    res.status(500).json({ 
      error: 'Failed to fetch pending invitations' 
    });
  }
});

export default router;