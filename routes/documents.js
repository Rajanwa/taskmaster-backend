// back/routes/documents.js - FIXED VERSION
import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import authenticateToken from '../middleware/auth.js';
import { switchCompanyDatabase } from '../middleware/companyAuth.js';

const router = express.Router();

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = 'uploads/documents';
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const userId = req.user.id;
    const timestamp = Date.now();
    const fileExtension = path.extname(file.originalname);
    const filename = `${userId}_${file.fieldname}_${timestamp}${fileExtension}`;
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

// Apply middleware - ADD COMPANY DATABASE SWITCHING
router.use(switchCompanyDatabase);
router.use(authenticateToken);

// Helper function to safely parse permissions
const safeParsePermissions = (permissions) => {
  if (!permissions) {
    return {
      canAccessTasks: true,
      canAccessMIS: true,
      canAccessLeave: true,
      canSubmitReports: true,
      canViewDashboard: true
    };
  }

  if (typeof permissions === 'object') {
    return {
      canAccessTasks: Boolean(permissions.canAccessTasks),
      canAccessMIS: Boolean(permissions.canAccessMIS),
      canAccessLeave: Boolean(permissions.canAccessLeave),
      canSubmitReports: Boolean(permissions.canSubmitReports),
      canViewDashboard: Boolean(permissions.canViewDashboard)
    };
  }

  if (typeof permissions === 'string') {
    try {
      const parsed = JSON.parse(permissions);
      // Handle double-encoded JSON
      if (typeof parsed === 'string') {
        return safeParsePermissions(JSON.parse(parsed));
      }
      return {
        canAccessTasks: Boolean(parsed.canAccessTasks),
        canAccessMIS: Boolean(parsed.canAccessMIS),
        canAccessLeave: Boolean(parsed.canAccessLeave),
        canSubmitReports: Boolean(parsed.canSubmitReports),
        canViewDashboard: Boolean(parsed.canViewDashboard)
      };
    } catch (error) {
      console.error('Error parsing permissions:', error);
      return {
        canAccessTasks: true,
        canAccessMIS: true,
        canAccessLeave: true,
        canSubmitReports: true,
        canViewDashboard: true
      };
    }
  }

  return {
    canAccessTasks: true,
    canAccessMIS: true,
    canAccessLeave: true,
    canSubmitReports: true,
    canViewDashboard: true
  };
};

// Upload documents endpoint - FIXED
router.post('/upload', upload.fields([
  { name: 'profile_photo', maxCount: 1 },
  { name: 'pan_card', maxCount: 1 },
  { name: 'aadhar_card', maxCount: 1 }
]), async (req, res) => {
  try {
    const userId = req.user.id;
    const { pan_card_number, aadhar_card_number } = req.body;
    const files = req.files;

    console.log('📄 Document upload request:', {
      userId,
      pan_card_number,
      aadhar_card_number,
      files: files ? Object.keys(files) : 'No files'
    });

    // Validate PAN card number if provided
    if (pan_card_number && !/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(pan_card_number)) {
      return res.status(400).json({ error: 'Invalid PAN card number format' });
    }

    // Validate Aadhar card number if provided
    if (aadhar_card_number && !/^\d{12}$/.test(aadhar_card_number)) {
      return res.status(400).json({ error: 'Invalid Aadhar card number format' });
    }

    // Prepare update data
    const updateFields = [];
    const updateValues = [];

    // Handle profile photo
    if (files && files.profile_photo) {
      const profilePhoto = files.profile_photo[0];
      updateFields.push('profile_photo_url = ?');
      updateValues.push(`/uploads/documents/${profilePhoto.filename}`);
    }

    // Handle PAN card
    if (files && files.pan_card) {
      const panCard = files.pan_card[0];
      updateFields.push('pan_card_url = ?');
      updateValues.push(`/uploads/documents/${panCard.filename}`);
    }

    // Handle Aadhar card
    if (files && files.aadhar_card) {
      const aadharCard = files.aadhar_card[0];
      updateFields.push('aadhar_card_url = ?');
      updateValues.push(`/uploads/documents/${aadharCard.filename}`);
    }

    // Handle PAN card number
    if (pan_card_number !== undefined) {
      updateFields.push('pan_card_number = ?');
      updateValues.push(pan_card_number || null);
    }

    // Handle Aadhar card number
    if (aadhar_card_number !== undefined) {
      updateFields.push('aadhar_card_number = ?');
      updateValues.push(aadhar_card_number || null);
    }

    // Add timestamp
    updateFields.push('documents_updated_at = CURRENT_TIMESTAMP');

    // Update database if there are fields to update
    if (updateFields.length > 0) {
      updateValues.push(userId);
      
      const updateQuery = `
        UPDATE users 
        SET ${updateFields.join(', ')} 
        WHERE id = ?
      `;

      console.log('📝 Executing update query:', updateQuery);
      console.log('📝 With values:', updateValues);

      await req.companyPool.execute(updateQuery, updateValues);
      
      console.log('✅ Documents updated successfully for user:', userId);
    }

    // Get updated user data
    const [users] = await req.companyPool.execute(
      `SELECT id, user_id, name, email, mobile, role, status, permissions,
              profile_photo_url, pan_card_url, aadhar_card_url,
              pan_card_number, aadhar_card_number, documents_updated_at,
              createdAt 
       FROM users WHERE id = ?`,
      [userId]
    );

    const updatedUser = users[0];

    // Use the safe parse function for permissions
    const parsedPermissions = safeParsePermissions(updatedUser.permissions);

    res.json({
      message: 'Documents uploaded successfully',
      user: {
        id: updatedUser.id,
        userId: updatedUser.user_id,
        name: updatedUser.name,
        email: updatedUser.email,
        mobile: updatedUser.mobile,
        role: updatedUser.role,
        status: updatedUser.status,
        permissions: parsedPermissions, // Use safely parsed permissions
        profile_photo_url: updatedUser.profile_photo_url,
        pan_card_url: updatedUser.pan_card_url,
        aadhar_card_url: updatedUser.aadhar_card_url,
        pan_card_number: updatedUser.pan_card_number,
        aadhar_card_number: updatedUser.aadhar_card_number,
        documents_updated_at: updatedUser.documents_updated_at,
        createdAt: updatedUser.createdAt
      },
      uploaded_files: files ? Object.keys(files) : [],
      pan_card_number: pan_card_number || null,
      aadhar_card_number: aadhar_card_number || null
    });

  } catch (error) {
    console.error('❌ Error uploading documents:', error);
    res.status(500).json({ 
      error: 'Failed to upload documents',
      details: error.message 
    });
  }
});

// Get user documents endpoint - FIXED
router.get('/my-documents', async (req, res) => {
  try {
    const userId = req.user.id;

    const [rows] = await req.companyPool.execute(
      `SELECT 
        profile_photo_url,
        pan_card_url,
        aadhar_card_url,
        pan_card_number,
        aadhar_card_number,
        documents_updated_at
       FROM users 
       WHERE id = ?`,
      [userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const documents = rows[0];
    
    res.json({
      profile_photo: documents.profile_photo_url,
      pan_card: documents.pan_card_url,
      aadhar_card: documents.aadhar_card_url,
      pan_card_number: documents.pan_card_number,
      aadhar_card_number: documents.aadhar_card_number,
      documents_updated_at: documents.documents_updated_at
    });

  } catch (error) {
    console.error('❌ Error fetching documents:', error);
    res.status(500).json({ 
      error: 'Failed to fetch documents',
      details: error.message 
    });
  }
});

// Delete document endpoint - FIXED
router.delete('/delete', async (req, res) => {
  try {
    const userId = req.user.id;
    const { document_type } = req.body;

    if (!document_type) {
      return res.status(400).json({ error: 'Document type is required' });
    }

    const allowedTypes = ['profile_photo', 'pan_card', 'aadhar_card'];
    if (!allowedTypes.includes(document_type)) {
      return res.status(400).json({ error: 'Invalid document type' });
    }

    // First get the current file path
    const [rows] = await req.companyPool.execute(
      `SELECT ${document_type}_url FROM users WHERE id = ?`,
      [userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const currentFileUrl = rows[0][`${document_type}_url`];

    // Delete physical file if exists
    if (currentFileUrl) {
      const filePath = `uploads/documents/${path.basename(currentFileUrl)}`;
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }

    // Update database
    let updateField, numberField;
    
    switch (document_type) {
      case 'profile_photo':
        updateField = 'profile_photo_url';
        break;
      case 'pan_card':
        updateField = 'pan_card_url';
        numberField = 'pan_card_number';
        break;
      case 'aadhar_card':
        updateField = 'aadhar_card_url';
        numberField = 'aadhar_card_number';
        break;
    }

    let updateQuery = `UPDATE users SET ${updateField} = NULL, documents_updated_at = CURRENT_TIMESTAMP`;
    if (numberField) {
      updateQuery += `, ${numberField} = NULL`;
    }
    updateQuery += ' WHERE id = ?';

    await req.companyPool.execute(updateQuery, [userId]);

    console.log(`✅ ${document_type} deleted for user:`, userId);

    // Get updated user data
    const [users] = await req.companyPool.execute(
      `SELECT id, user_id, name, email, mobile, role, status, permissions,
              profile_photo_url, pan_card_url, aadhar_card_url,
              pan_card_number, aadhar_card_number, documents_updated_at,
              createdAt 
       FROM users WHERE id = ?`,
      [userId]
    );

    const updatedUser = users[0];

    // Use the safe parse function for permissions
    const parsedPermissions = safeParsePermissions(updatedUser.permissions);

    res.json({
      message: `${document_type.replace('_', ' ')} deleted successfully`,
      user: {
        id: updatedUser.id,
        userId: updatedUser.user_id,
        name: updatedUser.name,
        email: updatedUser.email,
        mobile: updatedUser.mobile,
        role: updatedUser.role,
        status: updatedUser.status,
        permissions: parsedPermissions, // Use safely parsed permissions
        profile_photo_url: updatedUser.profile_photo_url,
        pan_card_url: updatedUser.pan_card_url,
        aadhar_card_url: updatedUser.aadhar_card_url,
        pan_card_number: updatedUser.pan_card_number,
        aadhar_card_number: updatedUser.aadhar_card_number,
        documents_updated_at: updatedUser.documents_updated_at,
        createdAt: updatedUser.createdAt
      },
      document_type
    });

  } catch (error) {
    console.error('❌ Error deleting document:', error);
    res.status(500).json({ 
      error: 'Failed to delete document',
      details: error.message 
    });
  }
});

export default router;