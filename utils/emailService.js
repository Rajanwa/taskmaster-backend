// utils/emailService.js - FIXED VERSION
import nodemailer from 'nodemailer';
import dotenv from 'dotenv';

dotenv.config();

// Configure email transporter with better error handling
const createTransporter = () => {
  console.log('📧 Checking email configuration...');
  console.log('SMTP_USER:', process.env.SMTP_USER ? 'Set' : 'Not set');
  console.log('SMTP_PASS:', process.env.SMTP_PASS ? 'Set' : 'Not set');
  console.log('SMTP_HOST:', process.env.SMTP_HOST || 'smtp.gmail.com (default)');
  
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    console.log('❌ SMTP configuration missing: SMTP_USER or SMTP_PASS not set');
    throw new Error('SMTP configuration missing: SMTP_USER or SMTP_PASS not set');
  }

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: process.env.SMTP_PORT || 587,
    secure: false,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
};

export const sendInvitationEmail = async (email, invitationToken, companyName, adminName) => {
  let transporter;
  
  try {
    // Create transporter
    transporter = createTransporter();
    
    const invitationLink = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/accept-invitation?token=${invitationToken}`;
    
    const mailOptions = {
      from: `"${companyName}" <${process.env.SMTP_USER}>`,
      to: email,
      subject: `Invitation to Join ${companyName}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #2563eb;">You're Invited to Join ${companyName}</h2>
          <p>Hello,</p>
          <p>You have been invited by <strong>${adminName}</strong> to join ${companyName} on TaskTracker.</p>
          <p>Please click the button below to complete your registration:</p>
          <div style="text-align: center; margin: 30px 0;">
            <a href="${invitationLink}" 
               style="background-color: #2563eb; color: white; padding: 12px 24px; 
                      text-decoration: none; border-radius: 6px; display: inline-block;">
              Complete Registration
            </a>
          </div>
          <p><strong>This link will expire in 7 days.</strong></p>
          <p>If you didn't expect this invitation, you can safely ignore this email.</p>
          <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 20px 0;">
          <p style="color: #6b7280; font-size: 14px;">
            Sent from TaskTracker - Employee Management System
          </p>
        </div>
      `,
    };

    const result = await transporter.sendMail(mailOptions);
    console.log(`✅ Invitation email sent to: ${email}`, result.messageId);
    return true;
  } catch (error) {
    console.error('❌ Error sending invitation email:', error);
    
    // More specific error messages
    if (error.code === 'EAUTH') {
      throw new Error('Email authentication failed. Check SMTP credentials.');
    } else if (error.code === 'ECONNECTION') {
      throw new Error('Cannot connect to email server. Check SMTP host and port.');
    } else {
      throw new Error(`Failed to send invitation email: ${error.message}`);
    }
  }
};

export const verifyEmailConfig = async () => {
  try {
    console.log('🔍 Verifying email configuration...');
    
    if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
      console.log('❌ Email configuration missing: SMTP_USER or SMTP_PASS not set');
      return false;
    }
    
    const transporter = createTransporter();
    await transporter.verify();
    console.log('✅ Email server connection verified');
    return true;
  } catch (error) {
    console.error('❌ Email configuration error:', error.message);
    return false;
  }
};

// Fallback function for development without email
export const sendInvitationFallback = async (email, invitationToken, companyName, adminName) => {
  const invitationLink = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/accept-invitation?token=${invitationToken}`;
  
  console.log('\n📧 INVITATION LINK (Email simulation):');
  console.log('=========================================');
  console.log(`To: ${email}`);
  console.log(`Subject: Invitation to Join ${companyName}`);
  console.log(`From: ${adminName}`);
  console.log(`Invitation Link: ${invitationLink}`);
  console.log('=========================================\n');
  
  return true;
};

export default createTransporter;